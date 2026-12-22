package server

import (
	"context"
	"errors"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const (
	// anchorSpreadKm is how far apart two stops must be to count as two areas.
	anchorSpreadKm = 15
	maxAnchors     = 8
)

// tripAnchors is one point for each area the trip goes to: first where its
// stops are, then its destinations that have no stop yet. A trip's stops are
// never averaged, because the middle of Hanoi and Hoi An is a forest.
func (h *handlers) tripAnchors(ctx context.Context, tripID string) ([]bestorder.Point, error) {
	stops, err := h.stops.List(ctx, tripID)
	if err != nil {
		return nil, err
	}
	var out []bestorder.Point
	add := func(lat, lng float64) {
		if len(out) == maxAnchors || (lat == 0 && lng == 0) { // no position
			return
		}
		for _, a := range out {
			if bestorder.DistanceKm(a, bestorder.Point{Lat: lat, Lng: lng}) < anchorSpreadKm {
				return
			}
		}
		out = append(out, bestorder.Point{Lat: lat, Lng: lng})
	}
	for _, s := range stops {
		if s.Place.HasPosition() {
			add(s.Place.Lat, s.Place.Lng)
			continue
		}
		cp, err := h.catalog.Get(ctx, s.Place.PlaceID)
		if errors.Is(err, repo.ErrNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		add(cp.Lat, cp.Lng)
	}
	trip, err := h.trips.Get(ctx, tripID)
	if err != nil {
		return nil, err
	}
	for _, d := range trip.Destinations {
		in := cities.In(d.Name, d.CountryCode)
		for _, c := range in {
			add(c.Lat, c.Lng)
		}
		if c, ok := cities.Named(d.Name, d.CountryCode); ok {
			add(c.Lat, c.Lng)
		} else if len(in) == 0 {
			add(d.Lat, d.Lng)
		}
	}
	return out, nil
}

// interleave takes the first of each list, then the second of each, and so on.
func interleave[T any](lists [][]T) []T {
	var out []T
	for i := 0; ; i++ {
		more := false
		for _, l := range lists {
			if i < len(l) {
				out, more = append(out, l[i]), true
			}
		}
		if !more {
			return out
		}
	}
}
