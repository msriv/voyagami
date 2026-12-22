package firestorerepo

import (
	"context"
	"crypto/rand"
	"encoding/base32"
	"strings"
	"time"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const (
	mailAddressCollection = "bookingMailAddresses"
	bookingMailCollection = "bookingMail"
)

// BookingMail implements repo.BookingMail on bookingMailAddresses/{name} and
// users/{uid}/bookingMail/{id}.
type BookingMail struct {
	client *firestore.Client
}

var _ repo.BookingMail = (*BookingMail)(nil)

// NewBookingMail returns the Firestore-backed store of forwarded emails.
func NewBookingMail(client *firestore.Client) *BookingMail { return &BookingMail{client: client} }

type mailAddressDoc struct {
	UID string `firestore:"uid"`
	// Day (UTC, YYYY-MM-DD) and Count hold how many emails came that day.
	Day       string    `firestore:"day,omitempty"`
	Count     int       `firestore:"count,omitempty"`
	CreatedAt time.Time `firestore:"createdAt,serverTimestamp"`
}

type foundBookingDoc struct {
	Booking    bookingDoc `firestore:"booking"`
	Confidence float64    `firestore:"confidence"`
}

type bookingMailDoc struct {
	From       string            `firestore:"from"`
	ReceivedAt time.Time         `firestore:"receivedAt"`
	Found      []foundBookingDoc `firestore:"found"`
}

func (s *BookingMail) addresses() *firestore.CollectionRef {
	return s.client.Collection(mailAddressCollection)
}

func (s *BookingMail) mails(uid string) *firestore.CollectionRef {
	return s.client.Collection(usersCollection).Doc(uid).Collection(bookingMailCollection)
}

// newMailName makes a name nobody can guess, because whoever knows it can write
// to the person: 60 random bits as 12 letters and digits.
func newMailName() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b) // never fails: it ends the program instead
	return strings.ToLower(base32.StdEncoding.EncodeToString(b)[:12])
}

// Address implements repo.BookingMail.
func (s *BookingMail) Address(ctx context.Context, uid string) (string, error) {
	have, err := s.addresses().Where("uid", "==", uid).Limit(1).Documents(ctx).GetAll()
	if err != nil {
		return "", mapErr("find mail address", err)
	}
	if len(have) > 0 {
		return have[0].Ref.ID, nil
	}
	return s.create(ctx, uid)
}

func (s *BookingMail) create(ctx context.Context, uid string) (string, error) {
	name := newMailName()
	_, err := s.addresses().Doc(name).Create(ctx, mailAddressDoc{UID: uid})
	return name, mapErr("create mail address", err)
}

// NewAddress implements repo.BookingMail.
func (s *BookingMail) NewAddress(ctx context.Context, uid string) (string, error) {
	have, err := s.addresses().Where("uid", "==", uid).Documents(ctx).GetAll()
	if err != nil {
		return "", mapErr("find mail address", err)
	}
	for _, snap := range have {
		if _, err := snap.Ref.Delete(ctx); err != nil {
			return "", mapErr("delete mail address", err)
		}
	}
	return s.create(ctx, uid)
}

// Take implements repo.BookingMail.
func (s *BookingMail) Take(ctx context.Context, name string, now time.Time) (string, error) {
	if name == "" || strings.Contains(name, "/") {
		return "", repo.ErrNotFound
	}
	var uid string
	ref, day := s.addresses().Doc(name), now.UTC().Format(time.DateOnly)
	err := s.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		snap, err := tx.Get(ref)
		if err != nil {
			return err
		}
		var d mailAddressDoc
		if err := snap.DataTo(&d); err != nil {
			return err
		}
		if d.Day != day {
			d.Day, d.Count = day, 0
		}
		if d.Count >= model.BookingMailsPerDay {
			return repo.ErrConflict
		}
		uid = d.UID
		return tx.Update(ref, []firestore.Update{{Path: "day", Value: day}, {Path: "count", Value: d.Count + 1}})
	})
	return uid, mapErr("take mail", err)
}

// Add implements repo.BookingMail.
func (s *BookingMail) Add(ctx context.Context, uid string, m model.BookingMail) error {
	d := bookingMailDoc{From: m.From, ReceivedAt: m.ReceivedAt, Found: []foundBookingDoc{}}
	for _, f := range m.Found {
		b := bookingToDoc(f.Booking)
		b.CreatedAt = m.ReceivedAt // a server time cannot stand inside a list
		d.Found = append(d.Found, foundBookingDoc{Booking: b, Confidence: f.Confidence})
	}
	if _, err := s.mails(uid).Doc(m.ID).Create(ctx, d); err != nil {
		return mapErr("add booking mail", err)
	}
	old, err := s.mails(uid).Where("receivedAt", "<", m.ReceivedAt.Add(-model.BookingMailKept)).Documents(ctx).GetAll()
	if err != nil {
		return mapErr("find old booking mail", err)
	}
	for _, snap := range old {
		if _, err := snap.Ref.Delete(ctx); err != nil {
			return mapErr("delete old booking mail", err)
		}
	}
	return nil
}

// List implements repo.BookingMail.
func (s *BookingMail) List(ctx context.Context, uid string, now time.Time) ([]model.BookingMail, error) {
	snaps, err := s.mails(uid).Where("receivedAt", ">=", now.Add(-model.BookingMailKept)).OrderBy("receivedAt", firestore.Desc).Limit(50).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list booking mail", err)
	}
	out := make([]model.BookingMail, len(snaps))
	for i, snap := range snaps {
		var d bookingMailDoc
		if err := snap.DataTo(&d); err != nil {
			return nil, mapErr("decode booking mail", err)
		}
		out[i] = model.BookingMail{ID: snap.Ref.ID, From: d.From, ReceivedAt: d.ReceivedAt}
		for _, f := range d.Found {
			b := bookingFromDoc(f.Booking)
			b.CreatedAt = time.Time{}
			out[i].Found = append(out[i].Found, model.FoundBooking{Booking: b, Confidence: f.Confidence})
		}
	}
	return out, nil
}

// Delete implements repo.BookingMail.
func (s *BookingMail) Delete(ctx context.Context, uid, id string) error {
	_, err := s.mails(uid).Doc(id).Delete(ctx)
	return mapErr("delete booking mail", err)
}

// MoveToTrip implements repo.BookingMail.
func (s *BookingMail) MoveToTrip(ctx context.Context, uid, id, tripID string, bs []model.Booking) error {
	for _, b := range bs {
		if err := b.Validate(); err != nil {
			return err
		}
	}
	mail, bookings := s.mails(uid).Doc(id), s.client.Collection(tripsCollection).Doc(tripID).Collection(bookingsCollection)
	err := s.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		if _, err := tx.Get(mail); err != nil {
			return err
		}
		for _, b := range bs {
			d := bookingToDoc(b)
			d.Source = "forward"
			if err := tx.Create(bookings.Doc(b.ID), d); err != nil {
				return err
			}
		}
		return tx.Delete(mail)
	})
	return mapErr("move booking mail", err)
}
