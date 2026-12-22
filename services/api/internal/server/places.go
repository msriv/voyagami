package server

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/countries"
	"github.com/msriv/voyagami/services/api/internal/places"
)

// WithPlaces turns on place search. Without it the route answers 503.
func WithPlaces(s places.Searcher) Option { return func(h *handlers) { h.places = s } }

// SearchPlaces proxies a place search so the provider key stays server-side.
func (h *handlers) SearchPlaces(ctx context.Context, req api.SearchPlacesRequestObject) (api.SearchPlacesResponseObject, error) {
	if _, err := identity(ctx, "SearchPlaces"); err != nil {
		return nil, err
	}
	if h.places == nil {
		return api.SearchPlaces503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "Place search is not available right now."))}, nil
	}
	q := strings.TrimSpace(req.Params.Q)
	if n := utf8.RuneCountInString(q); n < 2 || n > 100 {
		return api.SearchPlaces400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "q must be 2 to 100 characters.")}, nil
	}
	var near *places.Near
	if req.Params.Lat != nil && req.Params.Lng != nil {
		near = &places.Near{Lat: *req.Params.Lat, Lng: *req.Params.Lng}
	}
	found, err := h.places.Search(ctx, q, near)
	if err != nil {
		return api.SearchPlaces503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "Place search is not available right now."))}, nil
	}
	out := api.PlaceSearchResults{Results: []api.PlaceSearchResult{}}
	for _, r := range found {
		if len(out.Results) == 10 {
			break
		}
		item := api.PlaceSearchResult{Name: r.Name, Lat: r.Lat, Lng: r.Lng}
		if r.PlaceID != "" {
			id := r.PlaceID
			item.PlaceId = &id
		}
		if r.Photo != nil {
			ph := photoTo(*r.Photo)
			item.Photo = &ph
		}
		if r.Address != "" {
			a := r.Address
			item.Address = &a
		}
		if r.Category != "" {
			c := api.PlaceSearchResultCategory(r.Category)
			item.Category = &c
		}
		item.CountryCode = countryOf(r.CountryCode, r.Lat, r.Lng)
		out.Results = append(out.Results, item)
	}
	return api.SearchPlaces200JSONResponse(out), nil
}

// WithDestinationSearch turns on the search for where a trip goes. Without it the route answers 503.
func WithDestinationSearch(d places.DestinationSearcher) Option {
	return func(h *handlers) { h.destinations = d }
}

// SearchDestinations finds cities, regions, islands and countries by name.
func (h *handlers) SearchDestinations(ctx context.Context, req api.SearchDestinationsRequestObject) (api.SearchDestinationsResponseObject, error) {
	if _, err := identity(ctx, "SearchDestinations"); err != nil {
		return nil, err
	}
	down := api.SearchDestinations503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "Destination search is not available right now."))}
	if h.destinations == nil {
		return down, nil
	}
	q := strings.TrimSpace(req.Params.Q)
	if n := utf8.RuneCountInString(q); n < 2 || n > 100 {
		return api.SearchDestinations400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "q must be 2 to 100 characters.")}, nil
	}
	found, err := h.destinations.SearchDestinations(ctx, q)
	if err != nil {
		return down, nil
	}
	out := api.DestinationMatchList{Destinations: []api.DestinationMatch{}}
	for _, d := range found[:min(len(found), places.MaxResults)] {
		m := api.DestinationMatch{Destination: api.Destination{Name: d.Name, CountryCode: d.CountryCode, TimeZone: d.TimeZone}, SeveralTimeZones: d.SeveralZones}
		if d.LocalCurrency != "" {
			m.Destination.LocalCurrency = &d.LocalCurrency
		}
		if d.Lat != 0 || d.Lng != 0 {
			m.Destination.Lat, m.Destination.Lng = &d.Lat, &d.Lng
		}
		if d.Area != "" {
			m.Area = &d.Area
		}
		out.Destinations = append(out.Destinations, m)
	}
	return api.SearchDestinations200JSONResponse(out), nil
}

// ResolvePlaceLink reads a pin out of a pasted maps link.
func (h *handlers) ResolvePlaceLink(ctx context.Context, req api.ResolvePlaceLinkRequestObject) (api.ResolvePlaceLinkResponseObject, error) {
	if _, err := identity(ctx, "ResolvePlaceLink"); err != nil {
		return nil, err
	}
	if req.Body == nil || len(req.Body.Url) > 2000 {
		return api.ResolvePlaceLink400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "url is required and at most 2000 characters.")}, nil
	}
	r, err := places.Resolve(ctx, req.Body.Url)
	if err != nil {
		return api.ResolvePlaceLink404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "Couldn't find a place in that link. Try a Google Maps or OpenStreetMap link."))}, nil
	}
	return api.ResolvePlaceLink200JSONResponse(api.PlaceSearchResult{Name: r.Name, Lat: r.Lat, Lng: r.Lng, CountryCode: countryOf("", r.Lat, r.Lng)}), nil
}

// countryOf is the country the source gave, or else the one the pin is in. Nil when neither tells.
func countryOf(code string, lat, lng float64) *string {
	if code == "" {
		code = countries.At(lat, lng)
	}
	return strPtr(code)
}
