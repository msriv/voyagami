package server

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"log/slog"
	"net/http"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/cityload"
	"github.com/msriv/voyagami/services/api/internal/model"
)

// CityLoader fetches the places of cities we do not know. cityload.Loader implements it.
type CityLoader interface {
	Start(ctx context.Context, uid string, ds []model.Destination) bool
	Loading(ctx context.Context, at []bestorder.Point) (bool, error)
	Load(ctx context.Context, list []cities.City) error
}

// WithCityLoads loads a city's places when a trip goes there, and turns on the
// job route that does the work, guarded like the other jobs.
func WithCityLoads(l CityLoader, secret string) Option {
	return func(h *handlers) { h.cityLoader, h.jobsSecret = l, secret }
}

func (h *handlers) mountCityLoads(mux *http.ServeMux) {
	mux.HandleFunc("POST "+cityload.Path, func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+h.jobsSecret)) != 1 {
			writeError(w, r, http.StatusUnauthorized, codeUnauthenticated, "Sign-in is required.")
			return
		}
		var list []cities.City
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&list); err != nil {
			writeError(w, r, http.StatusBadRequest, codeBadRequest, "The request could not be read.")
			return
		}
		if err := h.cityLoader.Load(r.Context(), list); err != nil {
			slog.Default().Error("city load failed", "requestId", requestIDFrom(r.Context()), "error", err)
			writeError(w, r, http.StatusInternalServerError, codeInternal, "Something went wrong.")
			return
		}
		w.WriteHeader(http.StatusOK)
	})
}

// loadCities starts fetching what we lack for these destinations.
func (h *handlers) loadCities(ctx context.Context, uid string, ds []model.Destination) bool {
	return h.cityLoader != nil && h.cityLoader.Start(ctx, uid, ds)
}

// placesLoading is for an empty list of places around a trip: it says whether
// they are on their way, and sets them going when they are not. That also
// picks up trips made before cities were loaded, and loads that failed.
func (h *handlers) placesLoading(ctx context.Context, tripID, uid string) (*bool, error) {
	if h.cityLoader == nil {
		return nil, nil
	}
	anchors, err := h.tripAnchors(ctx, tripID)
	if err != nil {
		return nil, err
	}
	loading, err := h.cityLoader.Loading(ctx, anchors)
	if err != nil {
		return nil, err
	}
	if !loading {
		trip, err := h.trips.Get(ctx, tripID)
		if err != nil {
			return nil, err
		}
		loading = h.loadCities(ctx, uid, trip.Destinations)
	}
	return &loading, nil
}
