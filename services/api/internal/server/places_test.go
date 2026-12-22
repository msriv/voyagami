package server

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/places"
	"github.com/msriv/voyagami/services/api/internal/together"
)

type fakePlaces struct {
	near *places.Near
	err  error
}

func (f *fakePlaces) Search(_ context.Context, q string, near *places.Near) ([]places.Result, error) {
	f.near = near
	return []places.Result{{Name: q, Address: "Hanoi", Lat: 21.03, Lng: 105.85, Category: "food", Photo: &model.PlacePhoto{URL: "https://x.test/pho", Attribution: "Someone"}}}, f.err
}

func TestSearchPlaces(t *testing.T) {
	v := tokenVerifier{"owner": "u-owner"}
	f := &fakePlaces{}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithPlaces(f))

	if rec := call(h, "GET", "/v1/places/search?q=pho", "", ""); rec.Code != 401 {
		t.Errorf("no token: %d", rec.Code)
	}
	rec := call(h, "GET", "/v1/places/search?q=pho&lat=21&lng=105", "owner", "")
	var out api.PlaceSearchResults
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != 200 || len(out.Results) != 1 || out.Results[0].Name != "pho" || f.near == nil || f.near.Lat != 21 {
		t.Fatalf("search: %d %s", rec.Code, rec.Body)
	}
	if ph := out.Results[0].Photo; ph == nil || ph.SmallUrl != "https://x.test/pho?size=small" || ph.Attribution != "Someone" {
		t.Errorf("photo: %s", rec.Body)
	}
	if c := out.Results[0].CountryCode; c == nil || *c != "VN" {
		t.Errorf("the source named no country, so the pin should: %s", rec.Body)
	}
	if rec := call(h, "GET", "/v1/places/search?q=p", "owner", ""); rec.Code != 400 {
		t.Errorf("short q: %d", rec.Code)
	}
	f.err = errors.New("boom")
	if rec := call(h, "GET", "/v1/places/search?q=pho", "owner", ""); rec.Code != 503 {
		t.Errorf("provider down: %d", rec.Code)
	}
	off := NewHandler(slog.New(slog.DiscardHandler), v)
	if rec := call(off, "GET", "/v1/places/search?q=pho", "owner", ""); rec.Code != 503 {
		t.Errorf("without provider: %d", rec.Code)
	}
}

type fakeDestinations struct{ err error }

func (f *fakeDestinations) SearchDestinations(_ context.Context, q string) ([]places.Destination, error) {
	return []places.Destination{{Name: q, Area: "Iceland", CountryCode: "IS", TimeZone: "Atlantic/Reykjavik", LocalCurrency: "ISK"}, {Name: "Indonesia", CountryCode: "ID", TimeZone: "Asia/Makassar", SeveralZones: true}}, f.err
}

func TestSearchDestinations(t *testing.T) {
	v := tokenVerifier{"owner": "u-owner"}
	f := &fakeDestinations{}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithDestinationSearch(f))

	rec := call(h, "GET", "/v1/destinations/search?q=reyk", "owner", "")
	var out api.DestinationMatchList
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != 200 || len(out.Destinations) != 2 {
		t.Fatalf("search: %d %s", rec.Code, rec.Body)
	}
	if d := out.Destinations[0]; d.Destination.TimeZone != "Atlantic/Reykjavik" || *d.Destination.LocalCurrency != "ISK" || *d.Area != "Iceland" || d.SeveralTimeZones {
		t.Errorf("city: %s", rec.Body)
	}
	if d := out.Destinations[1]; d.Destination.LocalCurrency != nil || d.Area != nil || !d.SeveralTimeZones {
		t.Errorf("country: %s", rec.Body)
	}
	if rec := call(h, "GET", "/v1/destinations/search?q=reyk", "", ""); rec.Code != 401 {
		t.Errorf("no token: %d", rec.Code)
	}
	if rec := call(h, "GET", "/v1/destinations/search?q=r", "owner", ""); rec.Code != 400 {
		t.Errorf("short q: %d", rec.Code)
	}
	f.err = errors.New("boom")
	if rec := call(h, "GET", "/v1/destinations/search?q=reyk", "owner", ""); rec.Code != 503 {
		t.Errorf("provider down: %d", rec.Code)
	}
}

func TestResolvePlaceLink(t *testing.T) {
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"})
	post := func(tok, body string) int { return call(h, "POST", "/v1/places/resolve", tok, body).Code }
	if c := post("", `{"url":"geo:21,105"}`); c != 401 {
		t.Errorf("no token: %d", c)
	}
	rec := call(h, "POST", "/v1/places/resolve", "owner", `{"url":"https://www.google.com/maps/place/Pho+10/@21.03,105.85,15z"}`)
	var out api.PlaceSearchResult
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != 200 || out.Name != "Pho 10" || out.Lat != 21.03 {
		t.Fatalf("resolve: %d %s", rec.Code, rec.Body)
	}
	if c := post("owner", `{"url":"https://evil.example/@21,105"}`); c != 404 {
		t.Errorf("foreign link: %d", c)
	}
	if c := post("owner", `{}`); c != 400 && c != 404 {
		t.Errorf("empty: %d", c)
	}
}

// fakeTogether knows what goes with Tokyo. It also copies photos.
type fakeTogether struct {
	photos fakePhotos
	copies int
	err    error
}

var kamakura = together.Photo{Thumb: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/K.jpg/960px-K.jpg", Author: "Aiko", Licence: "CC BY 4.0"}

func (f *fakeTogether) Suggest(picked []together.Pick, gaps []together.Gap) []together.Place {
	if len(picked) != 2 || picked[0] != (together.Pick{Name: "Tokyo", Country: "JP", Lat: 35.68, Lng: 139.69}) || picked[1].Name != "Japan" || len(gaps) != 1 || gaps[0].To.Lng != 135 {
		return nil
	}
	return []together.Place{{Name: "Kamakura", Country: "JP", Lat: 35.32, Lng: 139.55, Photo: &kamakura}, {Name: "Out at sea", Country: "JP", Lat: 25, Lng: 160}, {Name: "Kyoto", Country: "JP", Lat: 35.01, Lng: 135.77}}
}

func (f *fakeTogether) Photo(name string) (together.Photo, bool) {
	return kamakura, name == kamakura.Name()
}

func (f *fakeTogether) CopyPhoto(_ context.Context, name, thumb string) error {
	f.copies++
	if f.err == nil && thumb == kamakura.Thumb {
		f.photos["place-photos/"+name], f.photos["place-photos-small/"+name] = "jpeg", "tiny"
	}
	return f.err
}

func TestSuggestDestinations(t *testing.T) {
	v := tokenVerifier{"owner": "u-owner"}
	f := &fakeTogether{photos: fakePhotos{}, err: errors.New("busy")}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithPhotos(f.photos), WithDestinationSuggestions(f, "https://api.test/", f))
	const path = "/v1/destinations/suggestions"
	dest := func(name, more string) string {
		return `{"name":"` + name + `","countryCode":"JP","timeZone":"Asia/Tokyo"` + more + `}`
	}
	trip := `{"destinations":[` + dest("Tokyo", `,"lat":35.68,"lng":139.69`) + "," + dest("Japan", "") + `],"gaps":[{"from":{"lat":35,"lng":139},"to":{"lat":35,"lng":135}}]}`

	if rec := call(h, "POST", path, "", trip); rec.Code != 401 {
		t.Errorf("no token: %d", rec.Code)
	}
	rec := call(h, "POST", path, "owner", trip)
	var out api.DestinationSuggestionList
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != 200 || len(out.Suggestions) != 2 {
		t.Fatalf("%d %s, want the two that have a time zone", rec.Code, rec.Body)
	}
	k := out.Suggestions[0]
	if k.Destination.Name != "Kamakura" || k.Destination.TimeZone != "Asia/Tokyo" || *k.Destination.LocalCurrency != "JPY" || k.Photo == nil || k.Photo.Attribution != "Aiko, CC BY 4.0, Wikimedia Commons" || k.Photo.Source != "https://commons.wikimedia.org/wiki/File:K.jpg" {
		t.Errorf("%s", rec.Body)
	}
	if out.Suggestions[1].Photo != nil {
		t.Errorf("Kyoto has a photo: %s", rec.Body)
	}
	if rec := call(h, "POST", path, "owner", `{"destinations":[`+dest("Atlantis", "")+`]}`); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"suggestions":[]`) {
		t.Errorf("unknown place: %d %s", rec.Code, rec.Body)
	}
	for what, body := range map[string]string{
		"no destinations": `{"destinations":[]}`, "no name": `{"destinations":[` + dest("", "") + `]}`, "bad position": `{"destinations":[` + dest("Tokyo", `,"lat":135,"lng":1`) + `]}`,
		"bad gap": `{"destinations":[` + dest("Tokyo", "") + `],"gaps":[{"from":{"lat":35,"lng":139},"to":{"lat":35,"lng":235}}]}`,
	} {
		if rec := call(h, "POST", path, "owner", body); rec.Code != 400 {
			t.Errorf("%s: %d", what, rec.Code)
		}
	}

	photo := strings.TrimPrefix(k.Photo.SmallUrl, "https://api.test")
	if rec := call(h, "GET", photo, "", ""); rec.Code != 503 {
		t.Errorf("Wikimedia busy: %d", rec.Code)
	}
	f.err = nil
	for range 2 {
		if rec := call(h, "GET", photo, "", ""); rec.Code != 200 || rec.Body.String() != "tiny" {
			t.Errorf("photo: %d %s", rec.Code, rec.Body)
		}
	}
	if f.copies != 2 {
		t.Errorf("copied %d times, want the failure and one more", f.copies)
	}
	if rec := call(NewHandler(slog.New(slog.DiscardHandler), v), "POST", path, "owner", trip); rec.Code != 503 {
		t.Errorf("switched off: %d", rec.Code)
	}
}
