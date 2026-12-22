package firestorerepo

import (
	"context"
	"time"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const activityCollection = "activity"

// Activity implements repo.Activity.
type Activity struct {
	client *firestore.Client
}

var _ repo.Activity = (*Activity)(nil)

// NewActivity returns the Firestore-backed activity store.
func NewActivity(client *firestore.Client) *Activity { return &Activity{client: client} }

type activityDoc struct {
	Kind     string    `firestore:"kind"`
	ActorUID string    `firestore:"actorUid"`
	Subject  string    `firestore:"subject,omitempty"`
	TargetID string    `firestore:"targetId,omitempty"`
	Date     string    `firestore:"date,omitempty"`
	At       time.Time `firestore:"at"`
}

func (s *Activity) coll(tripID string) *firestore.CollectionRef {
	return s.client.Collection(tripsCollection).Doc(tripID).Collection(activityCollection)
}

// Add stores one change.
func (s *Activity) Add(ctx context.Context, tripID string, a model.Activity) error {
	_, err := s.coll(tripID).Doc(a.ID).Create(ctx, activityDoc{
		Kind: a.Kind, ActorUID: a.ActorUID, Subject: a.Subject, TargetID: a.TargetID, Date: a.Date, At: micro(a.At),
	})
	return mapErr("add activity", err)
}

// Latest returns the newest changes, newest first.
func (s *Activity) Latest(ctx context.Context, tripID string, limit int) ([]model.Activity, error) {
	snaps, err := s.coll(tripID).OrderBy("at", firestore.Desc).Limit(limit).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list activity", err)
	}
	out := make([]model.Activity, len(snaps))
	for i, snap := range snaps {
		var d activityDoc
		if err := snap.DataTo(&d); err != nil {
			return nil, mapErr("decode activity", err)
		}
		out[i] = model.Activity{
			ID: snap.Ref.ID, Kind: d.Kind, ActorUID: d.ActorUID, Subject: d.Subject, TargetID: d.TargetID, Date: d.Date, At: d.At,
		}
	}
	return out, nil
}
