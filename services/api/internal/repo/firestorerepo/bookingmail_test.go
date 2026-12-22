package firestorerepo

import (
	"errors"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

func TestBookingMail(t *testing.T) {
	client := testClient(t)
	ctx := testCtx(t)
	mail := NewBookingMail(client)
	uid := model.NewID()
	now := time.Now().UTC().Truncate(time.Microsecond)

	name, err := mail.Address(ctx, uid)
	if err != nil || len(name) != 12 {
		t.Fatalf("address %q, %v", name, err)
	}
	if again, err := mail.Address(ctx, uid); err != nil || again != name {
		t.Fatalf("second look: %q, %v", again, err)
	}
	for i := range model.BookingMailsPerDay {
		if got, err := mail.Take(ctx, name, now); err != nil || got != uid {
			t.Fatalf("mail %d: %q, %v", i, got, err)
		}
	}
	if _, err := mail.Take(ctx, name, now); !errors.Is(err, repo.ErrConflict) {
		t.Fatalf("over the day's limit: %v", err)
	}
	if _, err := mail.Take(ctx, name, now.Add(24*time.Hour)); err != nil {
		t.Fatalf("next day: %v", err)
	}
	other, err := mail.NewAddress(ctx, uid)
	if err != nil || other == name {
		t.Fatalf("new address %q, %v", other, err)
	}
	for _, gone := range []string{name, "", "a/b"} {
		if _, err := mail.Take(ctx, gone, now); !errors.Is(err, repo.ErrNotFound) {
			t.Fatalf("%q: %v", gone, err)
		}
	}

	flight := model.Booking{
		Kind: "flight", Title: "VN 123", StartsAt: now, From: &model.BookingPlace{Code: "BLR", Name: "Bengaluru"},
		Price: &model.Money{AmountMinor: 5, Currency: "INR"},
	}
	old := model.BookingMail{ID: "old", From: "a@example.com", ReceivedAt: now.Add(-model.BookingMailKept - time.Hour)}
	fresh := model.BookingMail{ID: "fresh", From: "b@example.com", ReceivedAt: now, Found: []model.FoundBooking{{Booking: flight, Confidence: 0.9}}}
	for _, m := range []model.BookingMail{old, fresh} {
		if err := mail.Add(ctx, uid, m); err != nil {
			t.Fatal(err)
		}
	}
	list, err := mail.List(ctx, uid, now)
	if err != nil || len(list) != 1 || list[0].From != "b@example.com" || len(list[0].Found) != 1 {
		t.Fatalf("list: %+v, %v", list, err)
	}
	if f := list[0].Found[0]; f.Confidence != 0.9 || f.Booking.Title != "VN 123" || !f.Booking.StartsAt.Equal(now) || f.Booking.From.Code != "BLR" || f.Booking.Price.Currency != "INR" {
		t.Fatalf("found: %+v", f)
	}
	if snap, err := mail.mails(uid).Doc("old").Get(ctx); !isNotFound(err) {
		t.Fatalf("the old one is still kept: %v, %v", snap.Exists(), err)
	}

	trip, _ := newOwnedTrip(t, NewTrips(client), "2026-11-21", "2026-11-29")
	flight.ID, flight.CreatedBy = model.NewID(), uid
	bad := flight
	bad.Title = ""
	var invalid *model.ValidationError
	if err := mail.MoveToTrip(ctx, uid, "fresh", trip.ID, []model.Booking{bad}); !errors.As(err, &invalid) {
		t.Fatalf("no title: %v", err)
	}
	if err := mail.MoveToTrip(ctx, uid, "fresh", trip.ID, []model.Booking{flight}); err != nil {
		t.Fatal(err)
	}
	flight.ID = model.NewID()
	if err := mail.MoveToTrip(ctx, uid, "fresh", trip.ID, []model.Booking{flight}); !errors.Is(err, repo.ErrNotFound) {
		t.Fatalf("a second time: %v", err)
	}
	if got, err := NewBookings(client).List(ctx, trip.ID); err != nil || len(got) != 1 || got[0].Title != "VN 123" || got[0].CreatedAt.IsZero() {
		t.Fatalf("on the trip: %+v, %v", got, err)
	}
}
