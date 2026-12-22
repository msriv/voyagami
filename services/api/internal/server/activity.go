package server

import (
	"context"
	"log/slog"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// WithActivity turns on "What changed": it records what the crew does and
// serves the list. It also needs WithTrips.
func WithActivity(s repo.Activity) Option { return func(h *handlers) { h.activity = s } }

const maxActivity = 50

// record notes what someone did. The change itself is already saved, so a
// failure here is logged and never reaches the person.
func (h *handlers) record(ctx context.Context, tripID string, a model.Activity) {
	if h.activity == nil {
		return
	}
	a.ID, a.At = model.NewID(), time.Now()
	if err := h.activity.Add(ctx, tripID, a); err != nil {
		slog.WarnContext(ctx, "activity not recorded", "kind", a.Kind, "error", err)
	}
}

// ListActivity returns the newest changes on a trip to any active member.
func (h *handlers) ListActivity(ctx context.Context, req api.ListActivityRequestObject) (api.ListActivityResponseObject, error) {
	if h.trips == nil || h.activity == nil {
		return api.ListActivity503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "What changed is not available right now."))}, nil
	}
	_, _, deny, err := h.crewRole(ctx, "ListActivity", req.TripId)
	if err != nil {
		return nil, err
	}
	if d, ok := deny.(api.NotFoundJSONResponse); ok {
		return api.ListActivity404JSONResponse{NotFoundJSONResponse: d}, nil
	}
	all, err := h.activity.Latest(ctx, req.TripId, maxActivity)
	if err != nil {
		return nil, err
	}
	out := api.ActivityList{Activity: make([]api.Activity, len(all))}
	for i, a := range all {
		out.Activity[i] = api.Activity{
			Id: a.ID, Kind: api.ActivityKind(a.Kind), ActorUid: a.ActorUID, At: a.At,
			Subject: strPtr(a.Subject), TargetId: strPtr(a.TargetID), Date: strPtr(a.Date),
		}
	}
	return api.ListActivity200JSONResponse(out), nil
}
