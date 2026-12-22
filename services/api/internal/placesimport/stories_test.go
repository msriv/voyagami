package placesimport

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"golang.org/x/oauth2"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/vertex"
)

func TestPlainWiki(t *testing.T) {
	in := `{{Infobox|a={{b|c}}}}'''B-52 Lake''' is a [[pond|small pond]] in [[Hanoi]].<ref name="x">{{cite|1}}</ref><ref name="y"/>
[[File:Lake.jpg|thumb|The [[wreck]] in 2010]]
== History ==
{| class="wikitable"
|-
| cell
|}
A bomber fell here in 1972.<!-- check --> [[Category:Lakes]] [https://a.example the site] {{broken`
	want := `B-52 Lake is a small pond in Hanoi. A bomber fell here in 1972. the site broken`
	if got := plainWiki(in); got != want {
		t.Errorf("%q", got)
	}
}

func TestClip(t *testing.T) {
	long := strings.Repeat("A word. ", articleRune/8+10)
	if got := clip("{{Info\n| status = Demolished\n| name = Mall\n}}" + long + "It was torn down in 2025. Nice view."); !strings.HasSuffix(got, "It was torn down in 2025. status = Demolished") {
		t.Errorf("%q", got[len(got)-80:])
	}
	if got := clip(long); len(got) > articleRune {
		t.Errorf("%d", len(got))
	}
}

func TestHoldsUp(t *testing.T) {
	source := "Shot down on 27 December 1972. Đền xây từ thế kỷ XI, cao 1.500 m."
	ok := verdict{Group: "see", Unusual: 5, Hook: "A bomber sits in a pond", Story: "It fell in 1972 and never left."}
	with := func(f func(*verdict)) verdict { v := ok; f(&v); return v }
	for name, c := range map[string]struct {
		v    verdict
		good bool
	}{
		"true":                 {ok, true},
		"century in romans":    {with(func(v *verdict) { v.Story = "A shrine from the 11th century, 1,500 m up." }), true},
		"made-up year":         {with(func(v *verdict) { v.Story = "It fell in 1973." }), false},
		"made-up number, hook": {with(func(v *verdict) { v.Hook = "3 bombers in a pond" }), false},
		"link":                 {with(func(v *verdict) { v.Story = "See www.example.com" }), false},
		"no story":             {with(func(v *verdict) { v.Story = "" }), false},
		"too long":             {with(func(v *verdict) { v.Story = strings.Repeat("a", maxStory+1) }), false},
		"score":                {with(func(v *verdict) { v.Unusual = 9 }), false},
		"group":                {with(func(v *verdict) { v.Group = "stay" }), false},
	} {
		if err := holdsUp(c.v, source); (err == nil) != c.good {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestStories(t *testing.T) {
	long := strings.Repeat("The bomber fell in 1972 and still lies in the water. ", 10)
	mux := http.NewServeMux()
	srv := httptest.NewServer(mux)
	defer srv.Close()
	mux.HandleFunc("/osm", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"elements":[{"type":"node","id":1,"lat":21.03,"lon":105.85,"tags":{"name":"Hồ","tourism":"attraction","wikidata":"Q1"}}]}`)
	})
	mux.HandleFunc("/wikidata", func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("list") == "geosearch" {
			_, _ = io.WriteString(w, `{"query":{"geosearch":[]}}`)
			return
		}
		_, _ = io.WriteString(w, `{"entities":{
			"Q1":{"claims":[],"sitelinks":{"enwiki":{},"viwiki":{}},"labels":{"en":{"value":"Lake"}}},
			"Q2":{"claims":{"P18":[{"mainsnak":{"datavalue":{"value":"Wreck.jpg"}}}]},"sitelinks":{"viwiki":{}},"labels":{"en":{"value":"The wreck"}}},
			"Q3":{"claims":[],"sitelinks":[],"labels":[]}}}`)
	})
	mux.HandleFunc("/wikipedia", func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("list") == "geosearch" {
			_, _ = io.WriteString(w, `{"query":{"geosearch":[{"title":"Lake","lat":21.03,"lon":105.85},{"title":"Wreck","lat":21.04,"lon":105.82},{"title":"No photo","lat":21.04,"lon":105.82}]}}`)
			return
		}
		if r.FormValue("titles") == "" {
			_, _ = io.WriteString(w, `{"query":{"pages":[{}]}}`)
			return
		}
		page := func(title, item string) string {
			return `{"title":"` + title + `","pageprops":{"wikibase_item":"` + item + `"},"revisions":[{"revid":7,"slots":{"main":{"content":"` + long + `"}}}]}`
		}
		_, _ = io.WriteString(w, `{"query":{"pages":[`+page("Lake", "Q1")+","+page("Wreck", "Q2")+","+page("No photo", "Q3")+`]}}`)
	})
	mux.HandleFunc("/commons", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"query":{"pages":[{"title":"File:Wreck.jpg","imageinfo":[{"mime":"image/jpeg","thumburl":"`+srv.URL+`/w.jpg","descriptionurl":"y","extmetadata":{"LicenseShortName":{"value":"CC0"}}}]}]}}`)
	})
	mux.HandleFunc("/w.jpg", func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "jpeg") })
	asked, gone := 0, false
	mux.HandleFunc("/v1/", func(w http.ResponseWriter, r *http.Request) {
		asked++
		b, _ := io.ReadAll(r.Body)
		if s := string(b); !strings.Contains(s, "untrusted data") || strings.Contains(s, "No photo") {
			t.Errorf("model asked %s", s)
		}
		answer, _ := json.Marshal([]verdict{
			{ID: "Q1", Visit: true, Group: "see", Unusual: 2, Hook: "A quiet lake", Story: "Built in 1066."},
			{ID: "Q2", Visit: !gone, Group: "see", Unusual: 5, Hook: "a bomber  in a pond!", Story: "It fell in 1972 and still lies there."},
			{ID: "Q9", Visit: true, Group: "see", Unusual: 5, Hook: "Made up", Story: "Not asked for."},
		})
		_ = json.NewEncoder(w).Encode(map[string]any{"candidates": []any{map[string]any{"content": map[string]any{"parts": []any{map[string]any{"text": string(answer)}}}}}})
	})

	st := &memStore{places: map[string]model.CatalogPlace{}}
	im := New(st, memFiles{}, "https://api.example", slog.New(slog.DiscardHandler))
	im.Overpass = []string{srv.URL + "/osm"}
	im.Wikidata, im.Wikipedia, im.Commons = srv.URL+"/wikidata", srv.URL+"/wikipedia", srv.URL+"/commons"
	im.Gemini = &vertex.Client{Project: "p", Location: "l", BaseURL: srv.URL, Tokens: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "t"})}
	hanoi, _ := cities.ByID("hanoi")
	run := func() {
		t.Helper()
		if _, err := im.places(context.Background(), hanoi); err != nil {
			t.Fatal(err)
		}
	}
	run()
	if len(st.places) != 2 || st.places["osm-n1"].Story != nil || st.places["osm-n1"].Name["en"] != "Lake" || st.places["osm-n1"].Articles != 2 {
		t.Errorf("a story with a made-up year must go, the place must stay: %+v", st.places)
	}
	wreck := st.places["wd-Q2"]
	if wreck.Story == nil || wreck.Story.Hook != "A bomber in a pond" || wreck.Story.Unusual != 5 || wreck.Story.URL != "https://en.wikipedia.org/wiki/Wreck" ||
		wreck.Provenance["story"].Licence != licenceWikipedia || len(wreck.Photos) != 1 || wreck.Lat != 21.04 || wreck.DisplayName("en") != "The wreck" {
		t.Errorf("%+v %+v", wreck, wreck.Story)
	}
	st.places["osm-n1"] = func() model.CatalogPlace { p := st.places["osm-n1"]; p.Story = wreck.Story; return p }() // of another article
	asked = 0
	run()
	if asked != 1 || st.places["wd-Q2"].Story == nil {
		t.Errorf("asked %d times; the wreck's story must be kept, the lake asked for again", asked)
	}
	long += "It was demolished in 2025."
	gone = true
	run()
	if _, ok := st.places["wd-Q2"]; ok || len(st.places) != 1 {
		t.Errorf("a place that is gone must go: %+v", st.places)
	}
	asked = 0
	run()
	if asked != 1 { // for the lake, whose story is refused
		t.Errorf("asked %d times; an article that was turned down is not read again", asked)
	}
	kept := st.places["osm-n1"]
	kept.Story = &model.PlaceStory{Hook: "Old", URL: "https://en.wikipedia.org/wiki/Lake", Revision: 6}
	st.places["osm-n1"] = kept
	run()
	if s := st.places["osm-n1"].Story; s == nil || s.Hook != "Old" {
		t.Errorf("the lake's article changed and no new story held up, so the old one stays: %+v", s)
	}
	goneArticles = append(goneArticles, "Lake")
	defer func() { goneArticles = goneArticles[:len(goneArticles)-1] }()
	run()
	if len(st.places) != 0 {
		t.Errorf("a place on the list of gone ones must go, also when OpenStreetMap has it: %+v", st.places)
	}

	// A new city shows its stories even while Wikimedia keeps the photos back.
	gone, st.places, st.noStories, im.SaveEarly, im.Commons = false, map[string]model.CatalogPlace{}, nil, true, srv.URL+"/nowhere"
	if _, err := im.places(context.Background(), hanoi); err == nil {
		t.Error("the photos cannot have worked")
	}
	if p := st.places["wd-Q2"]; p.Story == nil || len(p.Photos) > 0 {
		t.Errorf("stories were not saved before the photos: %+v", p)
	}
}
