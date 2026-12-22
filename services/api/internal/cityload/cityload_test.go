package cityload

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/model"
)

type fake struct {
	known     int      // places of another city around every destination
	claimed   []string // cities claimed
	finished  map[string]bool
	did       []string // import steps in order
	failsFast string   // the city whose basics fail
}

func (f *fake) FindCity(_ context.Context, name, country string, lat, lng float64) (cities.City, bool, error) {
	return cities.City{ID: strings.ToLower(name), Name: name, CountryCode: country, Lat: lat, Lng: lng}, name != "Japan", nil
}

func (f *fake) Nearby(context.Context, model.NearbyQuery) ([]model.NearbyPlace, bool, error) {
	return make([]model.NearbyPlace, f.known), false, nil
}

func (f *fake) Claim(_ context.Context, c cities.City, _ string, _ time.Time) (bool, error) {
	f.claimed = append(f.claimed, c.ID)
	return true, nil
}

func (f *fake) Finish(_ context.Context, id string, ok bool, _ time.Time) error {
	f.finished[id] = ok
	return nil
}

func (f *fake) Running(context.Context, time.Time) ([]bestorder.Point, error) {
	return []bestorder.Point{{Lat: 34.69, Lng: 135.50}}, nil
}

func (f *fake) Basics(_ context.Context, c cities.City) error {
	f.did = append(f.did, "basics "+c.ID)
	if c.ID == f.failsFast {
		return errors.New("down")
	}
	return nil
}

func (f *fake) Run(_ context.Context, list []cities.City) error {
	f.did = append(f.did, "run "+list[0].ID)
	return nil
}

func loader(f *fake, url string) *Loader {
	f.finished = map[string]bool{}
	return &Loader{Store: f, Finder: f, Catalog: f, Importer: f, Log: slog.New(slog.DiscardHandler), HTTP: http.DefaultClient, URL: url, Secret: "s3cret"}
}

func TestStartHandsOverNewCitiesOnly(t *testing.T) {
	got := make(chan []cities.City, 1)
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		var list []cities.City
		_ = json.NewDecoder(r.Body).Decode(&list)
		if r.URL.Path == Path && r.Header.Get("Authorization") == "Bearer s3cret" {
			got <- list
		}
		<-release // a load takes minutes, and Start must not wait for it
	}))
	defer srv.Close()
	defer close(release)

	f := &fake{}
	trip := []model.Destination{{Name: "Hanoi", CountryCode: "VN"}, {Name: "Japan", CountryCode: "JP"}, {Name: "Osaka", CountryCode: "JP", Lat: 34.69, Lng: 135.50}}
	if !loader(f, srv.URL).Start(context.Background(), "u", trip) {
		t.Fatal("not started")
	}
	list := <-got
	if len(list) != 1 || list[0].ID != "osaka" || list[0].Lat != 34.69 || len(f.claimed) != 1 {
		t.Errorf("handed over %+v, claimed %v; want only Osaka", list, f.claimed)
	}

	f = &fake{known: knownPlaces}
	if loader(f, srv.URL).Start(context.Background(), "u", trip) || len(f.claimed) != 0 {
		t.Errorf("claimed %v where we hold places", f.claimed)
	}
}

func TestStartGivesTheClaimBack(t *testing.T) {
	f := &fake{}
	if loader(f, "http://127.0.0.1:1").Start(context.Background(), "u", []model.Destination{{Name: "Osaka", CountryCode: "JP"}}) {
		t.Error("started with nobody to hand over to")
	}
	if ok, closed := f.finished["osaka"]; !closed || ok {
		t.Errorf("finished %v, want osaka failed", f.finished)
	}
}

func TestLoadShowsEveryCityFirst(t *testing.T) {
	f := &fake{failsFast: "kobe"}
	err := loader(f, "").Load(context.Background(), []cities.City{{ID: "osaka"}, {ID: "kobe"}, {ID: "nara"}})
	if err == nil {
		t.Error("the failed city went unreported")
	}
	if got := strings.Join(f.did, ", "); got != "basics osaka, basics kobe, basics nara, run osaka, run nara" {
		t.Errorf("did %s", got)
	}
	if !f.finished["osaka"] || f.finished["kobe"] || !f.finished["nara"] || len(f.finished) != 3 {
		t.Errorf("finished %v", f.finished)
	}
}

func TestLoading(t *testing.T) {
	l := loader(&fake{}, "")
	for _, c := range []struct {
		at   bestorder.Point
		want bool
	}{{bestorder.Point{Lat: 34.70, Lng: 135.45}, true}, {bestorder.Point{Lat: 21.03, Lng: 105.85}, false}} {
		if got, err := l.Loading(context.Background(), []bestorder.Point{c.at}); err != nil || got != c.want {
			t.Errorf("%v: %v, %v", c.at, got, err)
		}
	}
}
