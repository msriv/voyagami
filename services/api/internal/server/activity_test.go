package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"slices"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
)

type fakeActivity struct{ all []model.Activity }

func (f *fakeActivity) Add(_ context.Context, _ string, a model.Activity) error {
	f.all = append(f.all, a)
	return nil
}

func (f *fakeActivity) Latest(_ context.Context, _ string, limit int) ([]model.Activity, error) {
	out := slices.Clone(f.all)
	slices.Reverse(out)
	return out[:min(limit, len(out))], nil
}

func TestActivityListIsForTheCrew(t *testing.T) {
	log := &fakeActivity{}
	v := tokenVerifier{"owner": "u-owner", "other": "u-other"}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithTrips(newFakeTrips()), WithPolls(newFakePolls()), WithActivity(log))
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	base := "/v1/trips/" + trip.Id
	if rec := call(h, "POST", base+"/polls", "owner", `{"question":"Where is dinner?","options":[{"label":"A"},{"label":"B"}]}`); rec.Code != http.StatusCreated {
		t.Fatalf("poll: %d %s", rec.Code, rec.Body)
	}
	if rec := call(h, "GET", base+"/activity", "other", ""); rec.Code != http.StatusNotFound {
		t.Errorf("stranger: %d", rec.Code)
	}
	rec := call(h, "GET", base+"/activity", "owner", "")
	var got api.ActivityList
	_ = json.Unmarshal(rec.Body.Bytes(), &got)
	if len(got.Activity) != 1 || string(got.Activity[0].Kind) != "pollCreated" || strOr(got.Activity[0].Subject) != "Where is dinner?" || got.Activity[0].ActorUid != "u-owner" {
		t.Fatalf("activity: %d %s", rec.Code, rec.Body)
	}
}
