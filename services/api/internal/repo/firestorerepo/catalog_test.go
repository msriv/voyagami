package firestorerepo

import (
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/geohash"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/places"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

func TestCatalogNearbyAndGet(t *testing.T) {
	c := testClient(t)
	ctx := testCtx(t)
	s := NewCatalog(c)
	// A unique centre far from other tests' data: the middle of the Pacific.
	const lat, lng = -0.5, -150.5
	put := func(id string, dLat, dLng float64, group string) {
		t.Helper()
		doc := map[string]any{
			"name":     map[string]any{"en": id},
			"location": map[string]any{"lat": lat + dLat, "lng": lng + dLng},
			"geohash":  geohash.Encode(lat+dLat, lng+dLng, geohash.MaxPrecision),
			"group":    group, "categories": []string{"x"},
			"openingHours": []map[string]any{{"day": "fri", "open": "22:00", "close": "02:00"}},
			"photos":       []map[string]any{{"url": "https://img.example/a.jpg", "attribution": "A", "source": "wikimedia", "licence": "CC0"}},
			"provenance":   map[string]any{"name": map[string]any{"source": "osm", "licence": "ODbL"}},
		}
		if _, err := c.Collection(placesCollection).Doc(id).Set(ctx, doc); err != nil {
			t.Fatal(err)
		}
	}
	// Distances grow with the offsets (about 111 m per 0.001 degree).
	put("c-a", 0.001, 0, "eat")
	put("c-b", 0.002, 0, "see")
	put("c-c", 0, 0.003, "eat")
	put("c-d", 0.004, 0, "eat")
	put("c-far", 0.5, 0, "eat") // 55 km away

	got, more, err := s.Nearby(ctx, model.NearbyQuery{Lat: lat, Lng: lng, Radius: 1000, Limit: 10})
	if err != nil || more {
		t.Fatalf("nearby: %v more=%v", err, more)
	}
	ids := func(ps []model.NearbyPlace) []string {
		var out []string
		for _, p := range ps {
			out = append(out, p.ID)
		}
		return out
	}
	if want := []string{"c-a", "c-b", "c-c", "c-d"}; !equal(ids(got), want) {
		t.Fatalf("order %v, want %v", ids(got), want)
	}
	if got[0].Distance < 100 || got[0].Distance > 125 {
		t.Errorf("distance %f", got[0].Distance)
	}

	// Radius cuts, group filters.
	if got, _, _ := s.Nearby(ctx, model.NearbyQuery{Lat: lat, Lng: lng, Radius: 250, Limit: 10}); !equal(ids(got), []string{"c-a", "c-b"}) {
		t.Errorf("radius 250: %v", ids(got))
	}
	if got, _, _ := s.Nearby(ctx, model.NearbyQuery{Lat: lat, Lng: lng, Radius: 1000, Limit: 10, Group: model.GroupEat}); !equal(ids(got), []string{"c-a", "c-c", "c-d"}) {
		t.Errorf("group eat: %v", ids(got))
	}

	// Paging walks the list without repeats.
	first, more, _ := s.Nearby(ctx, model.NearbyQuery{Lat: lat, Lng: lng, Radius: 1000, Limit: 2})
	if !more || !equal(ids(first), []string{"c-a", "c-b"}) {
		t.Fatalf("page 1: %v more=%v", ids(first), more)
	}
	last := first[1]
	second, more, _ := s.Nearby(ctx, model.NearbyQuery{Lat: lat, Lng: lng, Radius: 1000, Limit: 2, After: &model.NearbyCursor{Distance: last.Distance, ID: last.ID}})
	if more || !equal(ids(second), []string{"c-c", "c-d"}) {
		t.Fatalf("page 2: %v more=%v", ids(second), more)
	}

	// Detail carries photos and sources.
	p, err := s.Get(ctx, "c-a")
	if err != nil || len(p.Photos) != 1 || p.Photos[0].Licence != "CC0" || p.Provenance["name"].Licence != "ODbL" || p.Name["en"] != "c-a" || len(p.Hours) != 1 || p.Hours[0].Day != "fri" || p.Hours[0].Close != "02:00" {
		t.Fatalf("get: %+v %v", p, err)
	}
	if _, err := s.Get(ctx, "missing"); !errors.Is(err, repo.ErrNotFound) {
		t.Errorf("missing: %v", err)
	}
}

func equal(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestCatalogPutRoundTrip(t *testing.T) {
	s, ctx := NewCatalog(testClient(t)), testCtx(t)
	at := time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC)
	in := model.CatalogPlace{
		ID: "put-1", CityID: "test", Name: map[string]string{"en": "Lake"}, Lat: -10.5, Lng: -140.5, Address: "1 Road", Group: model.GroupSee,
		Categories: []string{"park"}, CountryCode: "VN", TimeZone: "Asia/Ho_Chi_Minh", Tags: []string{"wildlife"},
		Photos:     []model.PlacePhoto{{URL: "u", Attribution: "a", Source: "s", Licence: "CC0"}},
		Hours:      []model.OpeningPeriod{{Day: "mon", Open: "08:00", Close: "10:00"}},
		Provenance: map[string]model.PlaceSource{"name": {Source: "OpenStreetMap", Licence: "ODbL-1.0", SourceID: "node/1", RetrievedAt: at}},
		Articles:   3,
		Story:      &model.PlaceStory{Hook: "h", Text: "t", Unusual: 4, Source: "Wikipedia", URL: "w", Licence: "CC BY-SA 4.0", Revision: 7},
	}
	for range 2 { // writing twice keeps one place
		if err := s.PutPlaces(ctx, []model.CatalogPlace{in}); err != nil {
			t.Fatal(err)
		}
	}
	got, _, err := s.Nearby(ctx, model.NearbyQuery{Lat: -10.5, Lng: -140.5, Radius: 500, Limit: 5, Group: model.GroupSee})
	if err != nil || len(got) != 1 || !reflect.DeepEqual(got[0].CatalogPlace, in) {
		t.Fatalf("got %+v %v, want %+v", got, err, in)
	}
	if ps, err := s.Places(ctx, []string{"put-1", "missing"}); err != nil || len(ps) != 1 || !reflect.DeepEqual(ps[0], in) {
		t.Fatalf("by ID %+v %v", ps, err)
	}
	if ps, err := s.CityPlaces(ctx, "test"); err != nil || len(ps) != 1 || ps[0].ID != "put-1" {
		t.Fatalf("by city %+v %v", ps, err)
	}
	if err := s.HidePlaces(ctx, []string{"put-1", "missing"}); err != nil {
		t.Fatal(err)
	}
	if ps, err := s.CityPlaces(ctx, "test"); err != nil || len(ps) != 0 {
		t.Errorf("hidden, but in its city: %+v %v", ps, err)
	}
	if got, _, err := s.Nearby(ctx, model.NearbyQuery{Lat: -10.5, Lng: -140.5, Radius: 500, Limit: 5}); err != nil || len(got) != 0 {
		t.Errorf("hidden, but nearby: %+v %v", got, err)
	}
	if ps, err := s.Places(ctx, []string{"put-1"}); err != nil || len(ps) != 1 {
		t.Errorf("a trip can still read a hidden place: %+v %v", ps, err)
	}

	d := model.CatalogDestination{ID: "test-city", Name: "Test", CountryCode: "VN", Photo: in.Photos[0]}
	if err := s.PutDestination(ctx, d); err != nil {
		t.Fatal(err)
	}
	all, err := s.Destinations(ctx)
	if err != nil || !slices.Contains(all, d) {
		t.Fatalf("destinations %+v %v", all, err)
	}
}

func TestNoStories(t *testing.T) {
	s, ctx := NewCatalog(testClient(t)), testCtx(t)
	city := fmt.Sprint("t", time.Now().UnixNano())
	if got, err := s.NoStories(ctx, city); err != nil || len(got) != 0 {
		t.Errorf("before: %v %v", got, err)
	}
	for _, want := range []map[string]int64{{"Q1": 7, "Q2": 8}, {"Q2": 9}} { // the second replaces the first
		if err := s.PutNoStories(ctx, city, want); err != nil {
			t.Fatal(err)
		}
		if got, err := s.NoStories(ctx, city); err != nil || !maps.Equal(got, want) {
			t.Errorf("got %v %v, want %v", got, err, want)
		}
	}
}

func TestNameTokens(t *testing.T) {
	got := nameTokens(map[string]string{"vi": "Phở Đình", "en": "Pho"})
	if want := []string{"di", "din", "dinh", "ph", "pho"}; !slices.Equal(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
}

func TestCatalogSearch(t *testing.T) {
	s, ctx := NewCatalog(testClient(t)), testCtx(t)
	put := func(id, vi, en string, lat float64, photo bool) model.CatalogPlace {
		p := model.CatalogPlace{ID: id, CityID: "hanoi", Name: map[string]string{"vi": vi, "en": en}, Lat: lat, Lng: -120, Group: model.GroupEat}
		if photo {
			p.Photos = []model.PlacePhoto{{URL: "u"}}
		}
		return p
	}
	if err := s.PutPlaces(ctx, []model.CatalogPlace{
		put("s-1", "Phở Zyxwv", "Zyxwv noodles", -20, false), put("s-2", "Phở Zyxwv Hai", "Zyxwv noodles two", -21, true),
	}); err != nil {
		t.Fatal(err)
	}
	if err := s.PutPlaces(ctx, []model.CatalogPlace{put("s-3", "Wvu", "Wvu", -20, false), put("s-4", "Wvuts", "Wvuts", -20, true)}); err != nil {
		t.Fatal(err)
	}
	names := func(q string, near *places.Near) string {
		rs, err := s.Search(ctx, q, near)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, r := range rs {
			out = append(out, r.Name)
		}
		return strings.Join(out, "|")
	}
	if got := names("pho zyx", nil); got != "Zyxwv noodles two|Zyxwv noodles" {
		t.Errorf("no accents, starts of words, photo first: %q", got)
	}
	if got := names("zyxwv", &places.Near{Lat: -20, Lng: -120}); got != "Zyxwv noodles|Zyxwv noodles two" {
		t.Errorf("nearest first: %q", got)
	}
	if got := names("zyxwv pizza", nil); got != "" {
		t.Errorf("every word must match: %q", got)
	}
	if got := names("wvu", nil); got != "Wvu|Wvuts" {
		t.Errorf("whole word first: %q", got)
	}
	if err := s.PutPlaces(ctx, []model.CatalogPlace{put("s-5", "Thành phố Rqpo", "Rqpo Museum", -20, true), put("s-6", "Quán Rqpo", "Pho Rqpo", -20, false)}); err != nil {
		t.Fatal(err)
	}
	if got := names("pho rqpo", nil); got != "Pho Rqpo|Rqpo Museum" {
		t.Errorf("the shown name before the local one: %q", got)
	}
	if got := names("!!", nil); got != "" {
		t.Errorf("no words: %q", got)
	}
	rs, _ := s.Search(ctx, "zyxwv hai", nil)
	if len(rs) != 1 || rs[0].Address != "Hanoi" || rs[0].Category != "food" {
		t.Errorf("%+v", rs)
	}
}
