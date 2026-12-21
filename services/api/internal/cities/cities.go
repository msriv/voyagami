// Package cities is the list of destinations we hold data for: where each one
// is, what to search around it, and which landmark its photo shows.
package cities

import "strings"

// City is one destination.
type City struct {
	ID          string
	Name        string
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
	{ID: "hanoi", Name: "Hanoi", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 21.0313, Lng: 105.8516, Radius: 7000, PhotoOf: "Hoàn Kiếm Lake"},
	{ID: "ha-long", Name: "Ha Long Bay", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 20.9500, Lng: 107.0700, Radius: 15000, PhotoOf: "Hạ Long Bay"},
	{ID: "ninh-binh", Name: "Ninh Binh", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 20.2506, Lng: 105.9180, Radius: 15000, PhotoOf: "Tràng An Scenic Landscape Complex"},
	{ID: "sapa", Name: "Sapa", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 22.3364, Lng: 103.8438, Radius: 12000, PhotoOf: "Sa Pa"},
	{ID: "hue", Name: "Hue", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 16.4637, Lng: 107.5909, Radius: 10000, PhotoOf: "Imperial City of Huế"},
	{ID: "da-nang", Name: "Da Nang", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 16.0600, Lng: 108.2230, Radius: 10000, PhotoOf: "Dragon Bridge (Da Nang)"},
	{ID: "hoi-an", Name: "Hoi An", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 15.8794, Lng: 108.3350, Radius: 6000, PhotoOf: "Hội An"},
	{ID: "ho-chi-minh-city", Name: "Ho Chi Minh City", CountryCode: "VN", Lang: "vi", TimeZone: "Asia/Ho_Chi_Minh", Lat: 10.7769, Lng: 106.7009, Radius: 7000, PhotoOf: "Ho Chi Minh City Hall"},
	{ID: "bengaluru", Name: "Bengaluru", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 12.9763, Lng: 77.5929, PhotoOf: "Vidhana Soudha"},
	{ID: "goa", Name: "Goa", CountryCode: "IN", TimeZone: "Asia/Kolkata", Lat: 15.4989, Lng: 73.8278, PhotoOf: "Palolem Beach"},
	{ID: "tokyo", Name: "Tokyo", CountryCode: "JP", TimeZone: "Asia/Tokyo", Lat: 35.6812, Lng: 139.7671, PhotoOf: "Sensō-ji"},
	{ID: "kyoto", Name: "Kyoto", CountryCode: "JP", TimeZone: "Asia/Tokyo", Lat: 35.0116, Lng: 135.7681, PhotoOf: "Kinkaku-ji"},
	{ID: "bali", Name: "Bali", CountryCode: "ID", TimeZone: "Asia/Makassar", Lat: -8.5069, Lng: 115.2625, PhotoOf: "Pura Ulun Danu Bratan"},
	{ID: "lisbon", Name: "Lisbon", CountryCode: "PT", TimeZone: "Europe/Lisbon", Lat: 38.7139, Lng: -9.1394, PhotoOf: "Belém Tower"},
	{ID: "paris", Name: "Paris", CountryCode: "FR", TimeZone: "Europe/Paris", Lat: 48.8566, Lng: 2.3522, PhotoOf: "Eiffel Tower"},
	{ID: "new-york", Name: "New York", CountryCode: "US", TimeZone: "America/New_York", Lat: 40.7580, Lng: -73.9855, PhotoOf: "Brooklyn Bridge"},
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

// ByID finds a city.
func ByID(id string) (City, bool) {
	for _, c := range All {
		if strings.EqualFold(c.ID, id) {
			return c, true
		}
	}
	return City{}, false
}
