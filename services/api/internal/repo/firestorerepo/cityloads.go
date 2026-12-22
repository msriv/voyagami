package firestorerepo

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"time"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/cityload"
)

const (
	cityLoadsCollection = "cityLoads"
	cityLoadsToday      = "today" // the day's counts, beside the cities; no city has this ID

	loadRunning = "loading"
	loadReady   = "ready"
	loadFailed  = "failed"
)

type cityLoadDoc struct {
	Name        string    `firestore:"name"`
	CountryCode string    `firestore:"countryCode"`
	Lat         float64   `firestore:"lat"`
	Lng         float64   `firestore:"lng"`
	Status      string    `firestore:"status"`
	StartedAt   time.Time `firestore:"startedAt"`
	EndedAt     time.Time `firestore:"endedAt,omitempty"`
	TimeZone    string    `firestore:"timeZone,omitempty"`
	Radius      float64   `firestore:"radius,omitempty"`
	// RefreshAt is when the places are due to be imported again.
	RefreshAt time.Time `firestore:"refreshAt,omitempty"`
}

type cityLoadDayDoc struct {
	Day    string         `firestore:"day"`
	Total  int            `firestore:"total"`
	People map[string]int `firestore:"people"`
}

// CityLoads implements cityload.Store.
type CityLoads struct{ client *firestore.Client }

var _ cityload.Store = (*CityLoads)(nil)

// NewCityLoads returns the Firestore-backed record of loaded cities.
func NewCityLoads(client *firestore.Client) *CityLoads { return &CityLoads{client: client} }

// Claim implements cityload.Store. The day's counts hold a hash that changes
// every day in place of the person, and the next day overwrites them.
func (s *CityLoads) Claim(ctx context.Context, c cities.City, uid string, now time.Time) (bool, error) {
	col := s.client.Collection(cityLoadsCollection)
	ref, dayRef := col.Doc(c.ID), col.Doc(cityLoadsToday)
	today := now.UTC().Format(time.DateOnly)
	sum := sha256.Sum256([]byte(today + "|" + uid))
	person := hex.EncodeToString(sum[:8])
	claimed := false
	err := s.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		claimed = false
		var d cityLoadDoc
		var day cityLoadDayDoc
		for r, into := range map[*firestore.DocumentRef]any{ref: &d, dayRef: &day} {
			snap, err := tx.Get(r)
			if isNotFound(err) {
				continue
			}
			if err != nil {
				return err
			}
			if err := snap.DataTo(into); err != nil {
				return err
			}
		}
		if d.Status == loadReady ||
			(d.Status == loadRunning && now.Sub(d.StartedAt) < cityload.Stale) ||
			(d.Status == loadFailed && now.Sub(d.EndedAt) < cityload.RetryAfter) {
			return nil
		}
		if day.Day != today {
			day = cityLoadDayDoc{Day: today}
		}
		if day.People == nil {
			day.People = map[string]int{}
		}
		if day.Total >= cityload.PerDay || day.People[person] >= cityload.PerPerson {
			return nil
		}
		day.Total++
		day.People[person]++
		if err := tx.Set(dayRef, day); err != nil {
			return err
		}
		claimed = true
		return tx.Set(ref, cityLoadDoc{Name: c.Name, CountryCode: c.CountryCode, Lat: c.Lat, Lng: c.Lng, Status: loadRunning, StartedAt: now, TimeZone: c.TimeZone, Radius: c.Radius})
	})
	return claimed && err == nil, mapErr("claim city load", err)
}

// Finish implements cityload.Store.
func (s *CityLoads) Finish(ctx context.Context, cityID string, ok bool, now time.Time) error {
	status := loadFailed
	if ok {
		status = loadReady
	}
	_, err := s.client.Collection(cityLoadsCollection).Doc(cityID).Update(ctx, []firestore.Update{
		{Path: "status", Value: status}, {Path: "endedAt", Value: now},
	})
	return mapErr("finish city load", err)
}

// RefreshAt says when a city's places are due to be imported again.
func (s *CityLoads) RefreshAt(ctx context.Context, cityID string, at time.Time) error {
	_, err := s.client.Collection(cityLoadsCollection).Doc(cityID).Set(ctx, map[string]any{"refreshAt": at}, firestore.MergeAll)
	return mapErr("plan city refresh", err)
}

// defaultRadius is for the first loads, which did not keep theirs.
const defaultRadius = 8000

// Due lists up to n cities whose places are due to be imported again, the
// longest overdue first: ours, and those that loaded when a trip went there.
func (s *CityLoads) Due(ctx context.Context, now time.Time, n int) ([]cities.City, error) {
	snaps, err := s.client.Collection(cityLoadsCollection).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list city loads", err)
	}
	docs := map[string]cityLoadDoc{}
	at := map[string]time.Time{}
	var list []cities.City
	for _, snap := range snaps {
		if snap.Ref.ID == cityLoadsToday {
			continue
		}
		var d cityLoadDoc
		if err := snap.DataTo(&d); err != nil {
			return nil, mapErr("decode city load", err)
		}
		docs[snap.Ref.ID] = d
	}
	for _, c := range cities.WithPlaces() {
		at[c.ID] = docs[c.ID].RefreshAt
		delete(docs, c.ID)
		list = append(list, c)
	}
	for id, d := range docs {
		if d.Status != loadReady {
			continue
		}
		c, ok := cities.ByID(id)
		if !ok {
			c = cities.City{ID: id, Name: d.Name, CountryCode: d.CountryCode, TimeZone: d.TimeZone, Lat: d.Lat, Lng: d.Lng}
		}
		c.Radius, c.Lang = cmp.Or(d.Radius, defaultRadius), cities.LocalLang(c.CountryCode)
		if at[id] = d.RefreshAt; d.RefreshAt.IsZero() {
			at[id] = d.EndedAt.Add(cityload.RefreshEvery)
		}
		list = append(list, c)
	}
	list = slices.DeleteFunc(list, func(c cities.City) bool { return at[c.ID].After(now) })
	slices.SortFunc(list, func(a, b cities.City) int { return cmp.Or(at[a.ID].Compare(at[b.ID]), cmp.Compare(a.ID, b.ID)) })
	return list[:min(n, len(list))], nil
}

// Running implements cityload.Store.
func (s *CityLoads) Running(ctx context.Context, since time.Time) ([]bestorder.Point, error) {
	snaps, err := s.client.Collection(cityLoadsCollection).Where("status", "==", loadRunning).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list city loads", err)
	}
	var out []bestorder.Point
	for _, snap := range snaps {
		var d cityLoadDoc
		if err := snap.DataTo(&d); err != nil {
			return nil, mapErr("decode city load", err)
		}
		if d.StartedAt.After(since) {
			out = append(out, bestorder.Point{Lat: d.Lat, Lng: d.Lng})
		}
	}
	return out, nil
}
