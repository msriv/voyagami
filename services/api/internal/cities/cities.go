// Package cities is the list of destinations we hold data for: where each one
// is, what to search around it, and which landmark its photo shows.
package cities

import (
	"slices"
	"strings"

	"golang.org/x/text/language"
	"golang.org/x/text/language/display"

	"github.com/msriv/voyagami/services/api/internal/fold"
)

// City is one destination.
type City struct {
	ID          string
	Name        string
	Aliases     []string // other names people type
	CountryCode string
	Lang        string // local language of place names in OpenStreetMap
	TimeZone    string
	Lat, Lng    float64
	// Radius is how far the places import looks, in metres. Zero means the
	// city only has a photo and no places yet.
	Radius float64
	// PhotoOf is the English Wikipedia article whose lead photo stands for the city.
	PhotoOf string
}

// All lists every city, in the order Explore shows them. Places cover Vietnam
// only until P1 (VOY-43); the rest are photo-only.
var All = []City{
	{ID: "hanoi", Name: "Hanoi", Aliases: []string{"Ha Noi"}, CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 21.0313, Lng: 105.8516, Radius: 7000, PhotoOf: "Hoàn Kiếm Lake"},
	{ID: "ha-long", Name: "Ha Long Bay", Aliases: []string{"Ha Long", "Halong"}, CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 20.9500, Lng: 107.0700, Radius: 15000, PhotoOf: "Hạ Long Bay"},
	{ID: "ninh-binh", Name: "Ninh Binh", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 20.2506, Lng: 105.9180, Radius: 15000, PhotoOf: "Tràng An Scenic Landscape Complex"},
	{ID: "sapa", Name: "Sapa", Aliases: []string{"Sa Pa"}, CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 22.3364, Lng: 103.8438, Radius: 12000, PhotoOf: "Sa Pa"},
	{ID: "hue", Name: "Hue", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 16.4637, Lng: 107.5909, Radius: 10000, PhotoOf: "Imperial City of Huế"},
	{ID: "da-nang", Name: "Da Nang", Aliases: []string{"Danang"}, CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 16.0600, Lng: 108.2230, Radius: 10000, PhotoOf: "Dragon Bridge (Da Nang)"},
	{ID: "hoi-an", Name: "Hoi An", Aliases: []string{"Hoian"}, CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 15.8794, Lng: 108.3350, Radius: 6000, PhotoOf: "Japanese Bridge"},
	{ID: "ho-chi-minh-city", Name: "Ho Chi Minh City", Aliases: []string{"Ho Chi Minh", "Saigon", "HCMC"}, CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 10.7769, Lng: 106.7009, Radius: 7000, PhotoOf: "Ho Chi Minh City Hall"},
	{ID: "bengaluru", Name: "Bengaluru", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 12.9763, Lng: 77.5929, PhotoOf: "Vidhana Soudha"},
	{ID: "goa", Name: "Goa", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 15.4989, Lng: 73.8278, PhotoOf: "Palolem Beach"},
	{ID: "coorg", Name: "Coorg", Aliases: []string{"Kodagu", "Madikeri"}, CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 12.4244, Lng: 75.7382, PhotoOf: "Abbey Falls"},
	{ID: "gokarna", Name: "Gokarna", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 14.5479, Lng: 74.3188, PhotoOf: "Gokarna, Karnataka"},
	{ID: "wayanad", Name: "Wayanad", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 11.6854, Lng: 76.1320, PhotoOf: "Chembra Peak"},
	{ID: "pondicherry", Name: "Pondicherry", Aliases: []string{"Puducherry"}, CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 11.9340, Lng: 79.8306, PhotoOf: "Promenade Beach"},
	{ID: "hampi", Name: "Hampi", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 15.3350, Lng: 76.4600, PhotoOf: "Virupaksha Temple, Hampi"},
	{ID: "munnar", Name: "Munnar", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 10.0889, Lng: 77.0595, PhotoOf: "Eravikulam National Park"},
	{ID: "jaipur", Name: "Jaipur", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 26.9124, Lng: 75.7873, PhotoOf: "Hawa Mahal"},
	{ID: "udaipur", Name: "Udaipur", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 24.5760, Lng: 73.6800, PhotoOf: "Lake Pichola"},
	{ID: "varanasi", Name: "Varanasi", Aliases: []string{"Banaras", "Kashi"}, CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 25.3109, Lng: 83.0107, PhotoOf: "Dashashwamedh Ghat"},
	{ID: "leh", Name: "Leh", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 34.1642, Lng: 77.5848, PhotoOf: "Leh Palace"},
	{ID: "tokyo", Name: "Tokyo", CountryCode: "JP", TimeZone: "Asia/Tokyo", Lat: 35.6812, Lng: 139.7671, PhotoOf: "Sensō-ji"},
	{ID: "kyoto", Name: "Kyoto", CountryCode: "JP", TimeZone: "Asia/Tokyo", Lat: 35.0116, Lng: 135.7681, PhotoOf: "Kinkaku-ji"},
	{ID: "bali", Name: "Bali", CountryCode: "ID", TimeZone: "Asia/Makassar", Lat: -8.5069, Lng: 115.2625, PhotoOf: "Pura Ulun Danu Bratan"},
	{ID: "lisbon", Name: "Lisbon", CountryCode: "PT", TimeZone: "Europe/Lisbon", Lat: 38.7139, Lng: -9.1394, PhotoOf: "Belém Tower"},
	{ID: "paris", Name: "Paris", CountryCode: "FR", TimeZone: "Europe/Paris", Lat: 48.8566, Lng: 2.3522, PhotoOf: "Eiffel Tower"},
	{ID: "new-york", Name: "New York", Aliases: []string{"New York City", "NYC"}, CountryCode: "US", TimeZone: "America/New_York", Lat: 40.7580, Lng: -73.9855, PhotoOf: "Brooklyn Bridge"},
}

// WithPlaces lists the cities whose places we import.
func WithPlaces() []City {
	var out []City
	for _, c := range All {
		if c.Radius > 0 {
			out = append(out, c)
		}
	}
	return out
}

// Mentioned lists the cities with places that a text names.
func Mentioned(text string) []City {
	words := " " + strings.Join(fold.Words(text), " ") + " "
	var out []City
	for _, c := range WithPlaces() {
		for _, n := range append([]string{c.Name}, c.Aliases...) {
			if strings.Contains(words, " "+strings.Join(fold.Words(n), " ")+" ") {
				out = append(out, c)
				break
			}
		}
	}
	return out
}

// In lists the cities with places that a destination stands for: itself, or
// all of them when the destination is a whole country such as "Vietnam".
func In(name, countryCode string) []City {
	var out []City
	r, err := language.ParseRegion(countryCode)
	if err == nil && strings.EqualFold(strings.TrimSpace(name), display.English.Regions().Name(r)) {
		for _, c := range WithPlaces() {
			if c.CountryCode == r.String() {
				out = append(out, c)
			}
		}
		return out
	}
	return Mentioned(name)
}

// Named finds a city by its exact name or alias, whether we hold its places or not.
func Named(name, countryCode string) (City, bool) {
	typed := strings.Join(fold.Words(name), " ")
	for _, c := range All {
		for _, n := range append([]string{c.Name}, c.Aliases...) {
			if typed != "" && c.CountryCode == countryCode && strings.Join(fold.Words(n), " ") == typed {
				return c, true
			}
		}
	}
	return City{}, false
}

// LocalLang is the language of place names in a country, and "en" where
// English is what the signs and the maps use.
func LocalLang(countryCode string) string {
	r, err := language.ParseRegion(countryCode)
	if err != nil || slices.Contains([]string{"IN", "PH"}, countryCode) {
		return "en"
	}
	tag, err := language.Compose(r)
	if err != nil {
		return "en"
	}
	base, _ := tag.Base()
	return base.String()
}

// ByID finds a city.
func ByID(id string) (City, bool) {
	for _, c := range All {
		if strings.EqualFold(c.ID, id) {
			return c, true
		}
	}
	return City{}, false
}
