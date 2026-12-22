package firestorerepo

import (
	"context"
	"time"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const savedCollection = "saved"

// SavedPlaces implements repo.SavedPlaces on trips/{tripId}/saved.
type SavedPlaces struct {
	client *firestore.Client
}

var _ repo.SavedPlaces = (*SavedPlaces)(nil)

// NewSavedPlaces returns the Firestore-backed store of places without a day.
func NewSavedPlaces(client *firestore.Client) *SavedPlaces { return &SavedPlaces{client: client} }

type savedDoc struct {
	Place     placeDoc  `firestore:"place"`
	Note      string    `firestore:"note,omitempty"`
	SavedBy   string    `firestore:"savedBy"`
	CreatedAt time.Time `firestore:"createdAt"`
}

func (s *SavedPlaces) all(tripID string) *firestore.CollectionRef {
	return s.client.Collection(tripsCollection).Doc(tripID).Collection(savedCollection)
}

func savedFromSnap(snap *firestore.DocumentSnapshot) (model.SavedPlace, error) {
	var d savedDoc
	if err := snap.DataTo(&d); err != nil {
		return model.SavedPlace{}, mapErr("decode saved place", err)
	}
	return model.SavedPlace{Place: refFromDoc(d.Place), Note: d.Note, SavedBy: d.SavedBy, SavedAt: d.CreatedAt}, nil
}

// Save keeps a place once: the ID comes from the place, so a second save finds the first.
func (s *SavedPlaces) Save(ctx context.Context, tripID string, p model.SavedPlace) (model.SavedPlace, error) {
	if err := p.Validate(); err != nil {
		return model.SavedPlace{}, err
	}
	p.SavedAt = time.Now().UTC().Truncate(time.Microsecond)
	_, err := s.all(tripID).Doc(p.ID()).Create(ctx, savedDoc{Place: refToDoc(p.Place), Note: p.Note, SavedBy: p.SavedBy, CreatedAt: p.SavedAt})
	if isAlreadyExists(err) {
		return s.Get(ctx, tripID, p.ID())
	}
	if err != nil {
		return model.SavedPlace{}, mapErr("save place", err)
	}
	return p, nil
}

// List returns the newest first.
func (s *SavedPlaces) List(ctx context.Context, tripID string) ([]model.SavedPlace, error) {
	snaps, err := s.all(tripID).OrderBy("createdAt", firestore.Desc).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list saved places", err)
	}
	out := make([]model.SavedPlace, len(snaps))
	for i, snap := range snaps {
		if out[i], err = savedFromSnap(snap); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// Get returns one saved place.
func (s *SavedPlaces) Get(ctx context.Context, tripID, id string) (model.SavedPlace, error) {
	snap, err := s.all(tripID).Doc(id).Get(ctx)
	if err != nil {
		return model.SavedPlace{}, mapErr("get saved place", err)
	}
	return savedFromSnap(snap)
}

// Delete removes one.
func (s *SavedPlaces) Delete(ctx context.Context, tripID, id string) error {
	_, err := s.all(tripID).Doc(id).Delete(ctx)
	return mapErr("delete saved place", err)
}
