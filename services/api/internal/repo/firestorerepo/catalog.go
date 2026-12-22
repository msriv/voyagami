package firestorerepo

import (
	"cmp"
	"context"
	"errors"
	"maps"
	"math"
	"slices"
	"sort"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/iterator"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/fold"
	"github.com/msriv/voyagami/services/api/internal/geohash"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/places"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const (
	placesCollection       = "places"
	destinationsCollection = "destinations"
	noStoriesCollection    = "noStories"
)

// perCellCap bounds how many documents one geohash cell may return.
//
// shortcut: a dense cell beyond this many places loses the farthest ones; the
// pilot city is well below it. Move to a search index when cities grow (P1).
const perCellCap = 1000

// Catalog implements repo.PlaceCatalog on the places collection.
type Catalog struct {
	client *firestore.Client
}

var _ repo.PlaceCatalog = (*Catalog)(nil)

// NewCatalog returns the Firestore-backed places catalogue reader.
func NewCatalog(client *firestore.Client) *Catalog { return &Catalog{client: client} }

type catalogDoc struct {
	CityID   string            `firestore:"cityId"`
	CityName string            `firestore:"cityName,omitempty"`
	Name     map[string]string `firestore:"name"`
	Location struct {
		Lat float64 `firestore:"lat"`
		Lng float64 `firestore:"lng"`
	} `firestore:"location"`
	Geohash string `firestore:"geohash"`
	Address struct {
		Formatted string `firestore:"formatted"`
	} `firestore:"address"`
	Group       string               `firestore:"group"`
	Categories  []string             `firestore:"categories"`
	CountryCode string               `firestore:"countryCode"`
	TimeZone    string               `firestore:"timeZone"`
	Photos      []photoDoc           `firestore:"photos"`
	Hours       []hoursDoc           `firestore:"openingHours"`
	Provenance  map[string]sourceDoc `firestore:"provenance"`
	Rating      float64              `firestore:"rating"`
	Reviews     int                  `firestore:"reviews"`
	PriceLevel  int                  `firestore:"priceLevel"`
	Tags        []string             `firestore:"tags"`
	Articles    int                  `firestore:"articles,omitempty"`
	Story       *storyDoc            `firestore:"story,omitempty"`
	// NameTokens holds the starts of every word of every name, for search.
	NameTokens []string `firestore:"nameTokens"`
}

type storyDoc struct {
	Hook     string `firestore:"hook"`
	Text     string `firestore:"text"`
	Unusual  int    `firestore:"unusual"`
	Source   string `firestore:"source"`
	URL      string `firestore:"url"`
	Licence  string `firestore:"licence"`
	Revision int64  `firestore:"revision"`
}

type photoDoc struct {
	URL         string `firestore:"url"`
	Attribution string `firestore:"attribution"`
	Source      string `firestore:"source"`
	Licence     string `firestore:"licence"`
}

type hoursDoc struct {
	Day   string `firestore:"day"`
	Open  string `firestore:"open"`
	Close string `firestore:"close"`
}

type sourceDoc struct {
	Source      string    `firestore:"source"`
	Licence     string    `firestore:"licence"`
	SourceID    string    `firestore:"sourceId"`
	RetrievedAt time.Time `firestore:"retrievedAt,omitempty"`
}

type cityDoc struct {
	Name        string   `firestore:"name"`
	CountryCode string   `firestore:"countryCode"`
	Photo       photoDoc `firestore:"photo"`
}

func (d catalogDoc) place(id string) model.CatalogPlace {
	p := model.CatalogPlace{
		ID: id, CityID: d.CityID, CityName: d.CityName, Name: d.Name, Lat: d.Location.Lat, Lng: d.Location.Lng, Address: d.Address.Formatted,
		Group: model.PlaceGroup(d.Group), Categories: d.Categories, CountryCode: d.CountryCode, TimeZone: d.TimeZone,
		Rating: d.Rating, Reviews: d.Reviews, PriceLevel: d.PriceLevel, Tags: d.Tags,
		Articles: d.Articles, Story: (*model.PlaceStory)(d.Story),
	}
	for _, h := range d.Hours {
		p.Hours = append(p.Hours, model.OpeningPeriod(h))
	}
	for _, ph := range d.Photos {
		p.Photos = append(p.Photos, model.PlacePhoto(ph))
	}
	if len(d.Provenance) > 0 {
		p.Provenance = map[string]model.PlaceSource{}
		for f, s := range d.Provenance {
			p.Provenance[f] = model.PlaceSource(s)
		}
	}
	return p
}

const (
	minToken = 2
	maxToken = 12
)

func nameTokens(names map[string]string) []string {
	seen := map[string]bool{}
	for _, n := range names {
		for _, w := range fold.Words(n) {
			r := []rune(w)
			for l := min(minToken, len(r)); l <= min(maxToken, len(r)); l++ {
				seen[string(r[:l])] = true
			}
		}
	}
	return slices.Sorted(maps.Keys(seen))
}

func placeDocFrom(p model.CatalogPlace) catalogDoc {
	d := catalogDoc{
		CityID: p.CityID, CityName: p.CityName, Name: p.Name, Geohash: geohash.Encode(p.Lat, p.Lng, geohash.MaxPrecision),
		Group: string(p.Group), Categories: p.Categories, CountryCode: p.CountryCode, TimeZone: p.TimeZone,
		Rating: p.Rating, Reviews: p.Reviews, PriceLevel: p.PriceLevel, Tags: p.Tags, Provenance: map[string]sourceDoc{},
		NameTokens: nameTokens(p.Name), Articles: p.Articles, Story: (*storyDoc)(p.Story),
	}
	d.Location.Lat, d.Location.Lng, d.Address.Formatted = p.Lat, p.Lng, p.Address
	for _, h := range p.Hours {
		d.Hours = append(d.Hours, hoursDoc(h))
	}
	for _, ph := range p.Photos {
		d.Photos = append(d.Photos, photoDoc(ph))
	}
	for f, s := range p.Provenance {
		d.Provenance[f] = sourceDoc(s)
	}
	return d
}

// PutPlaces creates or replaces catalogue places. Only the places import calls it.
func (c *Catalog) PutPlaces(ctx context.Context, list []model.CatalogPlace) error {
	w := c.client.BulkWriter(ctx)
	jobs := make([]*firestore.BulkWriterJob, 0, len(list))
	for _, p := range list {
		j, err := w.Set(c.client.Collection(placesCollection).Doc(p.ID), placeDocFrom(p))
		if err != nil {
			return mapErr("queue place", err)
		}
		jobs = append(jobs, j)
	}
	w.End()
	for _, j := range jobs {
		if _, err := j.Results(); err != nil {
			return mapErr("write place", err)
		}
	}
	return nil
}

// Places reads the places that exist among ids.
func (c *Catalog) Places(ctx context.Context, ids []string) ([]model.CatalogPlace, error) {
	refs := make([]*firestore.DocumentRef, len(ids))
	for i, id := range ids {
		refs[i] = c.client.Collection(placesCollection).Doc(id)
	}
	snaps, err := c.client.GetAll(ctx, refs)
	if err != nil {
		return nil, mapErr("read places", err)
	}
	var out []model.CatalogPlace
	for _, s := range snaps {
		if !s.Exists() {
			continue
		}
		var d catalogDoc
		if err := s.DataTo(&d); err != nil {
			return nil, mapErr("decode place", err)
		}
		out = append(out, d.place(s.Ref.ID))
	}
	return out, nil
}

// CityPlaces lists the places a city's import wrote and that are not hidden.
func (c *Catalog) CityPlaces(ctx context.Context, cityID string) ([]model.CatalogPlace, error) {
	snaps, err := c.client.Collection(placesCollection).Where("cityId", "==", cityID).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list a city's places", err)
	}
	var out []model.CatalogPlace
	for _, s := range snaps {
		var d catalogDoc
		if err := s.DataTo(&d); err != nil {
			return nil, mapErr("decode place", err)
		}
		if d.Geohash != "" {
			out = append(out, d.place(s.Ref.ID))
		}
	}
	return out, nil
}

type noStoriesDoc struct {
	Revisions map[string]int64 `firestore:"revisions"`
}

// NoStories implements placesimport.Store.
func (c *Catalog) NoStories(ctx context.Context, cityID string) (map[string]int64, error) {
	snap, err := c.client.Collection(noStoriesCollection).Doc(cityID).Get(ctx)
	if isNotFound(err) {
		return nil, nil
	}
	if err != nil {
		return nil, mapErr("read articles turned down", err)
	}
	var d noStoriesDoc
	return d.Revisions, mapErr("decode articles turned down", snap.DataTo(&d))
}

// PutNoStories implements placesimport.Store.
func (c *Catalog) PutNoStories(ctx context.Context, cityID string, revisions map[string]int64) error {
	_, err := c.client.Collection(noStoriesCollection).Doc(cityID).Set(ctx, noStoriesDoc{Revisions: revisions})
	return mapErr("write articles turned down", err)
}

// HidePlaces takes the places that exist among ids out of search, Nearby and
// so out of Ask. They stay readable by ID, because trips may point at them.
func (c *Catalog) HidePlaces(ctx context.Context, ids []string) error {
	there, err := c.Places(ctx, ids)
	if err != nil {
		return err
	}
	for _, p := range there {
		if _, err := c.client.Collection(placesCollection).Doc(p.ID).Update(ctx, []firestore.Update{
			{Path: "geohash", Value: ""}, {Path: "nameTokens", Value: []string{}},
		}); err != nil {
			return mapErr("hide place", err)
		}
	}
	return nil
}

// PutDestination creates or replaces a city's Explore card.
func (c *Catalog) PutDestination(ctx context.Context, d model.CatalogDestination) error {
	_, err := c.client.Collection(destinationsCollection).Doc(d.ID).Set(ctx, cityDoc{Name: d.Name, CountryCode: d.CountryCode, Photo: photoDoc(d.Photo)})
	return mapErr("write destination", err)
}

// Destinations lists the cities that have a photo, by ID.
func (c *Catalog) Destinations(ctx context.Context) ([]model.CatalogDestination, error) {
	snaps, err := c.client.Collection(destinationsCollection).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("list destinations", err)
	}
	out := make([]model.CatalogDestination, 0, len(snaps))
	for _, s := range snaps {
		var d cityDoc
		if err := s.DataTo(&d); err != nil {
			return nil, mapErr("decode destination", err)
		}
		out = append(out, model.CatalogDestination{ID: s.Ref.ID, Name: d.Name, CountryCode: d.CountryCode, Photo: model.PlacePhoto(d.Photo)})
	}
	return out, nil
}

// Get returns one place.
func (c *Catalog) Get(ctx context.Context, id string) (model.CatalogPlace, error) {
	if id == "" {
		return model.CatalogPlace{}, repo.ErrNotFound
	}
	snap, err := c.client.Collection(placesCollection).Doc(id).Get(ctx)
	if err != nil {
		return model.CatalogPlace{}, mapErr("get place", err)
	}
	var d catalogDoc
	if err := snap.DataTo(&d); err != nil {
		return model.CatalogPlace{}, mapErr("decode place", err)
	}
	return d.place(snap.Ref.ID), nil
}

// Nearby reads the geohash cells that cover the circle, keeps the places inside
// it and pages by (distance, id).
func (c *Catalog) Nearby(ctx context.Context, q model.NearbyQuery) ([]model.NearbyPlace, bool, error) {
	var found []model.NearbyPlace
	for _, prefix := range geohash.Cover(q.Lat, q.Lng, q.Radius, geohash.MaxPrecision) {
		// The group is filtered here and not in the query, so no composite index is needed.
		it := c.client.Collection(placesCollection).Where("geohash", ">=", prefix).Where("geohash", "<", prefix+"{").Limit(perCellCap).Documents(ctx)
		for {
			snap, err := it.Next()
			if errors.Is(err, iterator.Done) {
				break
			}
			if err != nil {
				it.Stop()
				return nil, false, mapErr("list nearby places", err)
			}
			var d catalogDoc
			if err := snap.DataTo(&d); err != nil {
				it.Stop()
				return nil, false, mapErr("decode place", err)
			}
			dist := distanceMeters(q.Lat, q.Lng, d.Location.Lat, d.Location.Lng)
			if dist > q.Radius || (q.Group != "" && d.Group != string(q.Group)) {
				continue
			}
			found = append(found, model.NearbyPlace{CatalogPlace: d.place(snap.Ref.ID), Distance: dist})
		}
		it.Stop()
	}
	sort.Slice(found, func(i, j int) bool {
		if found[i].Distance != found[j].Distance {
			return found[i].Distance < found[j].Distance
		}
		return found[i].ID < found[j].ID
	})
	if q.After != nil {
		i := sort.Search(len(found), func(i int) bool {
			if found[i].Distance != q.After.Distance {
				return found[i].Distance > q.After.Distance
			}
			return found[i].ID > q.After.ID
		})
		found = found[i:]
	}
	if q.Limit > 0 && len(found) > q.Limit {
		return found[:q.Limit], true, nil
	}
	return found, false, nil
}

// searchPool is how many places that share the longest word are compared.
const searchPool = 300

var _ places.Searcher = (*Catalog)(nil)

// Search finds catalogue places whose names hold a word starting with each
// word of q, without regard to accents. Whole words come first, then the
// nearest when near is given, else the best described.
func (c *Catalog) Search(ctx context.Context, q string, near *places.Near) ([]places.Result, error) {
	words := fold.Words(q)
	longest := ""
	for i, w := range words {
		if r := []rune(w); len(r) > maxToken {
			words[i] = string(r[:maxToken])
		}
		if len(words[i]) > len(longest) {
			longest = words[i]
		}
	}
	if longest == "" {
		return nil, nil
	}
	snaps, err := c.client.Collection(placesCollection).Where("nameTokens", "array-contains", longest).Limit(searchPool).Documents(ctx).GetAll()
	if err != nil {
		return nil, mapErr("search places", err)
	}
	type match struct {
		p     model.CatalogPlace
		whole int
		order float64
	}
	var found []match
	for _, s := range snaps {
		var d catalogDoc
		if err := s.DataTo(&d); err != nil {
			return nil, mapErr("decode place", err)
		}
		if slices.ContainsFunc(words, func(w string) bool { return !slices.Contains(d.NameTokens, w) }) {
			continue
		}
		m := match{p: d.place(s.Ref.ID), order: -float64(len(d.Photos) + min(len(d.Hours), 1))}
		// A whole word beats the start of one, so "pho" gives Phở before Phòng. The
		// name we show beats the others, so it comes before a "Thành phố" museum.
		for _, n := range d.Name {
			if have := fold.Words(n); !slices.ContainsFunc(words, func(w string) bool { return !slices.Contains(have, w) }) {
				m.whole = max(m.whole, 1)
				if n == m.p.DisplayName("en") {
					m.whole = 2
				}
			}
		}
		if near != nil {
			m.order = distanceMeters(near.Lat, near.Lng, d.Location.Lat, d.Location.Lng)
		}
		found = append(found, m)
	}
	slices.SortStableFunc(found, func(a, b match) int { return cmp.Or(b.whole-a.whole, cmp.Compare(a.order, b.order)) })
	out := make([]places.Result, 0, len(found))
	for _, m := range found[:min(places.MaxResults, len(found))] {
		r := places.Result{
			PlaceID: m.p.ID, Name: m.p.DisplayName("en"), Address: whereIs(m.p), Lat: m.p.Lat, Lng: m.p.Lng, Category: m.p.Group.StopCategory(), CountryCode: m.p.CountryCode,
		}
		if len(m.p.Photos) > 0 {
			r.Photo = &m.p.Photos[0]
		}
		out = append(out, r)
	}
	return out, nil
}

// whereIs is the address, or at least the city, so two places with one name can be told apart.
func whereIs(p model.CatalogPlace) string {
	name := p.CityName
	if city, ok := cities.ByID(p.CityID); ok {
		name = city.Name
	}
	switch {
	case name == "":
		return p.Address
	case p.Address == "":
		return name
	}
	return p.Address + ", " + name
}

// distanceMeters is the great-circle distance between two positions.
func distanceMeters(lat1, lng1, lat2, lng2 float64) float64 {
	const earth = 6371000.0
	p1, p2 := lat1*math.Pi/180, lat2*math.Pi/180
	dp, dl := p2-p1, (lng2-lng1)*math.Pi/180
	a := math.Sin(dp/2)*math.Sin(dp/2) + math.Cos(p1)*math.Cos(p2)*math.Sin(dl/2)*math.Sin(dl/2)
	return 2 * earth * math.Asin(math.Sqrt(a))
}
