package firestorerepo

import (
	"context"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/model"
)

func TestActivityNewestFirst(t *testing.T) {
	client := testClient(t)
	s, ctx := NewActivity(client), context.Background()
	trip := model.NewID()
	start := time.Now()
	for i, name := range []string{"first", "second", "third"} {
		if err := s.Add(ctx, trip, model.Activity{
			ID: model.NewID(), Kind: model.ActivityStopAdded, ActorUID: "u1", Subject: name, At: start.Add(time.Duration(i) * time.Minute),
		}); err != nil {
			t.Fatal(err)
		}
	}
	got, err := s.Latest(ctx, trip, 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Subject != "third" || got[1].Subject != "second" || got[0].ActorUID != "u1" {
		t.Fatalf("latest = %+v", got)
	}
}
