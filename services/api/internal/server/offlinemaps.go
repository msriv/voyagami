package server

import (
	"context"
	"errors"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/media"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// ListOfflineMaps answers links to the maps of a trip's cities, to any member
// whose plan has offline maps.
//
// shortcut: only the built-in cities have a map. Draw one for each city the
// places import loads by itself once people ask for them.
func (h *handlers) ListOfflineMaps(ctx context.Context, req api.ListOfflineMapsRequestObject) (api.ListOfflineMapsResponseObject, error) {
	id, err := identity(ctx, "ListOfflineMaps")
	if err != nil {
		return nil, err
	}
	if h.trips == nil || h.media == nil {
		return api.ListOfflineMaps503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "Offline maps are not available right now."))}, nil
	}
	if _, err := h.myMembership(ctx, req.TripId, id.UserID); errors.Is(err, repo.ErrNotFound) {
		return api.ListOfflineMaps404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "No such trip."))}, nil
	} else if err != nil {
		return nil, err
	}
	if over, err := h.overLimit(ctx, id.UserID, req.TripId, entitlements.OfflineMaps, msgOfflineMaps); err != nil {
		return nil, err
	} else if over != nil {
		return api.ListOfflineMaps403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}
	trip, err := h.trips.Get(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	out := api.OfflineMapList{Maps: []api.OfflineMap{}}
	seen := map[string]bool{}
	expires := time.Now().Add(fileLinkTTL).UTC().Truncate(time.Second)
	for _, d := range trip.Destinations {
		for _, c := range cities.In(d.Name, d.CountryCode) {
			if seen[c.ID] {
				continue
			}
			seen[c.ID] = true
			object := media.MapPackObject(c.ID)
			size, _, err := h.media.Stat(ctx, object)
			if errors.Is(err, repo.ErrNotFound) {
				continue
			}
			if err != nil {
				return nil, err
			}
			url, err := h.media.DownloadURL(object, c.ID+".pack", expires)
			if err != nil {
				return nil, err
			}
			out.Maps = append(out.Maps, api.OfflineMap{CityId: c.ID, Name: c.Name, Size: size, Url: url, ExpiresAt: expires})
		}
	}
	return api.ListOfflineMaps200JSONResponse(out), nil
}
