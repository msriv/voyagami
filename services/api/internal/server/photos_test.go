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
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{}, WithPhotos(fakePhotos{"place-photos/" + name: "jpeg", "place-photos-small/" + name: "tiny", "place-photos/aaaaaaaaaaaaaaaaaaaaaaaa.jpg": "only big", "bookings/secret.pdf": "x"}))
	rec := call(h, "GET", "/v1/photos/"+name, "", "") // no token: the photos are open
	if rec.Code != 200 || rec.Body.String() != "jpeg" || rec.Header().Get("Content-Type") != "image/jpeg" || !strings.Contains(rec.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("%d %v %q", rec.Code, rec.Header(), rec.Body)
	}
	if got := call(h, "GET", "/v1/photos/"+name+"?size=small", "", "").Body.String(); got != "tiny" {
		t.Errorf("small: %q", got)
	}
	if got := call(h, "GET", "/v1/photos/aaaaaaaaaaaaaaaaaaaaaaaa.jpg?size=small", "", "").Body.String(); got != "only big" {
		t.Errorf("no small copy: %q", got)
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
	f := &fakeCatalog{places: []model.NearbyPlace{{CatalogPlace: model.CatalogPlace{ID: "p1", Name: map[string]string{"en": "Hoan Kiem Lake"}, Lat: 21, Lng: 105, Group: model.GroupSee, Photos: []model.PlacePhoto{{URL: "https://x/v1/photos/a.jpg", Attribution: "A, CC0"}}}}}}
	stops := &fakeStops{stops: map[string]model.Stop{}}
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithTrips(newFakeTrips()), WithStops(stops), WithCatalog(f))
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	if rec := call(h, "POST", "/v1/trips/"+trip.Id+"/stops", "owner", `{"date":"2027-02-02","place":{"placeId":"p1"}}`); rec.Code != 201 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if rec := call(h, "POST", "/v1/trips/"+trip.Id+"/stops", "owner", `{"date":"2027-02-02","place":{"placeId":"gone"}}`); rec.Code != 400 {
		t.Errorf("unknown place: %d", rec.Code)
	}
	for _, st := range stops.stops {
		if st.Place.Name != "Hoan Kiem Lake" || !st.Place.HasPosition() {
			t.Errorf("the stop keeps no copy: %+v", st.Place)
		}
	}
	var list api.StopList
	_ = json.Unmarshal(call(h, "GET", "/v1/trips/"+trip.Id+"/stops", "owner", "").Body.Bytes(), &list)
	if len(list.Stops) != 1 {
		t.Fatalf("%+v", list)
	}
	p := list.Stops[0].Place
	if p.PlaceId == nil || p.Name == nil || *p.Name != "Hoan Kiem Lake" || p.Lat == nil || *p.Lat != 21 || p.Category == nil || *p.Category != "sights" ||
		p.Photo == nil || p.Photo.SmallUrl != "https://x/v1/photos/a.jpg?size=small" || p.Photo.Attribution != "A, CC0" {
		t.Errorf("%+v", p)
	}
}

// Every answer with a stop in it carries the place, or the app would show an empty card after a change.
func TestChangedCatalogueStopsKeepTheirPlace(t *testing.T) {
	f := &fakeCatalog{places: []model.NearbyPlace{{CatalogPlace: model.CatalogPlace{ID: "p1", Name: map[string]string{"en": "Hoan Kiem Lake"}, Lat: 21, Lng: 105, Group: model.GroupSee, Photos: []model.PlacePhoto{{URL: "https://x/v1/photos/a.jpg", Attribution: "A, CC0"}}}}}}
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithTrips(newFakeTrips()),
		WithStops(&fakeStops{stops: map[string]model.Stop{}}), WithCatalog(f), WithPolls(newFakePolls()))
	send := func(method, path, body string, out any) {
		t.Helper()
		rec := call(h, method, path, "owner", body)
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil || rec.Code/100 != 2 {
			t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body)
		}
	}
	full := func(what string, s api.Stop) {
		t.Helper()
		if p := s.Place; p.PlaceId == nil || p.Name == nil || *p.Name != "Hoan Kiem Lake" || p.Lat == nil || p.Lng == nil || p.Photo == nil {
			t.Errorf("%s lost the place: %+v", what, p)
		}
	}
	var trip api.Trip
	send("POST", "/v1/trips", newTripBody, &trip)
	base := "/v1/trips/" + trip.Id
	var lake, other, got api.Stop
	send("POST", base+"/stops", `{"date":"2027-02-02","place":{"placeId":"p1"}}`, &lake)
	full("adding", lake)
	send("POST", base+"/stops", `{"date":"2027-02-03","place":{"name":"Pho","lat":21.1,"lng":105.8}}`, &other)

	send("PATCH", base+"/stops/"+lake.Id, `{"date":"2027-02-03"}`, &got)
	full("changing the day", got)
	if got.Date != "2027-02-03" {
		t.Errorf("date %s", got.Date)
	}
	send("PATCH", base+"/stops/"+lake.Id, `{"beforeStopId":"`+other.Id+`"}`, &got)
	full("moving it up", got)
	send("PATCH", base+"/stops/"+lake.Id, `{"note":"Go early"}`, &got)
	full("adding a note", got)

	var day api.StopList
	send("PUT", base+"/days/2027-02-03/order", `{"stopIds":["`+other.Id+`","`+lake.Id+`"]}`, &day)
	full("ordering the day", day.Stops[1])

	var poll api.Poll
	send("POST", base+"/polls", `{"question":"Where?","options":[{"label":"Lake","place":{"placeId":"p1"}},{"label":"Rest"}]}`, &poll)
	var closed api.PollClosed
	send("POST", base+"/polls/"+poll.Id+"/close", `{"optionId":"`+poll.Options[0].Id+`","addToDate":"2027-02-04"}`, &closed)
	if closed.Stop == nil {
		t.Fatal("closing the poll added no stop")
	}
	full("closing a poll", *closed.Stop)
}
