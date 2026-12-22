package together

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
)

func dumpOf(pages ...[2]string) string {
	var b strings.Builder
	b.WriteString("<mediawiki>")
	for _, p := range pages {
		redirect := ""
		if to, ok := strings.CutPrefix(p[1], "->"); ok {
			redirect = fmt.Sprintf(`<redirect title=%q/>`, to)
		}
		fmt.Fprintf(&b, `<page><title>%s</title><ns>0</ns>%s<revision><text>%s</text></revision></page>`, p[0], redirect, p[1])
	}
	b.WriteString("</mediawiki>")
	return b.String()
}

func city(lat, lng float64, parent, text string) string {
	return fmt.Sprintf("%s {{geo|%f|%f}} {{IsPartOf|%s}} {{usablecity}}", text, lat, lng, parent)
}

func build(t *testing.T) *Guide {
	t.Helper()
	d, err := Build(strings.NewReader(dumpOf(
		[2]string{"Japan", "{{guidecountry}}\n==Cities==\n* [[Tokyo]] near [[Kawasaki]]\n* {{marker|name=[[Kyoto]]}}\n==Other destinations==\n* [[Hokkaido]]\n"},
		[2]string{"Kanto", "{{IsPartOf|Japan}} {{outlineregion}}\n==Cities==\n* [[Tokyo]]\n* [[Hakone]]"},
		[2]string{"Hokkaido", "{{IsPartOf|Japan}} {{usableregion}} {{geo|43|142}}\n==Cities==\n* [[Sapporo]]"},
		[2]string{"Tokyo", city(35.68, 139.69, "Kanto", "Big.\n==Get in==\nTrains from [[Kawasaki]] and [[Sapporo]].\n==Go next==\n* [[Hakone]] and [[Korea]]\n{{routebox\n|majorl1=[[Kawasaki]]\n}}\n")},
		[2]string{"Tokyo/Shibuya", "{{guidedistrict}} {{geo|35.66|139.7}} {{IsPartOf|Tokyo}} [[Kyoto]]"},
		[2]string{"Hakone", city(35.23, 139.1, "Kanto", "Hot springs. [[Tokyo]]")},
		[2]string{"Kawasaki", city(35.5, 139.7, "Kanto", "")},
		[2]string{"Kyoto", city(35.0, 135.76, "Kansai", "Like [[Nara (Japan)|Nara]] and [[Tokyo]].")},
		[2]string{"Kansai", "{{IsPartOf|Japan}} {{outlineregion}}"},
		[2]string{"Nara (Japan)", city(34.68, 135.8, "Kansai", "See [[Kyoto]]")},
		[2]string{"Sapporo", city(43.06, 141.35, "Hokkaido", "")},
		[2]string{"Edo", "->Tokyo"},
		[2]string{"Singapore", city(1.35, 103.8, "Asia", "\n==Go next==\n* [[Malacca]]")},
		[2]string{"Malaysia", "{{usablecountry}}\n==Cities==\n* [[Malacca]]"},
		[2]string{"Malacca", city(2.19, 102.25, "Malaysia", "")},
	)), func(title string) string {
		return map[string]string{"Japan": "JP", "Singapore": "SG", "Malaysia": "MY"}[title]
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for i := range d.Places {
		if d.Places[i].Title == "Hakone" {
			d.Places[i].Photo = &Photo{Thumb: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Hakone_%281%29.jpg/960px-Hakone_%281%29.jpg", Author: "Aiko", Licence: "CC BY 4.0"}
		}
	}
	// Through the file and back.
	var file bytes.Buffer
	if err := d.Write(&file); err != nil {
		t.Fatal(err)
	}
	z, err := gzip.NewReader(&file)
	if err != nil {
		t.Fatal(err)
	}
	var back Data
	if err := json.NewDecoder(z).Decode(&back.Places); err != nil {
		t.Fatal(err)
	}
	return newGuide(back)
}

// with is what goes with one place.
func (g *Guide) with(name, country string, lat, lng float64) []Place {
	return g.Suggest([]Pick{{name, country, lat, lng}}, nil)
}

func names(ps []Place) []string {
	var out []string
	for _, p := range ps {
		out = append(out, p.Name)
	}
	return out
}

func TestWith(t *testing.T) {
	g := build(t)
	tokyo := names(g.with("Tokyo", "JP", 0, 0)) // one of our cities, so its position is known
	if len(tokyo) < 3 || !slices.Contains(tokyo[:2], "Hakone") || !slices.Contains(tokyo[:2], "Kyoto") {
		t.Errorf("Tokyo goes with %v, want Kyoto and Hakone before places only its trains pass", tokyo)
	}
	for _, not := range []string{"Tokyo", "Kanto", "Japan", "Malacca"} {
		if slices.Contains(tokyo, not) {
			t.Errorf("Tokyo goes with %s: %v", not, tokyo)
		}
	}
	japan := names(g.with("Japan", "JP", 0, 0))
	if len(japan) == 0 || !slices.Contains(japan, "Kyoto") || !slices.Contains(japan, "Hokkaido") || slices.Contains(japan, "Kansai") {
		t.Errorf("Japan holds %v", japan)
	}
	if got := names(g.with("Hokkaidō", "JP", 43.4, 142.9)); len(got) == 0 || got[0] != "Sapporo" {
		t.Errorf("Hokkaido: %v, want its own city first", got)
	}
	if got := names(g.with("Kyoto", "JP", 0, 0)); !slices.Contains(got, "Nara") {
		t.Errorf("Kyoto: %v, want Nara without its brackets", got)
	}
	if got := g.with("Singapore", "SG", 1.3, 103.8); len(got) != 1 || got[0].Name != "Malacca" || got[0].Country != "MY" {
		t.Errorf("Singapore: %v, want the place across the border", got)
	}
	if got := names(g.with("Ōwakudani", "JP", 35.24, 139.02)); !slices.Contains(got, "Tokyo") {
		t.Errorf("a place without an article: %v, want what goes with the town near it", got)
	}
	if got := names(g.with("Tokyo", "JP", 35.68, 139.69)); !slices.Equal(got, tokyo) {
		t.Errorf("with a position: %v", got)
	}
	if got := names(g.with("Nowhere", "JP", 26, 128)); !slices.Equal(got, japan) {
		t.Errorf("nothing near: %v, want the country's", got)
	}
	if got := g.with("Atlantis", "XX", 0, 0); got != nil {
		t.Errorf("no such country: %v", got)
	}
}

func TestSuggestForAWholeTrip(t *testing.T) {
	g, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	tokyo, hokkaido, hanoi := Pick{"Tokyo", "JP", 35.68, 139.69}, Pick{"Hokkaido", "JP", 43.4, 142.9}, Pick{Name: "Hanoi", Country: "VN"}
	at := func(lat, lng float64) bestorder.Point { return bestorder.Point{Lat: lat, Lng: lng} }

	way := names(g.Suggest([]Pick{tokyo, hokkaido}, nil))
	if !slices.Contains(way, "Sendai") || slices.Contains(way, "Hiroshima") {
		t.Errorf("Tokyo and Hokkaido: %v, want what is on the way and not the other end of Japan", way)
	}
	both := g.Suggest([]Pick{tokyo, hokkaido, hanoi}, nil)
	seen := map[string]int{}
	for _, p := range both[:6] {
		seen[p.Country]++
	}
	if seen["JP"] != 3 || seen["VN"] != 3 {
		t.Errorf("Japan and Vietnam: %v, want both countries alike", names(both))
	}
	for _, p := range both {
		if p.Name == "Tokyo" || p.Name == "Hokkaido" || p.Name == "Hanoi" || (p.Country != "JP" && p.Country != "VN") {
			t.Errorf("suggests %s, %s", p.Name, p.Country)
		}
	}
	// Two empty days between Hanoi and Hue come before everything else.
	empty := names(g.Suggest([]Pick{tokyo, hanoi}, []Gap{{at(21.03, 105.85), at(16.46, 107.59)}}))
	if len(empty) < 3 || !slices.Contains(empty[:3], "Ninh Binh") {
		t.Errorf("empty days in the north of Vietnam: %v", empty)
	}
	// Empty days at the end are filled near the last place.
	end := names(g.Suggest([]Pick{tokyo}, []Gap{{at(43.06, 141.35), at(43.06, 141.35)}}))
	if len(end) < 3 || !slices.Contains(end[:3], "Otaru") {
		t.Errorf("empty days in Sapporo: %v", end)
	}
	if got := g.Suggest(nil, nil); len(got) != 0 {
		t.Errorf("nothing picked: %v", names(got))
	}
}

func TestPhoto(t *testing.T) {
	g := build(t)
	for _, p := range g.with("Tokyo", "JP", 0, 0) {
		if p.Name != "Hakone" {
			continue
		}
		if p.Photo == nil || p.Photo.Page() != "https://commons.wikimedia.org/wiki/File:Hakone_%281%29.jpg" {
			t.Fatalf("photo: %+v", p.Photo)
		}
		if got, ok := g.Photo(p.Photo.Name()); !ok || got != *p.Photo {
			t.Errorf("not found by its name: %+v", got)
		}
	}
	if _, ok := g.Photo("0123.jpg"); ok {
		t.Error("found a photo nobody listed")
	}
}

func TestShippedData(t *testing.T) {
	g, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ name, country, want string }{{"Japan", "JP", "Kyoto"}, {"Tokyo", "JP", "Kyoto"}, {"Bengaluru", "IN", "Mysore"}, {"New York", "US", "Boston"}, {"Sapa", "VN", "Hanoi"}, {"Coorg", "IN", "Mysore"}} {
		if got := names(g.with(c.name, c.country, 0, 0)); !slices.Contains(got, c.want) {
			t.Errorf("%s goes with %v, want %s among them", c.name, got, c.want)
		}
	}
	if len(g.photos) < 5000 {
		t.Errorf("only %d photos", len(g.photos))
	}
}
