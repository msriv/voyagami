package firestorerepo

import (
	"context"
	"errors"
	"sort"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/iterator"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const (
	postsCollection       = "posts"
	postReportsCollection = "postReports"
	blocksCollection      = "blocks"
)

// Posts implements repo.Posts.
type Posts struct {
	client *firestore.Client
}

var _ repo.Posts = (*Posts)(nil)

// NewPosts returns the Firestore-backed store of shared travel logs.
func NewPosts(client *firestore.Client) *Posts { return &Posts{client: client} }

type postDoc struct {
	AuthorUID    string    `firestore:"authorUid"`
	AuthorName   string    `firestore:"authorName"`
	Text         string    `firestore:"text"`
	Place        string    `firestore:"place"`
	PhotoIDs     []string  `firestore:"photoIds"`
	Status       string    `firestore:"status"`
	RulesVersion int       `firestore:"rulesVersion"`
	Reports      int       `firestore:"reports"`
	CreatedAt    time.Time `firestore:"createdAt"`
	PublishedAt  time.Time `firestore:"publishedAt,omitempty"`
	// FeedAt equals PublishedAt while the post is live and is absent otherwise.
	// The feed query sorts on it, so drafts and hidden posts never match and no
	// composite index is needed.
	FeedAt time.Time `firestore:"feedAt,omitempty"`
}

type postReportDoc struct {
	PostID    string    `firestore:"postId"`
	UID       string    `firestore:"uid"`
	Reason    string    `firestore:"reason"`
	CreatedAt time.Time `firestore:"createdAt"`
}

type blockDoc struct {
	ByUID     string    `firestore:"byUid"`
	UID       string    `firestore:"uid"`
	Name      string    `firestore:"name"`
	CreatedAt time.Time `firestore:"createdAt"`
}

func (s *Posts) ref(id string) *firestore.DocumentRef {
	return s.client.Collection(postsCollection).Doc(id)
}

func (s *Posts) blockRef(by, uid string) *firestore.DocumentRef {
	return s.client.Collection(blocksCollection).Doc(by + "_" + uid)
}

func postFromSnap(snap *firestore.DocumentSnapshot) (model.Post, error) {
	var d postDoc
	if err := snap.DataTo(&d); err != nil {
		return model.Post{}, mapErr("decode post", err)
	}
	return model.Post{
		ID: snap.Ref.ID, AuthorUID: d.AuthorUID, AuthorName: d.AuthorName, Text: d.Text, Place: d.Place, PhotoIDs: d.PhotoIDs,
		Status: model.PostStatus(d.Status), RulesVersion: d.RulesVersion, Reports: d.Reports, CreatedAt: d.CreatedAt, PublishedAt: d.PublishedAt,
	}, nil
}

// Create stores a draft.
func (s *Posts) Create(ctx context.Context, p model.Post) (model.Post, error) {
	if err := p.Validate(); err != nil {
		return model.Post{}, err
	}
	p.Status, p.Reports, p.CreatedAt, p.PublishedAt = model.PostDraft, 0, micro(time.Now()), time.Time{}
	if p.PhotoIDs == nil {
		p.PhotoIDs = []string{}
	}
	_, err := s.ref(p.ID).Create(ctx, postDoc{
		AuthorUID: p.AuthorUID, AuthorName: p.AuthorName, Text: p.Text, Place: p.Place, PhotoIDs: p.PhotoIDs,
		Status: string(p.Status), RulesVersion: p.RulesVersion, CreatedAt: p.CreatedAt,
	})
	return p, mapErr("create post", err)
}

// Get returns one post in any state.
func (s *Posts) Get(ctx context.Context, id string) (model.Post, error) {
	if id == "" {
		return model.Post{}, repo.ErrNotFound
	}
	snap, err := s.ref(id).Get(ctx)
	if err != nil {
		return model.Post{}, mapErr("get post", err)
	}
	return postFromSnap(snap)
}

func (s *Posts) query(ctx context.Context, q firestore.Query) ([]model.Post, error) {
	iter := q.Documents(ctx)
	defer iter.Stop()
	var out []model.Post
	for {
		snap, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			return out, nil
		}
		if err != nil {
			return nil, mapErr("list posts", err)
		}
		p, err := postFromSnap(snap)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
}

// ByAuthor returns everything one person posted.
func (s *Posts) ByAuthor(ctx context.Context, uid string) ([]model.Post, error) {
	return s.query(ctx, s.client.Collection(postsCollection).Where("authorUid", "==", uid))
}

// Live returns live posts, newest first.
func (s *Posts) Live(ctx context.Context, after model.Post, limit int) ([]model.Post, error) {
	q := s.client.Collection(postsCollection).OrderBy("feedAt", firestore.Desc).OrderBy(firestore.DocumentID, firestore.Desc).Limit(limit)
	if after.ID != "" {
		q = q.StartAfter(after.PublishedAt, after.ID)
	}
	return s.query(ctx, q)
}

// change reads a post, lets fn decide the updates, and returns the post as it then is.
func (s *Posts) change(ctx context.Context, op, id string, fn func(tx *firestore.Transaction, p *model.Post) ([]firestore.Update, error)) (model.Post, error) {
	var out model.Post
	err := s.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		snap, err := tx.Get(s.ref(id))
		if err != nil {
			return err
		}
		if out, err = postFromSnap(snap); err != nil {
			return err
		}
		ups, err := fn(tx, &out)
		if err != nil || len(ups) == 0 {
			return err
		}
		return tx.Update(s.ref(id), ups)
	})
	return out, mapErr(op, err)
}

// Publish makes a draft live.
func (s *Posts) Publish(ctx context.Context, id string, now time.Time) (model.Post, error) {
	return s.change(ctx, "publish post", id, func(_ *firestore.Transaction, p *model.Post) ([]firestore.Update, error) {
		if p.Status != model.PostDraft {
			return nil, nil
		}
		p.Status, p.PublishedAt = model.PostLive, micro(now)
		return []firestore.Update{
			{Path: "status", Value: string(p.Status)}, {Path: "publishedAt", Value: p.PublishedAt}, {Path: "feedAt", Value: p.PublishedAt},
		}, nil
	})
}

// Delete removes a post.
func (s *Posts) Delete(ctx context.Context, id string) error {
	_, err := s.ref(id).Delete(ctx)
	return mapErr("delete post", err)
}

// Report records a report once per person and hides the post at the threshold.
func (s *Posts) Report(ctx context.Context, id, uid, reason string, now time.Time) (model.Post, error) {
	report := s.client.Collection(postReportsCollection).Doc(id + "_" + uid)
	return s.change(ctx, "report post", id, func(tx *firestore.Transaction, p *model.Post) ([]firestore.Update, error) {
		if _, err := tx.Get(report); err == nil {
			return nil, nil
		} else if !isNotFound(err) {
			return nil, err
		}
		if err := tx.Create(report, postReportDoc{PostID: id, UID: uid, Reason: reason, CreatedAt: micro(now)}); err != nil {
			return nil, err
		}
		p.Reports++
		ups := []firestore.Update{{Path: "reports", Value: p.Reports}}
		if p.Reports >= model.ReportsToHide && p.Status == model.PostLive {
			p.Status = model.PostHidden
			ups = append(ups, firestore.Update{Path: "status", Value: string(p.Status)}, firestore.Update{Path: "feedAt", Value: firestore.Delete})
		}
		return ups, nil
	})
}

// Hidden returns what the person must not see.
func (s *Posts) Hidden(ctx context.Context, uid string) (model.FeedHidden, error) {
	h := model.FeedHidden{Posts: map[string]bool{}, Authors: map[string]bool{}}
	for _, q := range []struct {
		from    firestore.Query
		field   string
		collect map[string]bool
	}{
		{s.client.Collection(postReportsCollection).Where("uid", "==", uid), "postId", h.Posts},
		{s.client.Collection(blocksCollection).Where("byUid", "==", uid), "uid", h.Authors},
		{s.client.Collection(blocksCollection).Where("uid", "==", uid), "byUid", h.Authors},
	} {
		snaps, err := q.from.Documents(ctx).GetAll()
		if err != nil {
			return h, mapErr("list hidden", err)
		}
		for _, snap := range snaps {
			if v, ok := snap.Data()[q.field].(string); ok {
				q.collect[v] = true
			}
		}
	}
	return h, nil
}

// Block hides two people's posts from each other.
func (s *Posts) Block(ctx context.Context, uid string, who model.BlockedPerson, now time.Time) error {
	_, err := s.blockRef(uid, who.UID).Set(ctx, blockDoc{ByUID: uid, UID: who.UID, Name: who.Name, CreatedAt: micro(now)})
	return mapErr("block", err)
}

// Unblock undoes the person's own block.
func (s *Posts) Unblock(ctx context.Context, uid, blockedUID string) error {
	_, err := s.blockRef(uid, blockedUID).Delete(ctx)
	return mapErr("unblock", err)
}

// Blocked lists the people this person blocked, by name.
func (s *Posts) Blocked(ctx context.Context, uid string) ([]model.BlockedPerson, error) {
	snaps, err := s.client.Collection(blocksCollection).Where("byUid", "==", uid).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list blocks", err)
	}
	out := make([]model.BlockedPerson, 0, len(snaps))
	for _, snap := range snaps {
		var d blockDoc
		if err := snap.DataTo(&d); err != nil {
			return nil, mapErr("decode block", err)
		}
		out = append(out, model.BlockedPerson{UID: d.UID, Name: d.Name})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}
