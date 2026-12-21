package firestorerepo

import (
	"context"
	"errors"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/iterator"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const bookingFilesCollection = "files"

// BookingFiles implements repo.BookingFiles, under trips/{trip}/bookings/{booking}/files.
type BookingFiles struct {
	client *firestore.Client
}

var _ repo.BookingFiles = (*BookingFiles)(nil)

// NewBookingFiles returns the Firestore-backed booking file store.
func NewBookingFiles(client *firestore.Client) *BookingFiles { return &BookingFiles{client: client} }

type bookingFileDoc struct {
	Name        string    `firestore:"name"`
	ContentType string    `firestore:"contentType"`
	Size        int64     `firestore:"size"`
	Ready       bool      `firestore:"ready"`
	CreatedBy   string    `firestore:"createdBy"`
	CreatedAt   time.Time `firestore:"createdAt,serverTimestamp"`
}

func (s *BookingFiles) col(tripID, bookingID string) *firestore.CollectionRef {
	return s.client.Collection(tripsCollection).Doc(tripID).
		Collection(bookingsCollection).Doc(bookingID).Collection(bookingFilesCollection)
}

func bookingFileFromSnap(bookingID string, snap *firestore.DocumentSnapshot) (model.BookingFile, error) {
	var d bookingFileDoc
	if err := snap.DataTo(&d); err != nil {
		return model.BookingFile{}, mapErr("decode booking file", err)
	}
	return model.BookingFile{
		ID: snap.Ref.ID, BookingID: bookingID, Name: d.Name, ContentType: d.ContentType, Size: d.Size,
		Ready: d.Ready, CreatedBy: d.CreatedBy, CreatedAt: d.CreatedAt,
	}, nil
}

// Create stores a new file record, not ready yet.
func (s *BookingFiles) Create(ctx context.Context, tripID string, f model.BookingFile) (model.BookingFile, error) {
	if err := f.Validate(); err != nil {
		return model.BookingFile{}, err
	}
	d := bookingFileDoc{Name: f.Name, ContentType: f.ContentType, Size: f.Size, CreatedBy: f.CreatedBy}
	if _, err := s.col(tripID, f.BookingID).Doc(f.ID).Create(ctx, d); err != nil {
		return model.BookingFile{}, mapErr("create booking file", err)
	}
	return s.Get(ctx, tripID, f.BookingID, f.ID)
}

// Get returns one file record.
func (s *BookingFiles) Get(ctx context.Context, tripID, bookingID, id string) (model.BookingFile, error) {
	snap, err := s.col(tripID, bookingID).Doc(id).Get(ctx)
	if err != nil {
		return model.BookingFile{}, mapErr("get booking file", err)
	}
	return bookingFileFromSnap(bookingID, snap)
}

// List returns the booking's file records, oldest first.
func (s *BookingFiles) List(ctx context.Context, tripID, bookingID string) ([]model.BookingFile, error) {
	iter := s.col(tripID, bookingID).OrderBy("createdAt", firestore.Asc).Documents(ctx)
	defer iter.Stop()
	var out []model.BookingFile
	for {
		snap, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			return out, nil
		}
		if err != nil {
			return nil, mapErr("list booking files", err)
		}
		f, err := bookingFileFromSnap(bookingID, snap)
		if err != nil {
			return nil, err
		}
		out = append(out, f)
	}
}

// MarkReady turns the record ready.
func (s *BookingFiles) MarkReady(ctx context.Context, tripID, bookingID, id string) (model.BookingFile, error) {
	if _, err := s.col(tripID, bookingID).Doc(id).Update(ctx, []firestore.Update{{Path: "ready", Value: true}}); err != nil {
		return model.BookingFile{}, mapErr("mark booking file ready", err)
	}
	return s.Get(ctx, tripID, bookingID, id)
}

// Delete removes the record.
func (s *BookingFiles) Delete(ctx context.Context, tripID, bookingID, id string) error {
	_, err := s.col(tripID, bookingID).Doc(id).Delete(ctx)
	return mapErr("delete booking file", err)
}
