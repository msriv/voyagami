package firestorerepo

import (
	"context"
	"errors"
	"maps"
	"math"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode"

	"cloud.google.com/go/firestore"
	"golang.org/x/text/unicode/norm"
	"google.golang.org/api/iterator"

	"github.com/msriv/voyagami/services/api/internal/geohash"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

const (
	placesCollection       = "places"
	destinationsCollection = "destinations"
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
	// NameTokens holds the starts of every word of every name, for search.
	NameTokens []string `firestore:"nameTokens"`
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
		ID: id, CityID: d.CityID, Name: d.Name, Lat: d.Location.Lat, Lng: d.Location.Lng, Address: d.Address.Formatted,
		Group: model.PlaceGroup(d.Group), Categories: d.Categories, CountryCode: d.CountryCode, TimeZone: d.TimeZone,
		Rating: d.Rating, Reviews: d.Reviews, PriceLevel: d.PriceLevel, Tags: d.Tags,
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

// foldWords splits a name into lower-case words without accents, so "pho"
// finds "Phở".
func foldWords(s string) []string {
	s = strings.NewReplacer("đ", "d", "Đ", "d").Replace(s)
	s = strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Mn, r) {
			return -1
		}
		return unicode.ToLower(r)
	}, norm.NFD.String(s))
	return strings.FieldsFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
}

func nameTokens(names map[string]string) []string {
	seen := map[string]bool{}
	for _, n := range names {
		for _, w := range foldWords(n) {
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
		CityID: p.CityID, Name: p.Name, Geohash: geohash.Encode(p.Lat, p.Lng, geohash.MaxPrecision),
		Group: string(p.Group), Categories: p.Categories, CountryCode: p.CountryCode, TimeZone: p.TimeZone,
		Rating: p.Rating, Reviews: p.Reviews, PriceLevel: p.PriceLevel, Tags: p.Tags, Provenance: map[string]sourceDoc{},
		NameTokens: nameTokens(p.Name),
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
//
// shortcut: a place that leaves a later import stays in the catalogue, because
// trips may point at it; add a clean-up when imports run on a schedule (P1).
func (c *Catalog) PutPlaces(ctx context.Context, places []model.CatalogPlace) error {
	w := c.client.BulkWriter(ctx)
	jobs := make([]*firestore.BulkWriterJob, 0, len(places))
	for _, p := range places {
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
		query := c.client.Collection(placesCollection).Where("geohash", ">=", prefix).Where("geohash", "<", prefix+"{")
		if q.Group != "" {
			query = query.Where("group", "==", string(q.Group))
		}
		it := query.Limit(perCellCap).Documents(ctx)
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
			if dist > q.Radius {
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

// distanceMeters is the great-circle distance between two positions.
func distanceMeters(lat1, lng1, lat2, lng2 float64) float64 {
	const earth = 6371000.0
	p1, p2 := lat1*math.Pi/180, lat2*math.Pi/180
	dp, dl := p2-p1, (lng2-lng1)*math.Pi/180
	a := math.Sin(dp/2)*math.Sin(dp/2) + math.Cos(p1)*math.Cos(p2)*math.Sin(dl/2)*math.Sin(dl/2)
	return 2 * earth * math.Asin(math.Sqrt(a))
}
