package server

import (
	"context"
	"errors"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// SavedPlaceStore is the storage the saved list needs. repo.SavedPlaces implements it.
type SavedPlaceStore = repo.SavedPlaces

// WithSavedPlaces turns on the list of places without a day. It also needs WithTrips.
func WithSavedPlaces(s SavedPlaceStore) Option { return func(h *handlers) { h.saved = s } }

const (
	msgNoSaved     = "Saved places are not available right now."
	msgSavedFull   = "The saved list is full. Put some places on a day first."
	msgNoSuchTrip  = "No such trip."
	msgOthersSaved = "Only an owner or editor can take off what someone else saved."
	opSavedPlaces  = "savedPlaces"
)

func (h *handlers) savedOff(ctx context.Context) *api.UnavailableJSONResponse {
	if h.trips != nil && h.saved != nil {
		return nil
	}
	r := api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoSaved))
	return &r
}

// savedAccess answers who is asking and their role. A nil role means they are not on the trip.
func (h *handlers) savedAccess(ctx context.Context, tripID string) (string, *model.Role, error) {
	id, err := identity(ctx, opSavedPlaces)
	if err != nil {
		return "", nil, err
	}
	role, err := h.myMembership(ctx, tripID, id.UserID)
	if errors.Is(err, repo.ErrNotFound) {
		return id.UserID, nil, nil
	}
	return id.UserID, &role, err
}

// savedFrom shows saved places the way stops show theirs, with the catalogue's name and photo.
func (h *handlers) savedFrom(ctx context.Context, list ...model.SavedPlace) []api.SavedPlace {
	stops := make([]model.Stop, len(list))
	for i, s := range list {
		stops[i].Place = s.Place
	}
	places := h.savedStops(ctx, stops...)
	out := make([]api.SavedPlace, len(list))
	for i, s := range list {
		out[i] = api.SavedPlace{Id: s.ID(), Place: places[i].Place, Note: strPtr(s.Note), SavedBy: s.SavedBy, SavedAt: s.SavedAt}
	}
	return out
}

// ListSavedPlaces returns the trip's places without a day.
func (h *handlers) ListSavedPlaces(ctx context.Context, req api.ListSavedPlacesRequestObject) (api.ListSavedPlacesResponseObject, error) {
	if off := h.savedOff(ctx); off != nil {
		return api.ListSavedPlaces503JSONResponse{UnavailableJSONResponse: *off}, nil
	}
	_, role, err := h.savedAccess(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	if role == nil {
		return api.ListSavedPlaces404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, msgNoSuchTrip))}, nil
	}
	list, err := h.saved.List(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	return api.ListSavedPlaces200JSONResponse{Places: h.savedFrom(ctx, list...)}, nil
}

// SavePlace keeps a place on the trip without a day.
func (h *handlers) SavePlace(ctx context.Context, req api.SavePlaceRequestObject) (api.SavePlaceResponseObject, error) {
	if off := h.savedOff(ctx); off != nil {
		return api.SavePlace503JSONResponse{UnavailableJSONResponse: *off}, nil
	}
	uid, role, err := h.savedAccess(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	if role == nil {
		return api.SavePlace404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, msgNoSuchTrip))}, nil
	}
	place, err := h.ownCopy(ctx, placeFrom(req.Body.Place))
	if errors.Is(err, repo.ErrNotFound) {
		return api.SavePlace400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msgNoSuchPlace)}, nil
	}
	if err != nil {
		return nil, err
	}
	have, err := h.saved.List(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	if len(have) >= model.MaxSavedPlaces {
		return api.SavePlace400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msgSavedFull)}, nil
	}
	s, err := h.saved.Save(ctx, req.TripId, model.SavedPlace{Place: place, Note: trimmed(req.Body.Note), SavedBy: uid})
	if err != nil {
		if msg, ok := badRequest(err); ok {
			return api.SavePlace400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msg)}, nil
		}
		return nil, err
	}
	return api.SavePlace201JSONResponse(h.savedFrom(ctx, s)[0]), nil
}

// DeleteSavedPlace takes a place off the list.
func (h *handlers) DeleteSavedPlace(ctx context.Context, req api.DeleteSavedPlaceRequestObject) (api.DeleteSavedPlaceResponseObject, error) {
	if off := h.savedOff(ctx); off != nil {
		return api.DeleteSavedPlace503JSONResponse{UnavailableJSONResponse: *off}, nil
	}
	uid, role, err := h.savedAccess(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	if role == nil {
		return api.DeleteSavedPlace404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, msgNoSuchTrip))}, nil
	}
	if !model.Can(*role, model.ActionEdit) {
		s, err := h.saved.Get(ctx, req.TripId, req.SavedId)
		if errors.Is(err, repo.ErrNotFound) {
			return api.DeleteSavedPlace204Response{}, nil
		}
		if err != nil {
			return nil, err
		}
		if s.SavedBy != uid {
			return api.DeleteSavedPlace403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(errBody(ctx, codeForbidden, msgOthersSaved))}, nil
		}
	}
	if err := h.saved.Delete(ctx, req.TripId, req.SavedId); err != nil {
		return nil, err
	}
	return api.DeleteSavedPlace204Response{}, nil
}
