package server

import (
	"context"
	"encoding/base64"
	"errors"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/media"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/moderation"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// PostMedia is the media bucket as the feed needs it. media.Bucket implements it.
type PostMedia interface {
	FileStore
	Read(ctx context.Context, object string, maxSize int64) ([]byte, error)
	Put(ctx context.Context, object, contentType string, data []byte) error
	DeletePrefix(ctx context.Context, prefix string) error
}

// posts is the feed: where posts are kept, where their photos are, and what
// decides whether they may be seen. Without all three the routes answer 503,
// so nothing can ever be shared unchecked.
type posts struct {
	repo.Posts
	media   PostMedia
	checker moderation.Checker
	logger  *slog.Logger
	limit   *userLimiter
	links   linkCache
}

// WithPosts turns on the feed. Names on posts need WithProfile.
func WithPosts(s repo.Posts, m PostMedia, c moderation.Checker, logger *slog.Logger) Option {
	return func(h *handlers) {
		h.posts = &posts{Posts: s, media: m, checker: c, logger: logger, limit: &userLimiter{every: 5 * time.Minute, burst: 20}}
	}
}

const (
	msgNoPosts      = "The feed is not available right now."
	msgNoSuchPost   = "No such post."
	msgCheckFailed  = "The check could not be done. Nothing was shared. Try again."
	msgTooManyPosts = "Too many posts. Try again later."

	defaultFeedPage = 10
	maxFeedPage     = 30
	// maxFeedScan bounds how many posts one request reads when most are hidden from the caller.
	maxFeedScan = 200
)

func postsOff(ctx context.Context) api.UnavailableJSONResponse {
	return api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoPosts))
}

func noSuchPost(ctx context.Context) api.NotFoundJSONResponse {
	return api.NotFoundJSONResponse(errBody(ctx, codeNotFound, msgNoSuchPost))
}

func tooManyPosts(ctx context.Context) api.TooManyRequestsJSONResponse {
	return api.TooManyRequestsJSONResponse(errBody(ctx, codeRateLimited, msgTooManyPosts))
}

// Photo links are signed over the network, so they are reused. A steady link
// also lets the phone keep the picture instead of downloading it again.
const (
	photoLinkTTL   = 2 * time.Hour
	photoLinkReuse = time.Hour
)

// linkCache remembers signed links.
//
// shortcut: per server instance, emptied when it holds 5000; use a shared cache
// or a CDN once the feed is busy.
type linkCache struct {
	mu sync.Mutex
	by map[string]cachedLink
}

type cachedLink struct {
	url   string
	until time.Time
}

func (c *linkCache) get(object string, now time.Time, sign func(expires time.Time) (string, error)) (string, error) {
	c.mu.Lock()
	l, ok := c.by[object]
	c.mu.Unlock()
	if ok && now.Before(l.until) {
		return l.url, nil
	}
	url, err := sign(now.Add(photoLinkTTL).UTC())
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.by == nil || len(c.by) >= 5000 {
		c.by = map[string]cachedLink{}
	}
	c.by[object] = cachedLink{url, now.Add(photoLinkReuse)}
	return url, nil
}

// signPhotos answers a link for each object, in order, signing them all at once.
func signPhotos(m FileStore, links *linkCache, objects []string) ([]string, error) {
	now := time.Now()
	out := make([]string, len(objects))
	errs := make([]error, len(objects))
	var wg sync.WaitGroup
	for i, object := range objects {
		wg.Go(func() {
			out[i], errs[i] = links.get(object, now, func(exp time.Time) (string, error) { return m.DownloadURL(object, "photo.jpg", exp) })
		})
	}
	wg.Wait()
	return out, errors.Join(errs...)
}

// postsFrom turns posts into what uid sees, signing every photo link at once.
func (p *posts) postsFrom(list []model.Post, uid string) ([]api.Post, error) {
	out := make([]api.Post, len(list))
	var objects []string
	for _, m := range list {
		for _, id := range m.PhotoIDs {
			objects = append(objects, m.Photo(id))
		}
	}
	urls, err := signPhotos(p.media, &p.links, objects)
	if err != nil {
		return nil, err
	}
	for i, m := range list {
		n := len(m.PhotoIDs)
		out[i] = api.Post{
			Id: m.ID, AuthorName: m.AuthorName, AvatarSeed: model.AvatarSeed(m.AuthorUID), Text: m.Text, Place: strPtr(m.Place), PublishedAt: m.PublishedAt,
			Mine: m.AuthorUID == uid, Photos: append([]string{}, urls[:n]...),
		}
		urls = urls[n:]
	}
	return out, nil
}

// A cursor is the time and ID of the last post looked at, opaque to the app.
func cursorFor(p model.Post) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(p.PublishedAt.UnixMicro(), 10) + "_" + p.ID))
}

func parseCursor(s string) (model.Post, bool) {
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return model.Post{}, false
	}
	at, id, ok := strings.Cut(string(b), "_")
	micros, err := strconv.ParseInt(at, 10, 64)
	if !ok || err != nil || id == "" || strings.Contains(id, "/") {
		return model.Post{}, false
	}
	return model.Post{ID: id, PublishedAt: time.UnixMicro(micros).UTC()}, true
}

// ListPosts answers a page of the feed.
func (h *handlers) ListPosts(ctx context.Context, req api.ListPostsRequestObject) (api.ListPostsResponseObject, error) {
	id, err := identity(ctx, "ListPosts")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.ListPosts503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	limit := defaultFeedPage
	if req.Params.Limit != nil {
		limit = min(max(*req.Params.Limit, 1), maxFeedPage)
	}
	var after model.Post
	if c := req.Params.Cursor; c != nil && *c != "" {
		var ok bool
		if after, ok = parseCursor(*c); !ok {
			return api.ListPosts400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "The cursor is not valid.")}, nil
		}
	}
	hidden, err := h.posts.Hidden(ctx, id.UserID)
	if err != nil {
		return nil, err
	}
	var page []model.Post
	more := true
	for scanned := 0; more && len(page) < limit && scanned < maxFeedScan; {
		batch, err := h.posts.Live(ctx, after, limit+1)
		if err != nil {
			return nil, err
		}
		more = len(batch) > limit
		for i, p := range batch {
			if len(page) == limit {
				more = true
				break
			}
			if i == limit { // only there to show that more follow
				break
			}
			after = p
			scanned++
			if !hidden.Posts[p.ID] && !hidden.Authors[p.AuthorUID] {
				page = append(page, p)
			}
		}
	}
	list, err := h.posts.postsFrom(page, id.UserID)
	if err != nil {
		return nil, err
	}
	out := api.PostPage{Posts: list}
	if more {
		c := cursorFor(after)
		out.NextCursor = &c
	}
	return api.ListPosts200JSONResponse(out), nil
}

// CreatePost stores a draft and answers where to upload its photos.
func (h *handlers) CreatePost(ctx context.Context, req api.CreatePostRequestObject) (api.CreatePostResponseObject, error) {
	id, err := identity(ctx, "CreatePost")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.CreatePost503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	b := req.Body
	if b.Photos < 0 || b.Photos > model.MaxPostPhotos {
		return api.CreatePost400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "A post holds up to 4 photos.")}, nil
	}
	p := model.Post{ID: model.NewID(), AuthorUID: id.UserID, Text: trimmed(&b.Text), Place: trimmed(b.Place), RulesVersion: b.RulesVersion}
	for range b.Photos {
		p.PhotoIDs = append(p.PhotoIDs, model.NewID())
	}
	if err := p.Validate(); err != nil {
		msg, _ := badRequest(err)
		return api.CreatePost400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msg)}, nil
	}
	if !h.posts.limit.allow(id.UserID) {
		return api.CreatePost429JSONResponse{TooManyRequestsJSONResponse: tooManyPosts(ctx)}, nil
	}
	if h.profile != nil {
		u, err := h.profile.Get(ctx, id.UserID)
		if err != nil && !errors.Is(err, repo.ErrNotFound) {
			return nil, err
		}
		p.AuthorName = strings.TrimSpace(u.DisplayName)
	}
	// Drafts that were never finished go now, so there is never more than one per person.
	mine, err := h.posts.ByAuthor(ctx, id.UserID)
	if err != nil {
		return nil, err
	}
	for _, old := range mine {
		if old.Status == model.PostDraft {
			if err := h.posts.remove(ctx, old); err != nil {
				return nil, err
			}
		}
	}
	out := api.PostDraft{PostId: p.ID, Uploads: []api.PostUpload{}}
	expires := time.Now().Add(fileLinkTTL).UTC().Truncate(time.Second)
	for _, photo := range p.PhotoIDs {
		url, headers, err := h.posts.media.UploadURL(p.Upload(photo), "image/jpeg", model.MaxPostPhotoSize, expires)
		if err != nil {
			return nil, err
		}
		out.Uploads = append(out.Uploads, api.PostUpload{Url: url, Headers: headers, ExpiresAt: expires})
	}
	if _, err := h.posts.Create(ctx, p); err != nil {
		return nil, err
	}
	return api.CreatePost201JSONResponse(out), nil
}

// remove deletes the photos first, so a failure never leaves files with no record.
func (p *posts) remove(ctx context.Context, post model.Post) error {
	if err := p.media.DeletePrefix(ctx, post.MediaPrefix()); err != nil {
		return err
	}
	return p.Delete(ctx, post.ID)
}

var errPhotoMissing = errors.New("a photo was not uploaded yet")

// cleanPhotos reads what the phone uploaded and strips the camera data.
func (p *posts) cleanPhotos(ctx context.Context, post model.Post) ([][]byte, error) {
	var out [][]byte
	for _, id := range post.PhotoIDs {
		raw, err := p.media.Read(ctx, post.Upload(id), model.MaxPostPhotoSize)
		if errors.Is(err, repo.ErrNotFound) {
			return nil, errPhotoMissing
		}
		if err != nil {
			return nil, err
		}
		clean, err := media.CleanJPEG(raw)
		if err != nil {
			return nil, err
		}
		out = append(out, clean)
	}
	return out, nil
}

// PublishPost checks a draft and shares it when it passes. The bytes that were
// checked are the bytes that are stored for showing, so an upload that is
// swapped during the check changes nothing.
func (h *handlers) PublishPost(ctx context.Context, req api.PublishPostRequestObject) (api.PublishPostResponseObject, error) {
	id, err := identity(ctx, "PublishPost")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.PublishPost503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	post, err := h.posts.Get(ctx, req.PostId)
	if errors.Is(err, repo.ErrNotFound) || err == nil && post.AuthorUID != id.UserID {
		return api.PublishPost404JSONResponse{NotFoundJSONResponse: noSuchPost(ctx)}, nil
	}
	if err != nil {
		return nil, err
	}
	if post.Status != model.PostDraft { // a repeat of a call that worked
		return api.PublishPost200JSONResponse{Published: true}, nil
	}
	if !h.posts.limit.allow(id.UserID) {
		return api.PublishPost429JSONResponse{TooManyRequestsJSONResponse: tooManyPosts(ctx)}, nil
	}
	photos, err := h.posts.cleanPhotos(ctx, post)
	switch {
	case errors.Is(err, errPhotoMissing):
		return api.PublishPost409JSONResponse{ConflictJSONResponse: api.ConflictJSONResponse(errBody(ctx, codeConflict, "A photo has not been uploaded yet."))}, nil
	case errors.Is(err, media.ErrBadJPEG):
		if err := h.posts.remove(ctx, post); err != nil {
			return nil, err
		}
		return api.PublishPost400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "A photo is not a usable JPEG, so the draft was removed.")}, nil
	case err != nil:
		return nil, err
	}

	start := time.Now()
	verdict, usage, err := h.posts.checker.Check(ctx, moderation.Input{Author: post.AuthorName, Place: post.Place, Text: post.Text, Photos: photos})
	// Never the words or photos; only what is needed to watch cost and failures.
	log := h.posts.logger.With("requestId", requestIDFrom(ctx), "photos", len(photos), "inputTokens", usage.Input, "outputTokens", usage.Output, "durationMs", time.Since(start).Milliseconds())
	if err != nil {
		log.Error("post check failed", "error", err)
		return api.PublishPost503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgCheckFailed))}, nil
	}
	log.Info("post checked", "reason", verdict.Reason)
	if verdict.Reason != "" {
		if err := h.posts.remove(ctx, post); err != nil {
			return nil, err
		}
		reason := api.PostResultReason(verdict.Reason)
		out := api.PublishPost200JSONResponse{Reason: &reason}
		if verdict.Photo > 0 {
			out.Photo = &verdict.Photo
		}
		return out, nil
	}
	for i, photo := range post.PhotoIDs {
		if err := h.posts.media.Put(ctx, post.Photo(photo), "image/jpeg", photos[i]); err != nil {
			return nil, err
		}
	}
	if _, err := h.posts.Publish(ctx, post.ID, time.Now()); err != nil {
		return nil, err
	}
	// The originals still hold camera data. Removing them must not undo a post that is already live.
	if len(post.PhotoIDs) > 0 {
		if err := h.posts.media.DeletePrefix(ctx, post.MediaPrefix()+"uploads/"); err != nil {
			log.Error("could not remove uploaded originals", "postId", post.ID, "error", err)
		}
	}
	return api.PublishPost200JSONResponse{Published: true}, nil
}

// DeletePost removes one of the caller's posts.
func (h *handlers) DeletePost(ctx context.Context, req api.DeletePostRequestObject) (api.DeletePostResponseObject, error) {
	id, err := identity(ctx, "DeletePost")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.DeletePost503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	post, err := h.posts.Get(ctx, req.PostId)
	if errors.Is(err, repo.ErrNotFound) {
		return api.DeletePost204Response{}, nil
	}
	if err != nil {
		return nil, err
	}
	if post.AuthorUID != id.UserID {
		return api.DeletePost404JSONResponse{NotFoundJSONResponse: noSuchPost(ctx)}, nil
	}
	if err := h.posts.remove(ctx, post); err != nil {
		return nil, err
	}
	return api.DeletePost204Response{}, nil
}

// othersPost answers a post the caller can see and did not write, or ErrNotFound.
func (p *posts) othersPost(ctx context.Context, postID, uid string) (model.Post, error) {
	post, err := p.Get(ctx, postID)
	if err != nil {
		return post, err
	}
	if post.Status == model.PostDraft || post.AuthorUID == uid {
		return post, repo.ErrNotFound
	}
	return post, nil
}

// ReportPost records a report. The post disappears for the caller at once.
func (h *handlers) ReportPost(ctx context.Context, req api.ReportPostRequestObject) (api.ReportPostResponseObject, error) {
	id, err := identity(ctx, "ReportPost")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.ReportPost503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	reason := string(req.Body.Reason)
	if !model.ValidReportReason(reason) {
		return api.ReportPost400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "The reason is not one of the choices.")}, nil
	}
	_, err = h.posts.othersPost(ctx, req.PostId, id.UserID)
	var post model.Post
	if err == nil {
		post, err = h.posts.Report(ctx, req.PostId, id.UserID, reason, time.Now())
	}
	if errors.Is(err, repo.ErrNotFound) {
		return api.ReportPost404JSONResponse{NotFoundJSONResponse: noSuchPost(ctx)}, nil
	}
	if err != nil {
		return nil, err
	}
	h.posts.logger.Warn("post reported", "requestId", requestIDFrom(ctx), "postId", post.ID, "reason", reason, "reports", post.Reports, "status", post.Status)
	return api.ReportPost204Response{}, nil
}

// BlockPostAuthor stops the caller and the post's author seeing each other's posts.
func (h *handlers) BlockPostAuthor(ctx context.Context, req api.BlockPostAuthorRequestObject) (api.BlockPostAuthorResponseObject, error) {
	id, err := identity(ctx, "BlockPostAuthor")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.BlockPostAuthor503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	post, err := h.posts.othersPost(ctx, req.PostId, id.UserID)
	if errors.Is(err, repo.ErrNotFound) {
		return api.BlockPostAuthor404JSONResponse{NotFoundJSONResponse: noSuchPost(ctx)}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := h.posts.Block(ctx, id.UserID, model.BlockedPerson{UID: post.AuthorUID, Name: post.AuthorName}, time.Now()); err != nil {
		return nil, err
	}
	return api.BlockPostAuthor204Response{}, nil
}

// ListMyBlocks answers who the caller blocked.
func (h *handlers) ListMyBlocks(ctx context.Context, _ api.ListMyBlocksRequestObject) (api.ListMyBlocksResponseObject, error) {
	id, err := identity(ctx, "ListMyBlocks")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.ListMyBlocks503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	list, err := h.posts.Blocked(ctx, id.UserID)
	if err != nil {
		return nil, err
	}
	out := api.ListMyBlocks200JSONResponse{People: make([]api.BlockedPerson, len(list))}
	for i, p := range list {
		out.People[i] = api.BlockedPerson{Id: p.UID, Name: p.Name}
	}
	return out, nil
}

// UnblockPerson undoes one of the caller's blocks.
func (h *handlers) UnblockPerson(ctx context.Context, req api.UnblockPersonRequestObject) (api.UnblockPersonResponseObject, error) {
	id, err := identity(ctx, "UnblockPerson")
	if err != nil {
		return nil, err
	}
	if h.posts == nil {
		return api.UnblockPerson503JSONResponse{UnavailableJSONResponse: postsOff(ctx)}, nil
	}
	if err := h.posts.Unblock(ctx, id.UserID, req.UserId); err != nil {
		return nil, err
	}
	return api.UnblockPerson204Response{}, nil
}
