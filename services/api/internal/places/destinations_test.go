package places

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"golang.org/x/text/currency"

	"github.com/msriv/voyagami/services/api/internal/cities"
)

func TestSearchDestinations(t *testing.T) {
	answer := ""
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if answer == "" || !slices.Contains(r.URL.Query()["layer"], "city") {
			w.WriteHeader(500)
			return
		}
		_, _ = w.Write([]byte(answer))
	}))
	defer srv.Close()
	p := Photon{URL: srv.URL}
	search := func(q, body string) []Destination {
		t.Helper()
		answer = body
		got, err := p.SearchDestinations(context.Background(), q)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}

	got := search("reyk", `{"features":[
		{"geometry":{"coordinates":[-21.9422,64.1459]},"properties":{"name":"Reykjavik","state":"Capital Region","country":"Iceland","countrycode":"IS","type":"city","osm_value":"city"}},
		{"geometry":{"coordinates":[25.43,36.39]},"properties":{"name":"Santorini","country":"Greece","countrycode":"GR","type":"other","osm_value":"island"}},
		{"geometry":{"coordinates":[2.29,48.85]},"properties":{"name":"Reykjavik Bar","country":"France","countrycode":"FR","type":"other","osm_value":"bar"}},
		{"geometry":{"coordinates":[-140,0]},"properties":{"name":"Nowhere Island","countrycode":"UM","type":"other","osm_value":"island"}}]}`)
	want := []Destination{
		{Name: "Reykjavik", Area: "Capital Region, Iceland", CountryCode: "IS", TimeZone: "Atlantic/Reykjavik", LocalCurrency: "ISK", Lat: 64.1459, Lng: -21.9422},
		{Name: "Santorini", Area: "Greece", CountryCode: "GR", TimeZone: "Europe/Athens", LocalCurrency: "EUR", Lat: 36.39, Lng: 25.43},
	}
	if !slices.Equal(got, want) {
		t.Errorf("no bar, nothing out at sea:\n got %+v\nwant %+v", got, want)
	}

	got = search("sa pa", `{"features":[{"geometry":{"coordinates":[103.84,22.33]},"properties":{"name":"Sa Pa","country":"Vietnam","countrycode":"VN","type":"city"}}]}`)
	if len(got) != 1 || got[0].Name != "Sapa" || got[0].TimeZone != "Asia/Ho_Chi_Minh" {
		t.Errorf("our own city stands for the same one: %+v", got)
	}

	got = search("indonesia", `{"features":[{"geometry":{"coordinates":[117.9,-2.5]},"properties":{"name":"Indonesia","country":"Indonesia","countrycode":"ID","type":"country"}}]}`)
	if len(got) != 1 || !got[0].SeveralZones || got[0].TimeZone != "Asia/Makassar" || got[0].Area != "" || got[0].Lat != 0 {
		t.Errorf("a country with several time zones: %+v", got)
	}

	if got := search("hano", ""); len(got) != 1 || got[0].Name != "Hanoi" {
		t.Errorf("our cities when Photon is down: %+v", got)
	}
	answer = ""
	if _, err := p.SearchDestinations(context.Background(), "reyk"); err == nil {
		t.Error("want an error when there is nothing to show")
	}
}

func TestCurrencyOf(t *testing.T) {
	for country, want := range map[string]string{"VN": "VND", "HR": "EUR", "JP": "JPY", "??": ""} {
		if got := currencyOf(country); got != want {
			t.Errorf("%s: got %q, want %q", country, got, want)
		}
	}
	for _, c := range cities.All {
		if _, err := currency.ParseISO(currencyOf(c.CountryCode)); err != nil {
			t.Errorf("%s: %v", c.Name, err)
		}
		if _, err := time.LoadLocation(c.TimeZone); err != nil {
			t.Errorf("%s: %v", c.Name, err)
		}
	}
}

func TestFindCity(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(map[string]string{
			"Portland": `{"features":[
				{"geometry":{"coordinates":[-122.67,45.52]},"properties":{"name":"Portland","countrycode":"US","type":"city","osm_value":"city","osm_type":"R","osm_id":186579,"extent":[-122.84,45.65,-122.47,45.43]}},
				{"geometry":{"coordinates":[-70.25,43.66]},"properties":{"name":"Portland","countrycode":"US","type":"city","osm_value":"city","osm_type":"R","osm_id":132500}}]}`,
			"Tuscany":   `{"features":[{"geometry":{"coordinates":[11.0,43.4]},"properties":{"name":"Tuscany","countrycode":"IT","type":"state","osm_value":"administrative","osm_type":"R","osm_id":41977,"extent":[9.68,44.47,12.37,42.23]}}]}`,
			"Santorini": `{"features":[{"geometry":{"coordinates":[25.43,36.39]},"properties":{"name":"Santorini","countrycode":"GR","type":"other","osm_value":"island","osm_type":"R","osm_id":7,"extent":[25.34,36.48,25.49,36.33]}}]}`,
			"Greece":    `{"features":[{"geometry":{"coordinates":[22,39]},"properties":{"name":"Greece","countrycode":"GR","type":"country","osm_type":"R","osm_id":8}}]}`,
		}[r.URL.Query().Get("q")]))
	}))
	defer srv.Close()
	for _, c := range []struct {
		name, country string
		lat, lng      float64
		id, lang      string
	}{
		{"Tokyo", "JP", 0, 0, "tokyo", "ja"}, // ours, so nobody is asked
		{"Portland", "US", 43.66, -70.25, "osm-r132500", "en"},
		{"Portland", "US", 0, 0, "osm-r186579", "en"},
		{"Portland", "GB", 0, 0, "", ""},
		{"Tuscany", "IT", 43.4, 11.0, "", ""}, // too wide
		{"Santorini", "GR", 36.39, 25.43, "osm-r7", "el"},
		{"Greece", "GR", 0, 0, "", ""},
	} {
		got, ok, err := Photon{URL: srv.URL}.FindCity(context.Background(), c.name, c.country, c.lat, c.lng)
		if err != nil || ok != (c.id != "") || got.ID != c.id || got.Lang != c.lang {
			t.Errorf("%s, %s: %+v %v %v", c.name, c.country, got, ok, err)
		}
		if ok && (got.Radius < cityRadius || got.Radius > wideRadius || got.TimeZone == "") {
			t.Errorf("%s: %+v", c.name, got)
		}
	}
}
