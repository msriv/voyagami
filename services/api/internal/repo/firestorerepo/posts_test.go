package firestorerepo

import (
	"errors"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

func TestPosts(t *testing.T) {
	c := testClient(t)
	ctx := testCtx(t)
	s := NewPosts(c)
	author, reader := model.NewID(), model.NewID()
	// Far in the future, so posts other tests leave behind come after these.
	base := time.Date(2090, 1, 1, 0, 0, 0, 0, time.UTC).Add(time.Duration(time.Now().UnixNano() % 1e15)).Truncate(time.Microsecond) // as precise as Firestore keeps it

	var ids []string
	for i := range 3 {
		p, err := s.Create(ctx, model.Post{ID: model.NewID(), AuthorUID: author, AuthorName: "Asha", Text: "Hello", Place: "Hanoi", PhotoIDs: []string{"p1"}, RulesVersion: model.PostRulesVersion})
		if err != nil || p.Status != model.PostDraft {
			t.Fatalf("create: %+v %v", p, err)
		}
		ids = append(ids, p.ID)
		if i == 2 {
			break // stays a draft
		}
		// Both at the same instant, so paging has to use the ID as well.
		if p, err = s.Publish(ctx, p.ID, base); err != nil || p.Status != model.PostLive {
			t.Fatalf("publish: %+v %v", p, err)
		}
	}
	if again, err := s.Publish(ctx, ids[0], base.Add(time.Hour)); err != nil || !again.PublishedAt.Equal(base) {
		t.Errorf("publishing twice moved it: %v %v", again.PublishedAt, err)
	}
	if _, err := s.Create(ctx, model.Post{ID: ids[0], AuthorUID: author, Text: "x", RulesVersion: model.PostRulesVersion}); !errors.Is(err, repo.ErrAlreadyExists) {
		t.Errorf("duplicate: %v", err)
	}

	first, err := s.Live(ctx, model.Post{ID: "zzz", PublishedAt: base.Add(time.Microsecond)}, 1)
	if err != nil || len(first) != 1 || first[0].AuthorName != "Asha" || len(first[0].PhotoIDs) != 1 {
		t.Fatalf("first page: %+v %v", first, err)
	}
	second, err := s.Live(ctx, first[0], 1)
	if err != nil || len(second) != 1 || second[0].AuthorUID != author || second[0].ID == first[0].ID || second[0].ID == ids[2] {
		t.Fatalf("second page: %+v %v", second, err)
	}

	for i := range model.ReportsToHide {
		uid := reader
		if i > 0 {
			uid = model.NewID()
		}
		for range 2 { // the second time must not count
			p, err := s.Report(ctx, ids[0], uid, "spam", base)
			if err != nil || p.Reports != i+1 || (p.Status == model.PostHidden) != (i+1 == model.ReportsToHide) {
				t.Fatalf("report %d: %+v %v", i, p, err)
			}
		}
	}
	if left, _ := s.Live(ctx, model.Post{ID: "zzz", PublishedAt: base.Add(time.Microsecond)}, 1); len(left) != 1 || left[0].ID != ids[1] {
		t.Errorf("a hidden post is still live: %+v", left)
	}
	if _, err := s.Report(ctx, "missing", reader, "spam", base); !errors.Is(err, repo.ErrNotFound) {
		t.Errorf("report missing: %v", err)
	}

	if err := s.Block(ctx, reader, model.BlockedPerson{UID: author, Name: "Asha"}, base); err != nil {
		t.Fatal(err)
	}
	if h, err := s.Hidden(ctx, reader); err != nil || !h.Posts[ids[0]] || !h.Authors[author] {
		t.Errorf("reader's hidden: %+v %v", h, err)
	}
	if h, _ := s.Hidden(ctx, author); !h.Authors[reader] {
		t.Errorf("a block works both ways: %+v", h)
	}
	if b, err := s.Blocked(ctx, reader); err != nil || len(b) != 1 || b[0].Name != "Asha" {
		t.Errorf("blocked: %+v %v", b, err)
	}
	if b, _ := s.Blocked(ctx, author); len(b) != 0 {
		t.Errorf("the blocked person must not see who blocked them: %+v", b)
	}
	if err := s.Unblock(ctx, reader, author); err != nil {
		t.Fatal(err)
	}
	if h, _ := s.Hidden(ctx, reader); h.Authors[author] {
		t.Error("still hidden after unblocking")
	}
	if all, err := s.ByAuthor(ctx, author); err != nil || len(all) != 3 {
		t.Errorf("by author: %d %v", len(all), err)
	}
	if err := s.Delete(ctx, ids[1]); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Get(ctx, ids[1]); !errors.Is(err, repo.ErrNotFound) {
		t.Errorf("after delete: %v", err)
	}
}
