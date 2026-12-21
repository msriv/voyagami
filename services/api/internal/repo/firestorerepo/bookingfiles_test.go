package firestorerepo

import (
	"errors"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

func TestBookingFilesRoundTrip(t *testing.T) {
	c := testClient(t)
	ctx := testCtx(t)
	s := NewBookingFiles(c)
	trip, booking := model.NewID(), model.NewID()
	a := model.BookingFile{ID: model.NewID(), BookingID: booking, Name: "ticket.pdf", ContentType: "application/pdf", Size: 1200, CreatedBy: "u1"}
	got, err := s.Create(ctx, trip, a)
	if err != nil || got.Ready || got.Name != "ticket.pdf" || got.Size != 1200 || got.CreatedAt.IsZero() {
		t.Fatalf("create: %+v, %v", got, err)
	}
	if _, err := s.Create(ctx, trip, a); !errors.Is(err, repo.ErrAlreadyExists) {
		t.Fatalf("duplicate: %v", err)
	}
	if _, err := s.Create(ctx, trip, model.BookingFile{ID: model.NewID(), BookingID: booking, Name: "x", ContentType: "text/html", Size: 1}); err == nil {
		t.Fatal("bad type must be refused")
	}
	b := model.BookingFile{ID: model.NewID(), BookingID: booking, Name: "pass.png", ContentType: "image/png", Size: 50, CreatedBy: "u1"}
	if _, err := s.Create(ctx, trip, b); err != nil {
		t.Fatal(err)
	}
	if got, err = s.MarkReady(ctx, trip, booking, a.ID); err != nil || !got.Ready {
		t.Fatalf("ready: %+v, %v", got, err)
	}
	list, err := s.List(ctx, trip, booking)
	if err != nil || len(list) != 2 || list[0].ID != a.ID || !list[0].Ready || list[1].Ready {
		t.Fatalf("list: %+v, %v", list, err)
	}
	if _, err := s.MarkReady(ctx, trip, booking, "missing"); !errors.Is(err, repo.ErrNotFound) {
		t.Fatalf("ready missing: %v", err)
	}
	if err := s.Delete(ctx, trip, booking, a.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(ctx, trip, booking, a.ID); err != nil {
		t.Fatalf("delete twice: %v", err)
	}
	if _, err := s.Get(ctx, trip, booking, a.ID); !errors.Is(err, repo.ErrNotFound) {
		t.Fatalf("get deleted: %v", err)
	}
}
