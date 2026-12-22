// Package places searches for places by name: our own catalogue first, then
// OpenStreetMap through Photon. Only the pin the person picks is stored.
package places

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/fold"
	"github.com/msriv/voyagami/services/api/internal/model"
)

// Result is one match.
type Result struct {
	PlaceID  string            // set for a place in our catalogue
	Photo    *model.PlacePhoto // the one that stands for it, when our catalogue has one
	Name     string
	Address  string
	Lat, Lng float64
	Category string // one of the stop categories, or empty
	Kind     string // what Photon calls it: house, street, city, state and so on
	Value    string // what OpenStreetMap calls it, such as cafe or island. Only Photon gives it.
	// CountryCode is ISO 3166-1 alpha-2, empty when the source does not say.
	CountryCode string
	// OSMID is its OpenStreetMap ID, such as r1543125, and WidthKm how far it
	// stretches, corner to corner. Only Photon gives them.
	OSMID   string
	WidthKm float64
}

// Near biases results to a point. Nil means no bias.
type Near struct{ Lat, Lng float64 }

// Searcher looks up places by text.
type Searcher interface {
	Search(ctx context.Context, q string, near *Near) ([]Result, error)
}

// MaxResults is the most matches a searcher returns.
const MaxResults = 10

var httpClient = &http.Client{Timeout: 8 * time.Second}

func category(t string) string {
	switch {
	case strings.Contains(t, "restaurant"), strings.Contains(t, "cafe"), t == "bar", t == "pub", strings.Contains(t, "food"):
		return "food"
	case strings.Contains(t, "hotel"), strings.Contains(t, "lodging"), strings.Contains(t, "hostel"), t == "guest_house":
		return "stay"
	case strings.Contains(t, "museum"), strings.Contains(t, "tourist"), strings.Contains(t, "temple"), strings.Contains(t, "park"),
		t == "attraction", t == "viewpoint", t == "gallery", t == "monument", t == "place_of_worship":
		return "sights"
	case strings.Contains(t, "store"), strings.Contains(t, "shopping"), strings.Contains(t, "market"), t == "mall":
		return "shopping"
	case strings.Contains(t, "station"), strings.Contains(t, "airport"):
		return "transport"
	}
	return ""
}

// Photon searches OpenStreetMap by name and is made for search as you type.
//
// shortcut: photon.komoot.io is free for reasonable use and promises nothing;
// run our own and set PHOTON_URL before launch.
type Photon struct {
	URL string // empty means the public server
}

// photonPool is how many matches to ask Photon for. It is more than we show,
// because its first ten can all be streets.
const photonPool = 40

// Search implements Searcher.
func (p Photon) Search(ctx context.Context, q string, near *Near) ([]Result, error) {
	return p.get(ctx, q, near)
}

// get calls Photon. Layers such as "city" keep to that kind of place.
func (p Photon) get(ctx context.Context, q string, near *Near, layers ...string) ([]Result, error) {
	u := p.URL
	if u == "" {
		u = "https://photon.komoot.io/api/"
	}
	v := url.Values{"q": {q}, "limit": {strconv.Itoa(photonPool)}, "lang": {"en"}}
	if len(layers) > 0 {
		v["layer"] = layers
	}
	if near != nil {
		v.Set("lat", strconv.FormatFloat(near.Lat, 'f', 4, 64))
		v.Set("lon", strconv.FormatFloat(near.Lng, 'f', 4, 64))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u+"?"+v.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "place-search/0.1 (Go net/http)")
	res, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("places: photon answered %d", res.StatusCode)
	}
	var out struct {
		Features []struct {
			Geometry struct {
				Coordinates [2]float64 // lng, lat
			}
			Properties struct {
				Name, HouseNumber, Street, District, City, State, Country, CountryCode, Type string
				OSMValue                                                                     string    `json:"osm_value"`
				OSMType                                                                      string    `json:"osm_type"`
				OSMID                                                                        int64     `json:"osm_id"`
				Extent                                                                       []float64 // west, north, east, south
			}
		}
	}
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		return nil, err
	}
	var rs []Result
	for _, f := range out.Features {
		pr := f.Properties
		street := strings.TrimSpace(pr.HouseNumber + " " + pr.Street)
		name := pr.Name
		if name == "" { // a plain address
			name = street
		}
		if name == "" {
			continue
		}
		var parts []string
		for _, s := range []string{street, pr.District, pr.City, pr.State, pr.Country} {
			if s != "" && s != name && !slices.Contains(parts, s) {
				parts = append(parts, s)
			}
		}
		r := Result{Name: name, Address: strings.Join(parts, ", "), Lat: f.Geometry.Coordinates[1], Lng: f.Geometry.Coordinates[0], Category: category(pr.OSMValue), Kind: pr.Type, Value: pr.OSMValue, CountryCode: strings.ToUpper(pr.CountryCode)}
		if pr.OSMID != 0 {
			r.OSMID = strings.ToLower(pr.OSMType) + strconv.FormatInt(pr.OSMID, 10)
		}
		if e := pr.Extent; len(e) == 4 {
			r.WidthKm = bestorder.DistanceKm(bestorder.Point{Lat: e[1], Lng: e[0]}, bestorder.Point{Lat: e[3], Lng: e[2]})
		}
		rs = append(rs, r)
	}
	return rs, nil
}

// OwnFirst searches our own catalogue, then fills up with another searcher. The
// best match comes first, and ours before the other's when they match as well.
type OwnFirst struct{ Own, Rest Searcher }

// enoughOwn is how many of our own matches make asking the other searcher pointless.
const enoughOwn = 5

// Search implements Searcher. It fails only when it has nothing to show and a
// searcher failed.
func (o OwnFirst) Search(ctx context.Context, q string, near *Near) ([]Result, error) {
	found, ownErr := o.Own.Search(ctx, q, near)
	if len(found) >= enoughOwn {
		return found, nil
	}
	rest, restErr := o.Rest.Search(ctx, q, near)
	for _, r := range rest {
		// The same place from both sources: same name, within about 200 m.
		if !slices.ContainsFunc(found, func(f Result) bool {
			return strings.EqualFold(f.Name, r.Name) && math.Abs(f.Lat-r.Lat) < 0.002 && math.Abs(f.Lng-r.Lng) < 0.002
		}) {
			found = append(found, r)
		}
	}
	if len(found) == 0 {
		return nil, errors.Join(ownErr, restErr)
	}
	words := fold.Words(q)
	slices.SortStableFunc(found, func(a, b Result) int { return rank(words, a) - rank(words, b) })
	return found, nil
}

// rank is lower for a better match: the city or region that was typed, then a
// name that holds what was typed as it is, then one with every word of it, then
// the rest. A street comes after every place.
func rank(words []string, r Result) int {
	have := fold.Words(r.Name)
	n := 3
	switch {
	case slices.Equal(have, words) && slices.Contains([]string{"city", "county", "state", "country"}, r.Kind):
		n = 0
	case strings.Contains(" "+strings.Join(have, " ")+" ", " "+strings.Join(words, " ")+" "):
		n = 1
	case !slices.ContainsFunc(words, func(w string) bool { return !slices.Contains(have, w) }):
		n = 2
	}
	if r.Kind == "street" {
		n += 4
	}
	return n
}
