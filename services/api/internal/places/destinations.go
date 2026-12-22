package places

import (
	"context"
	"slices"
	"strings"
	"sync"

	"github.com/ringsaturn/tzf"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
	"golang.org/x/text/language/display"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/fold"
)

// Destination is a city, region, island or country a trip can go to.
type Destination struct {
	Name          string
	Area          string // what it is part of, such as "Bali, Indonesia"
	CountryCode   string
	TimeZone      string
	LocalCurrency string // empty when we are not sure
	// SeveralZones marks a country with more than one time zone, where TimeZone
	// is only the one at its middle.
	SeveralZones bool
	// Lat and Lng are its middle, both zero for a country, whose middle is
	// rarely where anyone goes.
	Lat, Lng float64
}

// DestinationSearcher looks up where a trip can go by name.
type DestinationSearcher interface {
	SearchDestinations(ctx context.Context, q string) ([]Destination, error)
}

// areaLayers are the Photon layers that can hold a destination. "other" is
// where islands and bays are, among much else.
var areaLayers = []string{"city", "county", "state", "country", "other"}

// areaValues are the things in "other" that people travel to.
var areaValues = []string{"island", "archipelago", "region", "bay", "national_park"}

// SearchDestinations implements DestinationSearcher: the cities we have photos
// of first, then the world from Photon.
func (p Photon) SearchDestinations(ctx context.Context, q string) ([]Destination, error) {
	var found []Destination
	seen := map[string]bool{}
	key := func(name, country string) string { return country + strings.Join(fold.Words(name), "") }
	typed := strings.Join(fold.Words(q), " ")
	for _, c := range cities.All {
		names := append([]string{c.Name}, c.Aliases...)
		if typed == "" || !slices.ContainsFunc(names, func(n string) bool { return strings.HasPrefix(strings.Join(fold.Words(n), " "), typed) }) {
			continue
		}
		for _, n := range names {
			seen[key(n, c.CountryCode)] = true
		}
		found = append(found, Destination{Name: c.Name, Area: CountryName(c.CountryCode), CountryCode: c.CountryCode, TimeZone: c.TimeZone, LocalCurrency: CurrencyOf(c.CountryCode), Lat: c.Lat, Lng: c.Lng})
	}
	rest, err := p.get(ctx, q, nil, areaLayers...)
	if err != nil {
		if len(found) > 0 {
			return found, nil
		}
		return nil, err
	}
	for _, r := range rest {
		if !isArea(r) {
			continue
		}
		k := key(r.Name, r.CountryCode)
		if r.CountryCode == "" || seen[k] {
			continue
		}
		zone, err := ZoneAt(r.CountryCode, r.Lat, r.Lng)
		if err != nil {
			return nil, err
		}
		if zone == "" {
			continue // better no match than plans at the wrong time
		}
		seen[k] = true
		d := Destination{
			Name: r.Name, Area: r.Address, CountryCode: r.CountryCode, TimeZone: zone, LocalCurrency: CurrencyOf(r.CountryCode),
			SeveralZones: r.Kind == "country" && slices.Contains(severalZones, r.CountryCode),
		}
		if r.Kind != "country" {
			d.Lat, d.Lng = r.Lat, r.Lng
		}
		found = append(found, d)
	}
	return found, nil
}

func isArea(r Result) bool { return r.Kind != "other" || slices.Contains(areaValues, r.Value) }

const (
	// tooWideKm is where a region stops being one area to walk around in. Its
	// middle could be a forest, so we wait for the trip to name a town.
	tooWideKm              = 60
	cityRadius, wideRadius = 8000, 15000 // metres
	samePlaceKm            = 50
)

// FindCity says which city or small area a trip's destination is, for loading
// its places. The name, position and size come from us or from OpenStreetMap,
// never from the caller, because everyone sees the places that are loaded. ok
// is false for a country, a wide region and anything we cannot find.
func (p Photon) FindCity(ctx context.Context, name, country string, lat, lng float64) (city cities.City, ok bool, err error) {
	if c, known := cities.Named(name, country); known {
		c.Radius, c.Lang = max(c.Radius, cityRadius), cities.LocalLang(country)
		return c, true, nil
	}
	pin := bestorder.Point{Lat: lat, Lng: lng}
	var near *Near
	if pin != (bestorder.Point{}) {
		near = &Near{Lat: lat, Lng: lng}
	}
	found, err := p.get(ctx, name, near, areaLayers...)
	if err != nil {
		return cities.City{}, false, err
	}
	typed := strings.Join(fold.Words(name), " ")
	for _, r := range found {
		if r.Kind == "country" || !isArea(r) || r.CountryCode != country || r.OSMID == "" || strings.Join(fold.Words(r.Name), " ") != typed ||
			(near != nil && bestorder.DistanceKm(pin, bestorder.Point{Lat: r.Lat, Lng: r.Lng}) > samePlaceKm) {
			continue
		}
		if r.Kind != "city" && r.WidthKm > tooWideKm {
			continue
		}
		zone, err := ZoneAt(r.CountryCode, r.Lat, r.Lng)
		if err != nil {
			return cities.City{}, false, err
		}
		radius := float64(cityRadius)
		if r.Kind != "city" {
			radius = min(max(r.WidthKm*1000/2, cityRadius), wideRadius)
		}
		return cities.City{
			ID: "osm-" + r.OSMID, Name: r.Name, CountryCode: country, Lang: cities.LocalLang(country), TimeZone: zone,
			Lat: r.Lat, Lng: r.Lng, Radius: radius,
		}, true, nil
	}
	return cities.City{}, false, nil
}

// severalZones are the countries whose clocks do not all show the same time.
var severalZones = []string{"AU", "BR", "CA", "CD", "CL", "EC", "ES", "FM", "GL", "ID", "KI", "MN", "MX", "NZ", "PF", "PG", "PT", "RU", "UM", "US"}

var zones = sync.OnceValues(tzf.NewDefaultFinder)

// ZoneAt is the IANA time zone at a place, or empty when it is out at sea. The
// middle of an island group can be water, so it also looks around.
func ZoneAt(country string, lat, lng float64) (string, error) {
	if country == "VN" {
		return "Asia/Ho_Chi_Minh", nil // the data files the north under Bangkok, which has the same time
	}
	f, err := zones()
	if err != nil {
		return "", err
	}
	for _, d := range []float64{0, 0.1, 0.3, 0.6, 1} {
		for _, at := range [][2]float64{{0, d}, {d, 0}, {0, -d}, {-d, 0}} {
			if z := f.GetTimezoneName(lng+at[0], lat+at[1]); z != "" && !strings.HasPrefix(z, "Etc/") {
				return z, nil
			}
		}
	}
	return "", nil
}

// newerMoney corrects currencies that changed after the data in x/text.
var newerMoney = map[string]string{"BG": "EUR", "HR": "EUR", "MR": "MRU", "SL": "SLE", "ST": "STN", "VE": "VES", "CW": "XCG", "SX": "XCG"}

// CurrencyOf is the money a country uses, or empty when we are not sure.
func CurrencyOf(country string) string {
	if c, ok := newerMoney[country]; ok {
		return c
	}
	r, err := language.ParseRegion(country)
	if err != nil {
		return ""
	}
	u, ok := currency.FromRegion(r)
	if !ok {
		return ""
	}
	return u.String()
}

// CountryName is a country's English name, or empty for an unknown code.
func CountryName(code string) string {
	r, err := language.ParseRegion(code)
	if err != nil {
		return ""
	}
	return display.English.Regions().Name(r)
}
