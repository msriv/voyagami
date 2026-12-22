package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"log/slog"
	"net/http"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/moderation"
	"github.com/msriv/voyagami/services/api/internal/repo"
	"github.com/msriv/voyagami/services/api/internal/vertex"
)

type fakePosts struct {
	by      map[string]model.Post
	reports map[string]bool // postID_uid
	blocks  map[[2]string]string
}

func (f *fakePosts) Create(_ context.Context, p model.Post) (model.Post, error) {
	p.Status = model.PostDraft
	f.by[p.ID] = p
	return p, p.Validate()
}
func (f *fakePosts) Get(_ context.Context, id string) (model.Post, error) {
	p, ok := f.by[id]
	if !ok {
		return p, repo.ErrNotFound
	}
	return p, nil
}
func (f *fakePosts) ByAuthor(_ context.Context, uid string) (out []model.Post, _ error) {
	for _, p := range f.by {
		if p.AuthorUID == uid {
			out = append(out, p)
		}
	}
	return out, nil
}
func (f *fakePosts) Publish(_ context.Context, id string, now time.Time) (model.Post, error) {
	p := f.by[id]
	p.Status, p.PublishedAt = model.PostLive, now
	f.by[id] = p
	return p, nil
}
func (f *fakePosts) Live(_ context.Context, after model.Post, limit int) (out []model.Post, _ error) {
	for _, p := range f.by {
		if p.Status == model.PostLive && (after.ID == "" || p.PublishedAt.Before(after.PublishedAt)) {
			out = append(out, p)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].PublishedAt.After(out[j].PublishedAt) })
	return out[:min(limit, len(out))], nil
}
func (f *fakePosts) Delete(_ context.Context, id string) error { delete(f.by, id); return nil }
func (f *fakePosts) Report(_ context.Context, id, uid, _ string, _ time.Time) (model.Post, error) {
	p := f.by[id]
	if !f.reports[id+"_"+uid] {
		f.reports[id+"_"+uid] = true
		p.Reports++
	}
	if p.Reports >= model.ReportsToHide {
		p.Status = model.PostHidden
	}
	f.by[id] = p
	return p, nil
}
func (f *fakePosts) Hidden(_ context.Context, uid string) (model.FeedHidden, error) {
	h := model.FeedHidden{Posts: map[string]bool{}, Authors: map[string]bool{}}
	for id := range f.by {
		h.Posts[id] = f.reports[id+"_"+uid]
	}
	for k := range f.blocks {
		if k[0] == uid {
			h.Authors[k[1]] = true
		}
		if k[1] == uid {
			h.Authors[k[0]] = true
		}
	}
	return h, nil
}
func (f *fakePosts) Block(_ context.Context, uid string, who model.BlockedPerson, _ time.Time) error {
	f.blocks[[2]string{uid, who.UID}] = who.Name
	return nil
}
func (f *fakePosts) Unblock(_ context.Context, uid, other string) error {
	delete(f.blocks, [2]string{uid, other})
	return nil
}
func (f *fakePosts) Blocked(_ context.Context, uid string) (out []model.BlockedPerson, _ error) {
	for k, name := range f.blocks {
		if k[0] == uid {
			out = append(out, model.BlockedPerson{UID: k[1], Name: name})
		}
	}
	return out, nil
}

// postBucket keeps real bytes, so what is stored can be compared with what was checked.
type postBucket struct {
	fakeMedia
	bytes map[string][]byte
}

func (b *postBucket) Read(_ context.Context, object string, _ int64) ([]byte, error) {
	d, ok := b.bytes[object]
	if !ok {
		return nil, repo.ErrNotFound
	}
	return d, nil
}
func (b *postBucket) Put(_ context.Context, object, _ string, data []byte) error {
	b.bytes[object] = data
	return nil
}
func (b *postBucket) Delete(_ context.Context, object string) error {
	delete(b.bytes, object)
	return nil
}
func (b *postBucket) DeletePrefix(_ context.Context, prefix string) error {
	for k := range b.bytes {
		if strings.HasPrefix(k, prefix) {
			delete(b.bytes, k)
		}
	}
	return nil
}

type fakeChecker struct {
	verdict moderation.Verdict
	err     error
	seen    moderation.Input
	during  func()
}

func (c *fakeChecker) Check(_ context.Context, in moderation.Input) (moderation.Verdict, vertex.Usage, error) {
	c.seen = in
	if c.during != nil {
		c.during()
	}
	return c.verdict, vertex.Usage{}, c.err
}

type namedProfile struct{ Profile }

func (namedProfile) Get(_ context.Context, uid string) (model.User, error) {
	return model.User{ID: uid, DisplayName: "Traveller " + strings.TrimPrefix(uid, "u-")}, nil
}

type feedTest struct {
	t       *testing.T
	h       http.Handler
	posts   *fakePosts
	bucket  *postBucket
	checker *fakeChecker
}

func newFeedTest(t *testing.T) *feedTest {
	f := &feedTest{t: t,
		posts:   &fakePosts{by: map[string]model.Post{}, reports: map[string]bool{}, blocks: map[[2]string]string{}},
		bucket:  &postBucket{bytes: map[string][]byte{}},
		checker: &fakeChecker{},
	}
	v := tokenVerifier{"a": "u-a", "b": "u-b", "c": "u-c", "d": "u-d"}
	log := slog.New(slog.DiscardHandler)
	f.h = NewHandler(log, v, WithProfile(namedProfile{}), WithPosts(f.posts, f.bucket, f.checker, log))
	return f
}

// draft creates a draft and uploads a picture with camera data for each photo.
func (f *feedTest) draft(who string, photos int) api.PostDraft {
	f.t.Helper()
	rec := call(f.h, "POST", "/v1/posts", who, fmt.Sprintf(`{"text":"Egg coffee at dawn","place":"Hanoi","photos":%d,"rulesVersion":1}`, photos))
	var d api.PostDraft
	_ = json.Unmarshal(rec.Body.Bytes(), &d)
	if rec.Code != 201 || len(d.Uploads) != photos {
		f.t.Fatalf("draft: %d %s", rec.Code, rec.Body)
	}
	for _, u := range d.Uploads {
		f.bucket.bytes[strings.TrimPrefix(u.Url, "https://upload.test/")] = withExif()
	}
	return d
}

// withExif is a small JPEG that carries camera data.
func withExif() []byte {
	var b bytes.Buffer
	_ = jpeg.Encode(&b, image.NewGray(image.Rect(0, 0, 8, 8)), nil)
	return append(append([]byte{0xFF, 0xD8, 0xFF, 0xE1, 0, 10}, "Exif GPS"...), b.Bytes()[2:]...)
}

func (f *feedTest) publish(who, id string) (int, api.PostResult) {
	rec := call(f.h, "POST", "/v1/posts/"+id+"/publish", who, "")
	var r api.PostResult
	_ = json.Unmarshal(rec.Body.Bytes(), &r)
	return rec.Code, r
}

func (f *feedTest) feed(who, query string) api.PostPage {
	f.t.Helper()
	rec := call(f.h, "GET", "/v1/posts"+query, who, "")
	var p api.PostPage
	_ = json.Unmarshal(rec.Body.Bytes(), &p)
	if rec.Code != 200 {
		f.t.Fatalf("feed: %d %s", rec.Code, rec.Body)
	}
	return p
}

func TestPostIsSeenOnlyAfterTheCheck(t *testing.T) {
	f := newFeedTest(t)
	d := f.draft("a", 2)
	if n := len(f.feed("a", "").Posts) + len(f.feed("b", "").Posts); n != 0 {
		t.Fatalf("a draft is on the feed")
	}
	if c, _ := f.publish("b", d.PostId); c != 404 {
		t.Errorf("someone else publishes: %d", c)
	}

	// A broken check shares nothing and can be tried again.
	f.checker.err = errors.New("model down")
	if c, _ := f.publish("a", d.PostId); c != 503 || len(f.feed("b", "").Posts) != 0 {
		t.Fatalf("a failed check must not share: %d", c)
	}
	f.checker.err = nil
	// An upload swapped while the check runs must not reach anyone.
	f.checker.during = func() {
		for k := range f.bucket.bytes {
			f.bucket.bytes[k] = []byte("swapped")
		}
	}
	if c, r := f.publish("a", d.PostId); c != 200 || !r.Published {
		t.Fatalf("publish: %d %+v", c, r)
	}
	if in := f.checker.seen; in.Author != "Traveller a" || in.Place != "Hanoi" || in.Text != "Egg coffee at dawn" || len(in.Photos) != 2 {
		t.Errorf("checked %+v", in)
	}
	if len(f.bucket.bytes) != 2 {
		t.Errorf("the originals should be gone: %d objects", len(f.bucket.bytes))
	}
	for k, b := range f.bucket.bytes {
		if !bytes.Equal(b, f.checker.seen.Photos[0]) || bytes.Contains(b, []byte("GPS")) || strings.Contains(k, "uploads") {
			t.Errorf("%s is not the checked, cleaned picture", k)
		}
	}

	got := f.feed("b", "").Posts
	if len(got) != 1 || got[0].Mine || got[0].AvatarSeed != model.AvatarSeed("u-a") || got[0].AuthorName != "Traveller a" || len(got[0].Photos) != 2 || !strings.Contains(got[0].Photos[0], d.PostId) {
		t.Fatalf("feed: %+v", got)
	}
	if !f.feed("a", "").Posts[0].Mine {
		t.Error("the author's own post should say so")
	}
	if body := call(f.h, "GET", "/v1/posts", "b", "").Body.String(); strings.Contains(body, "u-a") {
		t.Errorf("the feed gives away the author's ID: %s", body)
	}
	if c, r := f.publish("a", d.PostId); c != 200 || !r.Published {
		t.Errorf("publishing twice is harmless: %d %+v", c, r)
	}
}

func TestRejectedPostIsDeleted(t *testing.T) {
	f := newFeedTest(t)
	d := f.draft("a", 2)
	f.checker.verdict = moderation.Verdict{Reason: "nudity", Photo: 2}
	c, r := f.publish("a", d.PostId)
	if c != 200 || r.Published || r.Reason == nil || *r.Reason != "nudity" || r.Photo == nil || *r.Photo != 2 {
		t.Fatalf("%d %+v", c, r)
	}
	if len(f.posts.by) != 0 || len(f.bucket.bytes) != 0 {
		t.Errorf("a rejected post must leave nothing behind: %v, %d files", f.posts.by, len(f.bucket.bytes))
	}
}

func TestPostInput(t *testing.T) {
	f := newFeedTest(t)
	for name, body := range map[string]string{
		"nothing to share": `{"text":" ","photos":0,"rulesVersion":1}`,
		"too many photos":  `{"text":"x","photos":5,"rulesVersion":1}`,
		"rules not agreed": `{"text":"x","photos":0,"rulesVersion":0}`,
		"too long":         `{"text":"` + strings.Repeat("x", 2001) + `","photos":0,"rulesVersion":1}`,
	} {
		if c := call(f.h, "POST", "/v1/posts", "a", body).Code; c != 400 {
			t.Errorf("%s: %d", name, c)
		}
	}
	d := f.draft("a", 1)
	clear(f.bucket.bytes)
	if c, _ := f.publish("a", d.PostId); c != 409 {
		t.Errorf("photo not uploaded: %d", c)
	}
	d2 := f.draft("a", 1)
	if _, ok := f.posts.by[d.PostId]; ok || len(f.posts.by) != 1 {
		t.Error("a new draft should drop the old one")
	}
	for k := range f.bucket.bytes {
		f.bucket.bytes[k] = []byte("<html>")
	}
	if c, _ := f.publish("a", d2.PostId); c != 400 || len(f.posts.by) != 0 {
		t.Errorf("not a picture: %d", c)
	}
	if c := call(f.h, "GET", "/v1/posts?cursor=nonsense", "a", "").Code; c != 400 {
		t.Errorf("bad cursor: %d", c)
	}
	if c := call(f.h, "GET", "/v1/posts", "", "").Code; c != 401 {
		t.Errorf("needs sign-in: %d", c)
	}
	off := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"a": "u-a"})
	if c := call(off, "GET", "/v1/posts", "a", "").Code; c != 503 {
		t.Errorf("off: %d", c)
	}
}

func TestReportBlockAndDelete(t *testing.T) {
	f := newFeedTest(t)
	var ids []string
	for range 2 {
		d := f.draft("a", 1)
		f.publish("a", d.PostId)
		ids = append(ids, d.PostId)
	}
	report := func(who, id string) int {
		return call(f.h, "POST", "/v1/posts/"+id+"/report", who, `{"reason":"spam"}`).Code
	}
	if c := report("a", ids[0]); c != 404 {
		t.Errorf("reporting your own: %d", c)
	}
	if c := call(f.h, "POST", "/v1/posts/"+ids[0]+"/report", "b", `{"reason":"boring"}`).Code; c != 400 {
		t.Errorf("unknown reason: %d", c)
	}
	report("b", ids[0])
	if c := report("b", ids[0]); c != 204 {
		t.Errorf("reporting twice: %d", c)
	}
	if b, c := len(f.feed("b", "").Posts), len(f.feed("c", "").Posts); b != 1 || c != 2 {
		t.Errorf("after one report the reporter sees %d and others %d", b, c)
	}
	report("c", ids[0])
	report("d", ids[0])
	if n := len(f.feed("a", "").Posts); n != 1 {
		t.Errorf("three reports should hide it from everyone: %d left", n)
	}

	if c := call(f.h, "POST", "/v1/posts/"+ids[1]+"/block", "b", "").Code; c != 204 {
		t.Fatalf("block: %d", c)
	}
	d := f.draft("b", 0)
	f.publish("b", d.PostId)
	if b, a := f.feed("b", "").Posts, f.feed("a", "").Posts; len(b) != 1 || !b[0].Mine || len(a) != 1 || !a[0].Mine {
		t.Errorf("a block works both ways: b sees %+v, a sees %+v", b, a)
	}
	var blocks api.BlockList
	_ = json.Unmarshal(call(f.h, "GET", "/v1/me/blocks", "b", "").Body.Bytes(), &blocks)
	if len(blocks.People) != 1 || blocks.People[0].Name != "Traveller a" {
		t.Fatalf("blocks: %+v", blocks)
	}
	call(f.h, "DELETE", "/v1/me/blocks/"+blocks.People[0].Id, "b", "")
	if n := len(f.feed("b", "").Posts); n != 2 {
		t.Errorf("after unblocking: %d", n)
	}

	if c := call(f.h, "DELETE", "/v1/posts/"+ids[1], "b", "").Code; c != 404 {
		t.Errorf("deleting someone else's: %d", c)
	}
	if c := call(f.h, "DELETE", "/v1/posts/"+ids[1], "a", "").Code; c != 204 || f.posts.by[ids[1]].ID != "" {
		t.Errorf("delete: %d", c)
	}
	for k := range f.bucket.bytes {
		if strings.Contains(k, ids[1]) {
			t.Errorf("%s outlived its post", k)
		}
	}
}

func TestFeedPages(t *testing.T) {
	f := newFeedTest(t)
	start := time.Now().UTC().Truncate(time.Microsecond)
	for i := range 25 {
		id, author := fmt.Sprintf("p%02d", i), "u-a"
		if i%2 == 1 {
			author = "u-c"
		}
		f.posts.by[id] = model.Post{ID: id, AuthorUID: author, Status: model.PostLive, PublishedAt: start.Add(-time.Duration(i) * time.Minute)}
	}
	f.posts.blocks[[2]string{"u-b", "u-c"}] = "C"
	var got []string
	cursor, pages := "", 0
	for {
		page := f.feed("b", "?limit=5&cursor="+cursor)
		for _, p := range page.Posts {
			got = append(got, p.Id)
		}
		pages++
		if page.NextCursor == nil || pages > 10 {
			break
		}
		if len(page.Posts) != 5 {
			t.Errorf("page %d has %d posts though more follow", pages, len(page.Posts))
		}
		cursor = *page.NextCursor
	}
	if len(got) != 13 || !sort.StringsAreSorted(got) || got[12] != "p24" {
		t.Errorf("every post by a, once, in order: %v", got)
	}
}
