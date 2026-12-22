package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/cityload"
	"github.com/msriv/voyagami/services/api/internal/model"
)

type fakeLoader struct {
	started []string
	loading bool
	at      []bestorder.Point
	loaded  []cities.City
}

func (f *fakeLoader) Start(_ context.Context, _ string, ds []model.Destination) bool {
	for _, d := range ds {
		f.started = append(f.started, d.Name)
	}
	return !f.loading
}

func (f *fakeLoader) Loading(_ context.Context, at []bestorder.Point) (bool, error) {
	f.at = at
	return f.loading, nil
}

func (f *fakeLoader) Load(_ context.Context, list []cities.City) error {
	f.loaded = list
	return nil
}

func TestTripsLoadTheirCities(t *testing.T) {
	l := &fakeLoader{}
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithTrips(newFakeTrips()), WithStops(&fakeStops{stops: map[string]model.Stop{}}),
		WithCatalog(&fakeCatalog{}), WithAsk(&fakeDrafter{}, &fakeAskCount{}), WithExperiences(nil, nil), WithCityLoads(l, "s3cret"))
	body := strings.Replace(newTripBody, `"name":"Hanoi","countryCode":"VN"`, `"name":"Osaka","countryCode":"JP","lat":34.69,"lng":135.5`, 1)
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", body).Body.Bytes(), &trip)
	if len(l.started) != 1 || l.started[0] != "Osaka" || trip.Destinations[0].Lat == nil || *trip.Destinations[0].Lat != 34.69 {
		t.Fatalf("started %v, trip %+v", l.started, trip)
	}
	path := "/v1/trips/" + trip.Id
	call(h, "PATCH", path, "owner", `{"title":"Food trip"}`)
	if len(l.started) != 1 {
		t.Error("a new title is no reason to look for cities")
	}
	for _, r := range [][3]string{{"POST", "/ask/drafts", `{"prompt":"food"}`}, {"GET", "/recommendations?category=eat", ""}, {"GET", "/experiences", ""}} {
		for _, loading := range []bool{true, false} {
			l.loading, l.started = loading, nil
			rec := call(h, r[0], path+r[1], "owner", r[2])
			if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"loading":true`) || len(l.at) != 1 || l.at[0].Lat != 34.69 {
				t.Errorf("%s: %d %s, looked at %v", r[1], rec.Code, rec.Body, l.at)
			}
			if (len(l.started) == 0) != loading {
				t.Errorf("%s: started %v while loading is %v", r[1], l.started, loading)
			}
		}
	}

	post := func(auth string) int {
		req := httptest.NewRequest(http.MethodPost, cityload.Path, strings.NewReader(`[{"ID":"osm-r1","Name":"Osaka","Radius":8000}]`))
		req.Header.Set("Authorization", auth)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	if post("Bearer wrong") != 401 || l.loaded != nil {
		t.Error("the job route must ask for the secret")
	}
	if post("Bearer s3cret") != 200 || len(l.loaded) != 1 || l.loaded[0].Radius != 8000 {
		t.Errorf("loaded %+v", l.loaded)
	}
}
