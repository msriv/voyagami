package server

import (
	"context"
	"maps"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// WithUsage turns on the per-trip usage counters that plan limits read.
func WithUsage(u repo.TripUsage) Option { return func(h *handlers) { h.usage = u } }

const codeLimitReached = "limit_reached"

// Plain-English reasons, for logs. The app shows its own copy.
const (
	msgTripLimit      = "The Free plan holds two upcoming trips. Plus lifts that."
	msgBestOrderLimit = "The Free plan includes one best-order run per trip. Plus lifts that."
	msgPhotoLimit     = "The Free plan holds 30 journal photos per trip. Plus lifts that."
	msgFilesLimit     = "The Free plan holds three files per trip. Plus lifts that."
	msgOfflineMaps    = "Offline maps are part of Plus."
	msgImportLimit    = "The Free plan includes five imported bookings per trip. Plus lifts that."
)

// limitBody is the 403 body for a plan limit. The app switches on the code and
// the feature to show the right paywall.
func limitBody(ctx context.Context, f entitlements.Feature, message string) api.Error {
	e := errBody(ctx, codeLimitReached, message)
	feature := api.PlanFeature(f)
	e.Feature = &feature
	return e
}

// overLimit asks the entitlements service whether the person may use one more
// of a feature, on a trip or (tripID empty) for themselves. It returns the 403
// body when the answer is no, and nil when it is yes or limits are off.
func (h *handlers) overLimit(ctx context.Context, uid, tripID string, f entitlements.Feature, message string) (*api.Error, error) {
	return h.overLimitBy(ctx, uid, tripID, f, 1, message)
}

// overLimitBy is overLimit for n more at once, for a feature counted on the trip.
func (h *handlers) overLimitBy(ctx context.Context, uid, tripID string, f entitlements.Feature, n int, message string) (*api.Error, error) {
	if h.plans == nil || h.planSource == nil {
		return nil, nil
	}
	user, err := h.planSource.User(ctx, uid)
	if err != nil {
		return nil, err
	}
	var trip *entitlements.Trip
	if tripID != "" {
		t, err := h.planSource.Trip(ctx, tripID)
		if err != nil {
			return nil, err
		}
		trip = &t
	}
	check := trip
	if n > 1 && trip != nil {
		// The last of them has to fit too.
		used := maps.Clone(trip.Used)
		used[f] += n - 1
		t := *trip
		t.Used = used
		check = &t
	}
	if h.plans.Check(user, check, f).Allowed {
		return nil, nil
	}
	h.limitReached(ctx, uid, f, h.entitlementsFor(user, trip).Plan)
	e := limitBody(ctx, f, message)
	return &e, nil
}

// countUsage moves a trip counter; a negative n takes off. A failure is logged by the caller's
// error path; the action already happened, so it is not undone.
func (h *handlers) countUsage(ctx context.Context, tripID string, c model.UsageCounter, n int) error {
	if h.usage == nil || n == 0 {
		return nil
	}
	return h.usage.Add(ctx, tripID, c, n)
}
