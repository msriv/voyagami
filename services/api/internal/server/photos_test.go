package server

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"strings"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

type fakePhotos map[string]string

func (f fakePhotos) Open(_ context.Context, o string) (io.ReadCloser, int64, error) {
	b, ok := f[o]
	if !ok {
		return nil, 0, repo.ErrNotFound
	}
	return io.NopCloser(strings.NewReader(b)), int64(len(b)), nil
}

func TestGetPhoto(t *testing.T) {
	const name = "0123456789abcdef01234567.jpg"
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{}, WithPhotos(fakePhotos{"place-photos/" + name: "jpeg", "bookings/secret.pdf": "x"}))
	rec := call(h, "GET", "/v1/photos/"+name, "", "") // no token: the photos are open
	if rec.Code != 200 || rec.Body.String() != "jpeg" || rec.Header().Get("Content-Type") != "image/jpeg" || !strings.Contains(rec.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("%d %v %q", rec.Code, rec.Header(), rec.Body)
	}
	for _, bad := range []string{"ffffffffffffffffffffffff.jpg", "secret.pdf", "..%2Fbookings%2Fsecret.pdf"} {
		if c := call(h, "GET", "/v1/photos/"+bad, "", "").Code; c != 404 {
			t.Errorf("%s: %d, want 404", bad, c)
		}
	}
}

func TestListDestinations(t *testing.T) {
	f := &fakeCatalog{dests: []model.CatalogDestination{{ID: "hanoi", Name: "Hanoi", CountryCode: "VN", Photo: model.PlacePhoto{URL: "https://x/a.jpg", Attribution: "A, CC0"}}}}
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithCatalog(f))
	rec := call(h, "GET", "/v1/destinations", "owner", "")
	var out api.DestinationCardList
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || len(out.Destinations) != 1 || out.Destinations[0].Name != "Hanoi" || out.Destinations[0].Photo.Attribution != "A, CC0" {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if c := call(h, "GET", "/v1/destinations", "", "").Code; c != 401 {
		t.Errorf("signed out: %d", c)
	}
}

func TestCatalogueStopsCarryTheirName(t *testing.T) {
	f := &fakeCatalog{places: []model.NearbyPlace{{CatalogPlace: model.CatalogPlace{ID: "p1", Name: map[string]string{"en": "Hoan Kiem Lake"}, Lat: 21, Lng: 105, Group: model.GroupSee}}}}
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithTrips(newFakeTrips()), WithStops(&fakeStops{stops: map[string]model.Stop{}}), WithCatalog(f))
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	if rec := call(h, "POST", "/v1/trips/"+trip.Id+"/stops", "owner", `{"date":"2027-02-02","place":{"placeId":"p1"}}`); rec.Code != 201 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var list api.StopList
	_ = json.Unmarshal(call(h, "GET", "/v1/trips/"+trip.Id+"/stops", "owner", "").Body.Bytes(), &list)
	if len(list.Stops) != 1 {
		t.Fatalf("%+v", list)
	}
	p := list.Stops[0].Place
	if p.PlaceId == nil || p.Name == nil || *p.Name != "Hoan Kiem Lake" || p.Lat == nil || *p.Lat != 21 || p.Category == nil || *p.Category != "sights" {
		t.Errorf("%+v", p)
	}
}
