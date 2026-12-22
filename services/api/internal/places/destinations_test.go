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
		{Name: "Reykjavik", Area: "Capital Region, Iceland", CountryCode: "IS", TimeZone: "Atlantic/Reykjavik", LocalCurrency: "ISK"},
		{Name: "Santorini", Area: "Greece", CountryCode: "GR", TimeZone: "Europe/Athens", LocalCurrency: "EUR"},
	}
	if !slices.Equal(got, want) {
		t.Errorf("no bar, nothing out at sea:\n got %+v\nwant %+v", got, want)
	}

	got = search("sa pa", `{"features":[{"geometry":{"coordinates":[103.84,22.33]},"properties":{"name":"Sa Pa","country":"Vietnam","countrycode":"VN","type":"city"}}]}`)
	if len(got) != 1 || got[0].Name != "Sapa" || got[0].TimeZone != "Asia/Ho_Chi_Minh" {
		t.Errorf("our own city stands for the same one: %+v", got)
	}

	got = search("indonesia", `{"features":[{"geometry":{"coordinates":[117.9,-2.5]},"properties":{"name":"Indonesia","country":"Indonesia","countrycode":"ID","type":"country"}}]}`)
	if len(got) != 1 || !got[0].SeveralZones || got[0].TimeZone != "Asia/Makassar" || got[0].Area != "" {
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
