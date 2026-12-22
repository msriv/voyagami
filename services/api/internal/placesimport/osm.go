package placesimport

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/model"
)

const (
	sourceOSM  = "OpenStreetMap"
	licenceOSM = "ODbL-1.0"
)

// groupCap is how many places we keep per city and group, the best described
// first. Places with a story are always kept.
var groupCap = map[model.PlaceGroup]int{
	model.GroupEat: 200, model.GroupSee: 120, model.GroupStay: 60,
	model.GroupShop: 60, model.GroupDo: 40, model.GroupNightlife: 40,
}

// candidate is a place on its way into the catalogue.
type candidate struct {
	model.CatalogPlace
	wikidata string
	file     string // Wikimedia Commons file name, without "File:"
	score    int
}

type osmElement struct {
	Type   string  `json:"type"`
	ID     int64   `json:"id"`
	Lat    float64 `json:"lat"`
	Lon    float64 `json:"lon"`
	Center *struct{ Lat, Lon float64 }
	Tags   map[string]string `json:"tags"`
}

func overpassQuery(c cities.City) string {
	at := fmt.Sprintf("(around:%.0f,%f,%f)", c.Radius, c.Lat, c.Lng)
	filters := []string{
		`[tourism~"^(attraction|museum|gallery|viewpoint|theme_park|zoo|aquarium|hotel|hostel|guest_house|resort)$"]`,
		`[historic~"^(monument|memorial|castle|ruins|fort|archaeological_site|citywalls|city_gate|temple|church|pagoda|tomb|building)$"]`,
		`[amenity=place_of_worship][~"^(wikidata|wikipedia|tourism)$"~"."]`,
		`[amenity~"^(restaurant|cafe|fast_food|food_court|ice_cream|bar|pub|nightclub|biergarten|marketplace|theatre|arts_centre)$"]`,
		`[leisure~"^(park|garden|nature_reserve|water_park)$"][~"^(wikidata|wikipedia|tourism|website|name:en)$"~"."]`,
		`[natural~"^(beach|cave_entrance|peak)$"]`,
		`[shop~"^(mall|department_store|gift|souvenir|art|craft)$"]`,
	}
	var b strings.Builder
	b.WriteString("[out:json][timeout:170];(")
	for _, f := range filters {
		b.WriteString("nwr" + f + "[name]" + at + ";")
	}
	b.WriteString(");out center tags;")
	return b.String()
}

// maxAge is how far an Overpass server may lag behind the map. One of ours was
// months behind and brought back restaurants that had closed.
const maxAge = 7 * 24 * time.Hour

// fetchOSM asks each Overpass server in turn until one answers. whole is false
// when the answer is old or the server says it could not finish, so places may
// be missing. Only a new city takes an old answer: it beats showing nothing.
func (im *Importer) fetchOSM(ctx context.Context, c cities.City) (list []osmElement, whole bool, err error) {
	var lastErr error
	for try := range 2 {
		for _, server := range im.Overpass {
			body, err := im.post(ctx, server, url.Values{"data": {overpassQuery(c)}})
			if err == nil {
				var out struct {
					Elements []osmElement
					Remark   string
					OSM3S    struct {
						Base time.Time `json:"timestamp_osm_base"`
					} `json:"osm3s"`
				}
				err = json.Unmarshal(body, &out)
				base := out.OSM3S.Base
				old := !base.IsZero() && time.Since(base) > maxAge
				switch {
				case err != nil:
				case len(out.Elements) == 0:
					err = fmt.Errorf("no elements (%s)", out.Remark)
				case old && !im.SaveEarly:
					err = fmt.Errorf("its map is from %s", base.Format(time.DateOnly))
				default:
					return out.Elements, out.Remark == "" && !old, nil
				}
			}
			lastErr = fmt.Errorf("overpass: %w", err)
			im.Log.Warn("overpass failed, trying again", "city", c.ID, "try", try+1, "error", err)
			if err := im.sleep(ctx, 10*time.Second); err != nil {
				return nil, false, err
			}
		}
	}
	return nil, false, lastErr
}

// toCandidate maps an OpenStreetMap element to one of our groups. ok is false
// when it has no position, no name or nothing we group, and for restaurants and
// cafes of a known chain.
func toCandidate(e osmElement, c cities.City, now time.Time) (candidate, bool) {
	t := e.Tags
	lat, lng := e.Lat, e.Lon
	if e.Center != nil {
		lat, lng = e.Center.Lat, e.Center.Lon
	}
	name := strings.TrimSpace(t["name"])
	group, kind := groupOf(t)
	if name == "" || group == "" || (lat == 0 && lng == 0) {
		return candidate{}, false
	}
	if group == model.GroupEat && t["brand:wikidata"] != "" { // nobody travels for a Burger King
		return candidate{}, false
	}
	p := model.CatalogPlace{
		ID: fmt.Sprintf("osm-%c%d", e.Type[0], e.ID), CityID: c.ID, CityName: c.Name,
		Name: map[string]string{c.Lang: name}, Lat: lat, Lng: lng, Address: address(t),
		Group: group, Categories: []string{kind}, CountryCode: c.CountryCode, TimeZone: c.TimeZone,
		Hours: parseHours(t["opening_hours"]), Tags: tagsOf(t, group, kind),
	}
	if en := strings.TrimSpace(t["name:en"]); en != "" {
		p.Name["en"] = en
	}
	src := model.PlaceSource{Source: sourceOSM, Licence: licenceOSM, SourceID: e.Type + "/" + strconv.FormatInt(e.ID, 10), RetrievedAt: now}
	p.Provenance = map[string]model.PlaceSource{"name": src, "location": src, "group": src}
	if p.Address != "" {
		p.Provenance["address"] = src
	}
	if len(p.Hours) > 0 {
		p.Provenance["openingHours"] = src
	}
	cand := candidate{CatalogPlace: p, wikidata: t["wikidata"]}
	if f, ok := strings.CutPrefix(t["wikimedia_commons"], "File:"); ok {
		cand.file = f
	}
	for key, points := range map[string]int{
		"wikidata": 10, "wikipedia": 5, "opening_hours": 3, "website": 2, "contact:website": 2,
		"name:en": 2, "cuisine": 2, "phone": 1, "addr:street": 1, "stars": 1,
	} {
		if t[key] != "" {
			cand.score += points
		}
	}
	if t["tourism"] == "attraction" || t["tourism"] == "museum" {
		cand.score += 4
	}
	return cand, true
}

func groupOf(t map[string]string) (group model.PlaceGroup, kind string) {
	switch a := t["amenity"]; a {
	case "restaurant", "cafe", "fast_food", "food_court", "ice_cream":
		return model.GroupEat, a
	case "bar", "pub", "nightclub", "biergarten":
		return model.GroupNightlife, a
	case "marketplace":
		return model.GroupShop, "market"
	case "theatre", "arts_centre":
		return model.GroupDo, a
	}
	switch v := t["tourism"]; v {
	case "hotel", "hostel", "guest_house", "resort":
		return model.GroupStay, v
	case "theme_park", "zoo", "aquarium":
		return model.GroupDo, v
	case "museum", "gallery", "viewpoint":
		return model.GroupSee, v
	}
	switch v := t["shop"]; v {
	case "mall", "department_store", "gift", "souvenir", "art", "craft":
		return model.GroupShop, v
	}
	if t["leisure"] == "water_park" {
		return model.GroupDo, "water_park"
	}
	if v := t["natural"]; v == "beach" || v == "cave_entrance" || v == "peak" {
		return model.GroupSee, strings.TrimSuffix(v, "_entrance")
	}
	if v := t["historic"]; v != "" && v != "building" && v != "yes" {
		return model.GroupSee, v
	}
	if t["amenity"] == "place_of_worship" {
		return model.GroupSee, "place_of_worship"
	}
	if v := t["leisure"]; v == "park" || v == "garden" || v == "nature_reserve" {
		return model.GroupSee, v
	}
	if t["historic"] != "" || t["tourism"] == "attraction" {
		return model.GroupSee, "attraction"
	}
	return "", ""
}

// tagsOf gives the interests a place suits, in the words onboarding uses, plus
// its cuisines so Ask can tell a pho shop from a pizzeria.
func tagsOf(t map[string]string, g model.PlaceGroup, kind string) []string {
	tags := map[string]bool{}
	switch {
	case kind == "cafe":
		tags["slowCafes"], tags["foodTrails"] = true, true
	case g == model.GroupEat || kind == "market":
		tags["foodTrails"] = true
	case g == model.GroupNightlife:
		tags["nightlife"] = true
	case kind == "beach":
		tags["beaches"] = true
	case kind == "peak" || kind == "viewpoint" || kind == "cave":
		tags["mountains"] = true
	case kind == "zoo" || kind == "aquarium" || kind == "nature_reserve":
		tags["wildlife"] = true
	case kind == "park" || kind == "garden":
	case g == model.GroupSee || kind == "theatre":
		tags["cultureHistory"] = true
	}
	for _, c := range strings.FieldsFunc(t["cuisine"], func(r rune) bool { return r == ';' || r == ',' }) {
		if c = strings.TrimSpace(c); c != "" && len(tags) < 6 {
			tags[c] = true
		}
	}
	out := make([]string, 0, len(tags))
	for k := range tags {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func address(t map[string]string) string {
	if v := t["addr:full"]; v != "" {
		return v
	}
	if t["addr:street"] == "" {
		return ""
	}
	parts := []string{strings.TrimSpace(t["addr:housenumber"] + " " + t["addr:street"])}
	for _, k := range []string{"addr:district", "addr:city"} {
		if v := t[k]; v != "" {
			parts = append(parts, v)
		}
	}
	return strings.Join(parts, ", ")
}

// choose drops duplicates, which doubles lists, and keeps the best described
// places of each group.
func choose(in []candidate) (out []candidate, doubles []string) {
	sort.Slice(in, func(i, j int) bool {
		if in[i].score != in[j].score {
			return in[i].score > in[j].score
		}
		return in[i].ID < in[j].ID
	})
	count := map[model.PlaceGroup]int{}
	seenItem := map[string]bool{}
	sameName := map[string][]candidate{}
next:
	for _, c := range in {
		if c.wikidata != "" && seenItem[c.wikidata] {
			doubles = append(doubles, c.ID)
			continue
		}
		for _, name := range c.Name {
			for _, o := range sameName[strings.ToLower(name)] {
				if near(c.Lat, c.Lng, o.Lat, o.Lng, 150) { // a node and the building around it
					doubles = append(doubles, c.ID)
					continue next
				}
			}
		}
		if c.Story == nil && count[c.Group] >= groupCap[c.Group] {
			continue
		}
		for _, name := range c.Name {
			sameName[strings.ToLower(name)] = append(sameName[strings.ToLower(name)], c)
		}
		seenItem[c.wikidata] = true
		count[c.Group]++
		out = append(out, c)
	}
	return out, doubles
}

func near(lat1, lng1, lat2, lng2, metres float64) bool {
	const perDegree = 111320.0
	dy := (lat1 - lat2) * perDegree
	dx := (lng1 - lng2) * perDegree * math.Cos(lat1*math.Pi/180)
	return math.Hypot(dx, dy) <= metres
}
