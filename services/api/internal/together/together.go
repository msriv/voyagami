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
	"cmp"
	"compress/gzip"
	"crypto/sha256"
	_ "embed" // for the data
	"encoding/hex"
	"encoding/json"
	"io"
	"maps"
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
	named   []int            // how many places go with each
	photos  map[string]Photo // by Name
}

// Shipped answers from the data that comes with the program. It reads it when
// first asked, which takes a moment that a starting program should not wait for.
type Shipped struct{}

// Suggest is Guide.Suggest.
func (Shipped) Suggest(picked []Pick, gaps []Gap) []Place {
	g, err := Load()
	if err != nil {
		return nil // a test reads the data, so this cannot happen in a build that passed
	}
	return g.Suggest(picked, gaps)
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
	g := &Guide{places: d.Places, byName: map[string][]int{}, byPlain: map[string][]int{}, photos: map[string]Photo{}, named: make([]int, len(d.Places))}
	for i, p := range d.Places {
		for _, j := range p.With {
			g.named[j]++
		}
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

	suggested = 15
	fillers   = 6    // places for empty days, before the others
	legKm     = 1500 // nobody stops on the way of a longer leg, which is a flight
	detourKm  = 80   // a place this far off is still near, or on the way
	detourOf  = 0.25 // of the leg, for a long one
	hereKm    = 15   // closer than this is the place itself
	wellKnown = 40   // a place that this many others go with is as good as half the best
)

// Pick is a place on the trip. A country has no position.
type Pick struct {
	Name, Country string
	Lat, Lng      float64
}

// Gap is where the plan is before and after days that have nothing planned.
type Gap struct{ From, To bestorder.Point }

// Suggest lists places for a trip that has these already, best first. With one,
// it is what people visit on the same trip. With more, the near ones and the
// ones on the way move up, most of all where the plan has empty days.
func (g *Guide) Suggest(picked []Pick, gaps []Gap) []Place {
	scores := map[int]float64{}
	taken := map[int]bool{}
	countries := map[string]bool{}
	var at []bestorder.Point
	for _, p := range picked {
		names := []string{p.Name}
		if c, ok := cities.Named(p.Name, p.Country); ok {
			names = append([]string{p.Name, c.Name}, c.Aliases...)
			p.Lat, p.Lng = c.Lat, c.Lng
		}
		i := g.find(names, p.Country, bestorder.Point{Lat: p.Lat, Lng: p.Lng})
		countries[p.Country] = true
		if p.Lat != 0 || p.Lng != 0 {
			at = append(at, bestorder.Point{Lat: p.Lat, Lng: p.Lng})
		}
		if i < 0 {
			continue
		}
		if sameName(names, g.places[i]) {
			taken[i] = true
		}
		for rank, j := range g.places[i].With {
			scores[j] += 1 / float64(rank+2)
		}
	}
	legs := make([]Gap, 0, len(at))
	for i := 1; i < len(at); i++ {
		legs = append(legs, Gap{at[i-1], at[i]})
	}
	if len(legs)+len(gaps) > 0 {
		for j := range scores {
			scores[j] *= 0.5 + g.along(j, append(slices.Clone(legs), gaps...))
		}
		for j, p := range g.places {
			if g.named[j] == 0 || !countries[p.Country] {
				continue
			}
			known := float64(g.named[j]) / float64(g.named[j]+wellKnown)
			scores[j] += known * (0.5*g.along(j, legs) + g.along(j, gaps))
		}
	}
	order := slices.Collect(maps.Keys(scores))
	slices.SortFunc(order, func(a, b int) int { return cmp.Or(cmp.Compare(scores[b], scores[a]), cmp.Compare(a, b)) })
	order = g.fair(order, countries, gaps)
	var out []Place
	for _, j := range order {
		n := g.places[j]
		if taken[j] || scores[j] == 0 || len(out) == suggested {
			continue
		}
		p := Place{Name: plain(n.Title), Country: n.Country, Lat: n.Lat, Lng: n.Lng, Photo: n.Photo}
		if c, ok := cities.Named(p.Name, p.Country); ok {
			p = Place{Name: c.Name, Country: c.CountryCode, Lat: c.Lat, Lng: c.Lng}
		}
		known := slices.ContainsFunc(picked, func(o Pick) bool { return o.Country == p.Country && fold.Same(o.Name, p.Name) }) ||
			slices.ContainsFunc(out, func(o Place) bool { return o.Country == p.Country && o.Name == p.Name })
		if !known {
			out = append(out, p)
		}
	}
	return out
}

// fair puts what fills empty days first, then the best of every country of the
// trip in turn, so that no country counts as the main one.
func (g *Guide) fair(order []int, countries map[string]bool, gaps []Gap) []int {
	var first, rest []int
	turn, turns := map[string]int{}, map[int]int{}
	for _, i := range order {
		if len(first) < fillers && g.along(i, gaps) >= 0.5 {
			first = append(first, i)
			continue
		}
		c := g.places[i].Country
		if !countries[c] {
			c = "" // across the border of a small country
		}
		turns[i] = turn[c]
		turn[c]++
		rest = append(rest, i)
	}
	slices.SortStableFunc(rest, func(a, b int) int { return turns[a] - turns[b] })
	return append(first, rest...)
}

// along says how well a place fits into the best of some legs: 1 on the way,
// 0 too far off it or where the leg begins or ends anyway.
func (g *Guide) along(i int, legs []Gap) float64 {
	x := bestorder.Point{Lat: g.places[i].Lat, Lng: g.places[i].Lng}
	best := 0.0
	for _, l := range legs {
		leg, a, b := bestorder.DistanceKm(l.From, l.To), bestorder.DistanceKm(l.From, x), bestorder.DistanceKm(x, l.To)
		if min(a, b) < hereKm {
			continue
		}
		off := a + b - leg
		if leg > legKm {
			off = 2 * min(a, b) // near one of its ends
			leg = 0
		}
		best = max(best, 1-off/max(2*detourKm, detourOf*leg))
	}
	return best
}

func sameName(names []string, n Node) bool {
	return slices.ContainsFunc(names, func(s string) bool {
		return fold.Same(s, plain(n.Title)) || slices.ContainsFunc(n.Aliases, func(a string) bool { return fold.Same(s, a) })
	})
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
