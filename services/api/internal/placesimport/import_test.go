package placesimport

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

type memStore struct {
	places    map[string]model.CatalogPlace
	dests     []model.CatalogDestination
	noStories map[string]int64
}

func (m *memStore) CityPlaces(_ context.Context, cityID string) ([]model.CatalogPlace, error) {
	var out []model.CatalogPlace
	for _, p := range m.places {
		if p.CityID == cityID {
			out = append(out, p)
		}
	}
	return out, nil
}

func (m *memStore) NoStories(context.Context, string) (map[string]int64, error) {
	return m.noStories, nil
}

func (m *memStore) PutNoStories(_ context.Context, _ string, revisions map[string]int64) error {
	m.noStories = revisions
	return nil
}

func (m *memStore) PutPlaces(_ context.Context, ps []model.CatalogPlace) error {
	for _, p := range ps {
		m.places[p.ID] = p
	}
	return nil
}

func (m *memStore) HidePlaces(_ context.Context, ids []string) error {
	for _, id := range ids {
		delete(m.places, id)
	}
	return nil
}

func (m *memStore) PutDestination(_ context.Context, d model.CatalogDestination) error {
	m.dests = append(m.dests, d)
	return nil
}

func (m *memStore) Places(_ context.Context, ids []string) ([]model.CatalogPlace, error) {
	var out []model.CatalogPlace
	for _, id := range ids {
		if p, ok := m.places[id]; ok {
			out = append(out, p)
		}
	}
	return out, nil
}

type memFiles map[string][]byte

func (m memFiles) Stat(_ context.Context, o string) (int64, string, error) {
	if b, ok := m[o]; ok {
		return int64(len(b)), "image/jpeg", nil
	}
	return 0, "", repo.ErrNotFound
}

func (m memFiles) Put(_ context.Context, o, _ string, b []byte) error { m[o] = b; return nil }

const osmAnswer = `{"elements":[
 {"type":"way","id":1,"center":{"lat":21.0285,"lon":105.852},"tags":{"name":"Hồ Hoàn Kiếm","name:en":"Hoan Kiem Lake","tourism":"attraction","wikidata":"Q1"}},
 {"type":"node","id":2,"lat":21.0286,"lon":105.8521,"tags":{"name":"Hồ Hoàn Kiếm","tourism":"attraction"}},
 {"type":"node","id":3,"lat":21.03,"lon":105.85,"tags":{"name":"Phở 10","amenity":"restaurant","cuisine":"pho;noodle","opening_hours":"06:00-14:00","addr:street":"Lý Quốc Sư","addr:housenumber":"10"}},
 {"type":"node","id":4,"lat":21.04,"lon":105.84,"tags":{"name":"Closed licence","tourism":"museum","wikidata":"Q2"}},
 {"type":"node","id":7,"lat":21.04,"lon":105.84,"tags":{"name":"Bảo tàng Tranh","tourism":"museum"}},
 {"type":"node","id":8,"lat":21.05,"lon":105.83,"tags":{"name":"Phở 10","tourism":"museum"}},
 {"type":"node","id":5,"lat":21.04,"lon":105.84,"tags":{"amenity":"cafe"}},
 {"type":"node","id":6,"lat":21.04,"lon":105.84,"tags":{"name":"Bench","amenity":"bench"}}]}`

func TestRun(t *testing.T) {
	downloads, searches, busy := 0, 0, true
	mux := http.NewServeMux()
	srv := httptest.NewServer(mux)
	defer srv.Close()
	mux.HandleFunc("/down", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusForbidden) })
	mux.HandleFunc("/osm", func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, osmAnswer) })
	mux.HandleFunc("/wikidata", func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("list") == "geosearch" { // Q3 is the museum's item, which OpenStreetMap does not link; Q4 has its name but is far away
			_, _ = io.WriteString(w, `{"query":{"geosearch":[{"title":"Q3","lat":21.0401,"lon":105.8401},{"title":"Q4","lat":21.09,"lon":105.84}]}}`)
			return
		}
		if r.FormValue("ids") != "Q1|Q2|Q3|Q4" {
			t.Errorf("ids %q", r.FormValue("ids"))
		}
		_, _ = io.WriteString(w, `{"entities":{
			"Q1":{"claims":{"P18":[{"mainsnak":{"datavalue":{"value":"Lake_a.jpg"}}}]},"sitelinks":{"enwiki":{}},"labels":{"en":{"value":"Hoan Kiem Lake"}}},
			"Q2":{"claims":{"P18":[{"mainsnak":{"datavalue":{"value":"Secret.jpg"}}}]},"sitelinks":[],"labels":[]},
			"Q3":{"claims":{"P18":[{"mainsnak":{"datavalue":{"value":"Pho 10 in Hanoi.jpg"}}}]},"sitelinks":[],"labels":{"vi":{"value":"Bảo tàng Tranh"}}},
			"Q4":{"claims":[],"sitelinks":{"a":{},"b":{}},"labels":{"vi":{"value":"Bảo tàng Tranh"}}}}}`)
	})
	mux.HandleFunc("/wikipedia", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"query":{"pages":[{"pageimage":"Lake_a.jpg"}]}}`)
	})
	mux.HandleFunc("/commons", func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("list") == "geosearch" {
			_, _ = io.WriteString(w, `{"query":{"geosearch":[{"title":"File:Street.jpg"},{"title":"File:Pho.jpg"}]}}`)
			return
		}
		if r.FormValue("list") == "search" {
			title := "File:Something else.jpg"
			if r.FormValue("srsearch") == `intitle:"Phở 10" "Hanoi"` {
				searches++
				title = "File:Pho 10 in Hanoi.jpg"
			}
			_, _ = io.WriteString(w, `{"query":{"search":[{"title":"`+title+`"}]}}`)
			return
		}
		if busy { // the first call is told to wait
			busy = false
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		_, _ = io.WriteString(w, `{"query":{"normalized":[{"from":"File:Lake_a.jpg","to":"File:Lake a.jpg"}],"pages":[
			{"title":"File:Lake a.jpg","imageinfo":[{"mime":"image/jpeg","thumburl":"`+srv.URL+`/960px-lake.jpg","descriptionurl":"https://commons.example/Lake","extmetadata":{"Artist":{"value":"<a href=\"x\">Ann &amp; Bo</a>"},"LicenseShortName":{"value":"CC BY-SA 4.0"}}}]},
			{"title":"File:Pho 10 in Hanoi.jpg","imageinfo":[{"mime":"image/jpeg","thumburl":"`+srv.URL+`/lake.jpg","descriptionurl":"y","extmetadata":{"LicenseShortName":{"value":"CC0"}}}]},
			{"title":"File:Secret.jpg","imageinfo":[{"mime":"image/jpeg","thumburl":"`+srv.URL+`/secret.jpg","descriptionurl":"x","extmetadata":{"LicenseShortName":{"value":"Fair use"}}}]}]}}`)
	})
	mux.HandleFunc("/960px-lake.jpg", func(w http.ResponseWriter, _ *http.Request) { downloads++; _, _ = io.WriteString(w, "big") })
	mux.HandleFunc("/330px-lake.jpg", func(w http.ResponseWriter, _ *http.Request) { downloads++; _, _ = io.WriteString(w, "small") })
	mux.HandleFunc("/lake.jpg", func(w http.ResponseWriter, _ *http.Request) { downloads++; _, _ = io.WriteString(w, "jpeg") })

	st, files := &memStore{places: map[string]model.CatalogPlace{}}, memFiles{}
	im := New(st, files, "https://api.example/", slog.New(slog.DiscardHandler))
	im.Overpass = []string{srv.URL + "/down", srv.URL + "/osm"}
	im.Wikidata, im.Wikipedia, im.Commons = srv.URL+"/wikidata", srv.URL+"/wikipedia", srv.URL+"/commons"
	im.Sleep = func(context.Context, time.Duration) error { return nil }
	hanoi, _ := cities.ByID("hanoi")
	for range 2 { // twice: the second run changes nothing
		if err := im.Run(context.Background(), []cities.City{hanoi}); err != nil {
			t.Fatal(err)
		}
	}

	if len(st.places) != 5 {
		t.Fatalf("%d places, want 5 (the doubled lake, the nameless cafe and the bench must go): %v", len(st.places), st.places)
	}
	lake := st.places["osm-w1"]
	if len(lake.Photos) != 1 || lake.Photos[0].Attribution != "Ann & Bo, CC BY-SA 4.0, Wikimedia Commons" ||
		!strings.HasPrefix(lake.Photos[0].URL, "https://api.example/v1/photos/") || lake.Photos[0].Source != "https://commons.example/Lake" {
		t.Errorf("lake photo %+v", lake.Photos)
	}
	if lake.Name["en"] != "Hoan Kiem Lake" || lake.Name["vi"] != "Hồ Hoàn Kiếm" || lake.Group != model.GroupSee || lake.CityID != "hanoi" ||
		lake.Provenance["name"].Licence != licenceOSM || lake.Provenance["photos"].Licence != "CC BY-SA 4.0" {
		t.Errorf("lake %+v", lake)
	}
	pho := st.places["osm-n3"]
	if pho.Group != model.GroupEat || len(pho.Hours) != 7 || pho.Address != "10 Lý Quốc Sư" || !reflect.DeepEqual(pho.Tags, []string{"foodTrails", "noodle", "pho"}) {
		t.Errorf("pho %+v", pho)
	}
	if len(pho.Photos) != 0 {
		t.Errorf("restaurants are not looked up one by one: %+v", pho.Photos)
	}
	for id, how := range map[string]string{"osm-n7": "an item nearby with its name", "osm-n8": "its name and city"} {
		if ph := st.places[id].Photos; len(ph) != 1 || ph[0].Attribution != "Unknown author, CC0, Wikimedia Commons" {
			t.Errorf("photo found by %s: %+v", how, ph)
		}
	}
	if got := st.places["osm-n4"]; len(got.Photos) != 0 {
		t.Errorf("a photo without an open licence was kept: %+v", got.Photos)
	}
	if searches != 1 {
		t.Errorf("searched %d times for a photo we had found", searches)
	}
	if downloads != 3 || len(files) != 3 { // the lake in two sizes, and the small original of the restaurant
		t.Errorf("%d downloads, %d files, want 3 and 3", downloads, len(files))
	}
	if len(st.dests) != 2 || st.dests[0].Name != "Hanoi" || st.dests[0].Photo.URL == "" {
		t.Errorf("destinations %+v", st.dests)
	}
}

func TestCityFallsBackToAPlacePhoto(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"query":{"pages":[{}]}}`)
	}))
	defer srv.Close()
	st := &memStore{}
	im := New(st, memFiles{}, "", slog.New(slog.DiscardHandler))
	im.Wikipedia = srv.URL
	if err := im.destination(context.Background(), cities.City{ID: "x"}, model.PlacePhoto{URL: "u"}); err != nil || len(st.dests) != 1 || st.dests[0].Photo.URL != "u" {
		t.Errorf("%v %+v", err, st.dests)
	}
	if err := im.destination(context.Background(), cities.City{ID: "x", PhotoOf: "Nowhere"}, model.PlacePhoto{}); err == nil {
		t.Error("no photo at all must be an error")
	}
}

func TestOpenLicence(t *testing.T) {
	for l, want := range map[string]bool{
		"CC0": true, "CC BY 2.0": true, "CC BY-SA 3.0": true, "cc-by-sa-4.0": true, "Public domain": true,
		"": false, "GFDL": false, "CC BY-NC 2.0": false, "CC BY-ND 4.0": false, "Fair use": false,
	} {
		if openLicence.MatchString(l) != want {
			t.Errorf("%q: want %v", l, want)
		}
	}
}

func TestParseHours(t *testing.T) {
	for in, want := range map[string]string{
		"":                                     "",
		"24/7":                                 "mon 00:00-23:59,tue 00:00-23:59,wed 00:00-23:59,thu 00:00-23:59,fri 00:00-23:59,sat 00:00-23:59,sun 00:00-23:59",
		"Mo-Fr 8:00-11:30,13:30-17:00; We off": "mon 08:00-11:30,mon 13:30-17:00,tue 08:00-11:30,tue 13:30-17:00,thu 08:00-11:30,thu 13:30-17:00,fri 08:00-11:30,fri 13:30-17:00",
		"Sa, Su 18:00-02:00":                   "sat 18:00-02:00,sun 18:00-02:00",
		"Sa-Mo 10:00-24:00":                    "mon 10:00-23:59,sat 10:00-23:59,sun 10:00-23:59",
		"Mo-Su,PH 08:00-22:00":                 "",
		"sunrise-sunset":                       "",
		"Mo-Fr":                                "",
		"08:00-22:00 \"summer\"":               "",
		"08:00-25:00":                          "",
	} {
		var got []string
		for _, p := range parseHours(in) {
			got = append(got, p.Day+" "+p.Open+"-"+p.Close)
		}
		if strings.Join(got, ",") != want {
			t.Errorf("%q: %v, want %s", in, got, want)
		}
	}
}

func TestCitiesAreValid(t *testing.T) {
	seen := map[string]bool{}
	for _, c := range cities.All {
		if _, err := time.LoadLocation(c.TimeZone); err != nil || seen[c.ID] || c.PhotoOf == "" || c.Name == "" || (c.Radius > 0 && c.Lang == "") {
			t.Errorf("%+v %v", c, err)
		}
		seen[c.ID] = true
	}
}

func TestTitleNames(t *testing.T) {
	for _, c := range []struct {
		title, name string
		want        bool
	}{
		{"Đền Ngọc Sơn 2019.jpg", "Đền Ngọc Sơn", true},
		{"Den_Ngoc_Son.JPG", "Đền Ngọc Sơn", true},
		{"Ngoc Son.jpg", "Đền Ngọc Sơn", false},
		{"Park bench.jpg", "Park", false},
		{"Den Ngoc Son.png", "Đền Ngọc Sơn", false},
	} {
		if got := titleNames(c.title, map[string]string{"vi": c.name}); got != c.want {
			t.Errorf("%q for %q: %v", c.title, c.name, got)
		}
	}
}

func TestBasics(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, osmAnswer) }))
	defer srv.Close()
	st := &memStore{places: map[string]model.CatalogPlace{}}
	im := New(st, memFiles{}, "", slog.New(slog.DiscardHandler)) // no Wikimedia server answers here, and none is needed
	im.Overpass, im.Wikidata, im.Wikipedia, im.Commons = []string{srv.URL}, "", "", ""
	if err := im.Basics(context.Background(), cities.City{ID: "osm-r1", Name: "Somewhere", Lang: "pt", Radius: 8000}); err != nil {
		t.Fatal(err)
	}
	if len(st.places) == 0 {
		t.Fatal("no places")
	}
	for _, p := range st.places {
		if p.CityID != "osm-r1" || p.CityName != "Somewhere" || p.Name["pt"] == "" || len(p.Photos) > 0 {
			t.Errorf("%+v", p)
		}
	}
	if err := im.destination(context.Background(), cities.City{ID: "osm-r1"}, model.PlacePhoto{}); err != nil {
		t.Errorf("a new city without a photo is not a failure: %v", err)
	}
}

func TestHideGone(t *testing.T) {
	c := cities.City{ID: "x", Lat: 1, Lng: 1, Radius: 1000}
	at := func(id string, lat float64) model.CatalogPlace { return model.CatalogPlace{ID: id, Lat: lat, Lng: 1} }
	shown := []model.CatalogPlace{at("osm-n1", 1), at("osm-n2", 1), at("osm-n3", 1), at("osm-n4", 1), at("osm-n5", 2), at("wd-Q1", 1), at("wd-Q2", 1)}
	cand := func(id, item string) candidate { return candidate{CatalogPlace: at(id, 1), wikidata: item} }
	kept := []candidate{cand("osm-n1", "Q1"), cand("wd-Q2", "Q2")}
	all := append([]candidate{cand("osm-n2", ""), cand("osm-n3", "")}, kept...) // n2 fell below the cap, n3 is a double
	many := slices.Clone(shown)
	for i := range 6 {
		many = append(many, at(fmt.Sprint("osm-w", i), 1))
	}
	for name, tc := range map[string]struct {
		shown []model.CatalogPlace
		whole bool
		gone  []string
	}{
		"gone, doubled and out of reach": {shown, true, []string{"osm-n3", "osm-n4", "wd-Q1"}},
		"half an answer":                 {shown, false, []string{"osm-n3", "wd-Q1"}},
		"too many at once":               {many, true, []string{"osm-n3", "wd-Q1"}},
	} {
		st := &memStore{places: map[string]model.CatalogPlace{}}
		for _, p := range tc.shown {
			st.places[p.ID] = p
		}
		New(st, memFiles{}, "", slog.New(slog.DiscardHandler)).hideGone(context.Background(), c, tc.shown, all, kept, []string{"osm-n3"}, tc.whole)
		var gone []string
		for _, p := range tc.shown {
			if _, ok := st.places[p.ID]; !ok {
				gone = append(gone, p.ID)
			}
		}
		if !slices.Equal(gone, tc.gone) {
			t.Errorf("%s: hid %v, want %v", name, gone, tc.gone)
		}
	}
}

func TestOldMap(t *testing.T) {
	answer := func(at time.Time, name string) http.HandlerFunc {
		return func(w http.ResponseWriter, _ *http.Request) {
			_, _ = fmt.Fprintf(w, `{"osm3s":{"timestamp_osm_base":%q},"elements":[{"type":"node","id":1,"tags":{"name":%q}}]}`, at.UTC().Format(time.RFC3339), name)
		}
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/old", answer(time.Now().AddDate(0, -4, 0), "old"))
	mux.HandleFunc("/new", answer(time.Now().Add(-time.Hour), "new"))
	srv := httptest.NewServer(mux)
	defer srv.Close()
	im := New(&memStore{}, memFiles{}, "", slog.New(slog.DiscardHandler))
	im.Overpass = []string{srv.URL + "/old", srv.URL + "/new"}
	im.Sleep = func(context.Context, time.Duration) error { return nil }
	if list, whole, err := im.fetchOSM(context.Background(), cities.City{}); err != nil || !whole || list[0].Tags["name"] != "new" {
		t.Errorf("%v %v %v: a refresh must pass over the old map", list, whole, err)
	}
	im.SaveEarly = true
	if list, whole, err := im.fetchOSM(context.Background(), cities.City{}); err != nil || whole || list[0].Tags["name"] != "old" {
		t.Errorf("%v %v %v: a new city takes it, and nothing is hidden for it", list, whole, err)
	}
}

func TestChainsAreLeftOut(t *testing.T) {
	for want, tags := range map[bool]map[string]string{
		true:  {"name": "Domo Domo", "amenity": "restaurant", "brand": "Domo"},
		false: {"name": "Burger King", "amenity": "fast_food", "brand:wikidata": "Q177054"},
	} {
		if _, ok := toCandidate(osmElement{Type: "node", ID: 1, Lat: 1, Lon: 1, Tags: tags}, cities.City{Lang: "pt"}, time.Now()); ok != want {
			t.Errorf("%v: %v", tags, ok)
		}
	}
}
