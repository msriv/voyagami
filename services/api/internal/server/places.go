package server

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/countries"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/places"
	"github.com/msriv/voyagami/services/api/internal/together"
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

// DestinationSuggester lists places people visit on the same trip as a
// destination. together.Guide implements it.
type DestinationSuggester interface {
	With(name, country string, lat, lng float64) []together.Place
	Photo(name string) (together.Photo, bool)
}

// WithDestinationSuggestions turns on the suggestions, whose photos show at
// photoBase, the public address of the API. Without it the route answers 503.
func WithDestinationSuggestions(s DestinationSuggester, photoBase string, copier PhotoCopier) Option {
	return func(h *handlers) { h.together, h.photoBase, h.copier = s, strings.TrimSuffix(photoBase, "/"), copier }
}

// SuggestDestinations lists places that go well with a destination.
func (h *handlers) SuggestDestinations(ctx context.Context, req api.SuggestDestinationsRequestObject) (api.SuggestDestinationsResponseObject, error) {
	if _, err := identity(ctx, "SuggestDestinations"); err != nil {
		return nil, err
	}
	if h.together == nil {
		return api.SuggestDestinations503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "Suggestions are not available right now."))}, nil
	}
	p := req.Params
	var lat, lng float64
	if p.Lat != nil && p.Lng != nil {
		lat, lng = *p.Lat, *p.Lng
	}
	// Written so that NaN fails too.
	if n := utf8.RuneCountInString(p.Name); n < 1 || n > 100 || len(p.CountryCode) != 2 || !(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) { //nolint:staticcheck // De Morgan would let NaN through
		return api.SuggestDestinations400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "name must be 1 to 100 characters, countryCode two letters, lat from -90 to 90 and lng from -180 to 180.")}, nil
	}
	out := api.SuggestDestinations200JSONResponse{Suggestions: []api.DestinationSuggestion{}}
	for _, f := range h.together.With(p.Name, p.CountryCode, lat, lng) {
		zone, err := places.ZoneAt(f.Country, f.Lat, f.Lng)
		if err != nil {
			return nil, err
		}
		if zone == "" {
			continue // better no suggestion than plans at the wrong time
		}
		s := api.DestinationSuggestion{Destination: api.Destination{Name: f.Name, CountryCode: f.Country, TimeZone: zone, Lat: &f.Lat, Lng: &f.Lng}}
		if c := places.CurrencyOf(f.Country); c != "" {
			s.Destination.LocalCurrency = &c
		}
		if ph := f.Photo; ph != nil {
			photo := photoTo(model.PlacePhoto{URL: h.photoBase + "/v1/photos/" + ph.Name(), Attribution: ph.Author + ", " + ph.Licence + ", Wikimedia Commons", Source: ph.Page(), Licence: ph.Licence})
			s.Photo = &photo
		}
		out.Suggestions = append(out.Suggestions, s)
	}
	return out, nil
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
