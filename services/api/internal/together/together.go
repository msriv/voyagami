// Package together knows which places people visit on the same trip.
//
// The data is worked out from Wikivoyage, the free travel guide (CC BY-SA 4.0):
// two places belong together when the same articles speak of both, above all
// when one says to go to the other next. It is built ahead of time by
// cmd/together-build, because Wikimedia slows down clients that ask while
// somebody waits. How to refresh it is in docs/places-import.md.
package together

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	_ "embed" // for the data
	"encoding/hex"
	"encoding/json"
	"io"
	"slices"
	"strings"
	"sync"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/fold"
)

// Photo is an openly licensed photo on Wikimedia Commons.
type Photo struct {
	Thumb   string `json:"u"` // the picture, 960 px wide at most
	Author  string `json:"a"`
	Licence string `json:"l"`
}

// Name is what the photo is called at /v1/photos.
func (p Photo) Name() string {
	sum := sha256.Sum256([]byte(p.Thumb))
	return hex.EncodeToString(sum[:12]) + ".jpg"
}

// Page is where Commons describes the photo.
func (p Photo) Page() string {
	parts := strings.Split(p.Thumb, "/")
	file := parts[len(parts)-1]
	if strings.Contains(p.Thumb, "/thumb/") {
		file = parts[len(parts)-2]
	}
	return "https://commons.wikimedia.org/wiki/File:" + file
}

// Node is one place of the data.
type Node struct {
	Title     string   `json:"t"`
	Aliases   []string `json:"o,omitempty"`
	Country   string   `json:"c"`
	Lat       float64  `json:"y,omitempty"`
	Lng       float64  `json:"x,omitempty"`
	IsCountry bool     `json:"n,omitempty"`
	With      []int    `json:"w,omitempty"` // other places, best first
	Photo     *Photo   `json:"p,omitempty"`
}

// Data is everything the build found.
type Data struct{ Places []Node }

// Write stores the data the way Load reads it.
func (d *Data) Write(w io.Writer) error {
	z, err := gzip.NewWriterLevel(w, gzip.BestCompression)
	if err != nil {
		return err
	}
	if err := json.NewEncoder(z).Encode(d.Places); err != nil {
		return err
	}
	return z.Close()
}

//go:embed together.json.gz
var packed []byte

// Guide answers from the data.
type Guide struct {
	places  []Node
	byName  map[string][]int // country and folded name to places
	byPlain map[string][]int // the same for titles with brackets, such as "New York (state)"
	photos  map[string]Photo // by Name
}

// Shipped answers from the data that comes with the program. It reads it when
// first asked, which takes a moment that a starting program should not wait for.
type Shipped struct{}

// With is Guide.With.
func (Shipped) With(name, country string, lat, lng float64) []Place {
	g, err := Load()
	if err != nil {
		return nil // a test reads the data, so this cannot happen in a build that passed
	}
	return g.With(name, country, lat, lng)
}

// Photo is Guide.Photo.
func (Shipped) Photo(name string) (Photo, bool) {
	g, err := Load()
	if err != nil {
		return Photo{}, false
	}
	return g.Photo(name)
}

// Load reads the data that comes with the program. It does so once.
var Load = sync.OnceValues(func() (*Guide, error) {
	z, err := gzip.NewReader(bytes.NewReader(packed))
	if err != nil {
		return nil, err
	}
	var d Data
	if err := json.NewDecoder(z).Decode(&d.Places); err != nil {
		return nil, err
	}
	return newGuide(d), nil
})

func newGuide(d Data) *Guide {
	g := &Guide{places: d.Places, byName: map[string][]int{}, byPlain: map[string][]int{}, photos: map[string]Photo{}}
	for i, p := range d.Places {
		if short := plain(p.Title); short != p.Title {
			k := key(short, p.Country)
			g.byPlain[k] = append(g.byPlain[k], i)
		}
		for _, n := range append([]string{p.Title}, p.Aliases...) {
			if k := key(n, p.Country); !slices.Contains(g.byName[k], i) {
				g.byName[k] = append(g.byName[k], i)
			}
		}
		if p.Photo != nil {
			g.photos[p.Photo.Name()] = *p.Photo
		}
	}
	return g
}

func key(name, country string) string { return country + strings.Join(fold.Words(name), " ") }

// plain drops what tells two articles apart, as in "Hokuto (Hokkaido)".
func plain(title string) string {
	name, _, _ := strings.Cut(title, " (")
	return name
}

// Photo finds a photo by its name at /v1/photos.
func (g *Guide) Photo(name string) (Photo, bool) {
	p, ok := g.photos[name]
	return p, ok
}

// Place is a place that goes well with another on one trip. A city of our own
// list has no photo here, because the app already holds that one.
type Place struct {
	Name, Country string
	Lat, Lng      float64
	Photo         *Photo
}

const (
	sameKm = 400 // a region's middle can be this far from where a map puts it
	nearKm = 60  // a village without an article is visited like the town near it
)

// With lists places that go well with a destination, best first. Without a
// position it is taken for a country, unless it is one of our own cities.
func (g *Guide) With(name, country string, lat, lng float64) []Place {
	names := []string{name}
	if c, ok := cities.Named(name, country); ok {
		names = append([]string{name, c.Name}, c.Aliases...)
		lat, lng = c.Lat, c.Lng
	}
	i := g.find(names, country, bestorder.Point{Lat: lat, Lng: lng})
	if i < 0 {
		return nil
	}
	var out []Place
	for _, j := range g.places[i].With {
		n := g.places[j]
		p := Place{Name: plain(n.Title), Country: n.Country, Lat: n.Lat, Lng: n.Lng, Photo: n.Photo}
		if c, ok := cities.Named(p.Name, p.Country); ok {
			p = Place{Name: c.Name, Country: c.CountryCode, Lat: c.Lat, Lng: c.Lng}
		}
		same := func(o Place) bool { return o.Country == p.Country && o.Name == p.Name }
		if !same(Place{Name: names[min(1, len(names)-1)], Country: country}) && !slices.ContainsFunc(out, same) {
			out = append(out, p)
		}
	}
	return out
}

// find is the place meant, or -1.
func (g *Guide) find(names []string, country string, at bestorder.Point) int {
	known := at != bestorder.Point{}
	best, bestKm := -1, float64(sameKm)
	for _, index := range []map[string][]int{g.byName, g.byPlain} {
		for _, n := range names {
			for _, i := range index[key(n, country)] {
				p := g.places[i]
				if !known {
					if best < 0 || p.IsCountry {
						best = i
					}
					continue
				}
				km := bestorder.DistanceKm(at, bestorder.Point{Lat: p.Lat, Lng: p.Lng})
				if p.Lat == 0 && p.Lng == 0 {
					km = sameKm - 1 // a region without a position, when nothing else has the name
				}
				if km < bestKm {
					best, bestKm = i, km
				}
			}
			if best >= 0 {
				return best
			}
		}
	}
	bestKm = nearKm
	for i, p := range g.places {
		if p.Country != country {
			continue
		}
		if km := bestorder.DistanceKm(at, bestorder.Point{Lat: p.Lat, Lng: p.Lng}); known && !p.IsCountry && km < bestKm {
			best, bestKm = i, km
		}
	}
	if best >= 0 {
		return best
	}
	return slices.IndexFunc(g.places, func(p Node) bool { return p.IsCountry && p.Country == country })
}
