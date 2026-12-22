// Package placesimport fills the places catalogue from OpenStreetMap, with
// photos from Wikimedia Commons found through Wikidata. Running it again
// updates the same documents.
package placesimport

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/vertex"
)

// Store keeps the results. firestorerepo.Catalog implements it.
type Store interface {
	PutPlaces(ctx context.Context, places []model.CatalogPlace) error
	// HidePlaces takes the places that exist among ids out of search and Nearby.
	HidePlaces(ctx context.Context, ids []string) error
	PutDestination(ctx context.Context, d model.CatalogDestination) error
	// Places reads the places that exist among ids.
	Places(ctx context.Context, ids []string) ([]model.CatalogPlace, error)
	// CityPlaces lists the places a city's import wrote and that are not hidden.
	CityPlaces(ctx context.Context, cityID string) ([]model.CatalogPlace, error)
	// NoStories gives the revision of each article, by Wikidata item, that was
	// read for a city and turned out to be about no place to visit.
	NoStories(ctx context.Context, cityID string) (map[string]int64, error)
	PutNoStories(ctx context.Context, cityID string, revisions map[string]int64) error
}

// Files keeps the photos. media.Bucket implements it.
type Files interface {
	// Stat answers repo.ErrNotFound for a missing object.
	Stat(ctx context.Context, object string) (int64, string, error)
	Put(ctx context.Context, object, contentType string, data []byte) error
}

// Importer runs the import. New fills in the public servers.
type Importer struct {
	Store     Store
	Files     Files
	PhotoBase string // public address of the API, which serves the photos
	Log       *slog.Logger
	// Gemini writes the stories. Without it places keep the ones they have only
	// until the next import, so set it whenever the import writes.
	Gemini *vertex.Client
	// Lookups is how many places per city get their own photo search.
	Lookups int
	// SaveEarly also saves the stories before the photos, which can take ten
	// minutes when Wikimedia is slow. It is for new cities: a known one would
	// be without its photos for that long. It also lets an old map through.
	SaveEarly bool
	// Tries is how often a busy server is asked before giving up.
	Tries int

	Overpass                     []string
	Wikidata, Wikipedia, Commons string
	HTTP                         *http.Client
	Sleep                        func(context.Context, time.Duration) error // for tests
}

// New returns an importer that uses the public servers.
func New(store Store, files Files, photoBase string, log *slog.Logger) *Importer {
	return &Importer{
		Store: store, Files: files, PhotoBase: photoBase, Log: log, Lookups: maxLookups, Tries: 4,
		Overpass:  []string{"https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"},
		Wikidata:  "https://www.wikidata.org/w/api.php",
		Wikipedia: "https://en.wikipedia.org/w/api.php",
		Commons:   "https://commons.wikimedia.org/w/api.php",
		HTTP:      &http.Client{Timeout: 3 * time.Minute},
	}
}

// Run imports the cities one by one. A city that fails does not stop the others.
func (im *Importer) Run(ctx context.Context, list []cities.City) error {
	var errs []error
	for _, c := range list {
		if err := im.city(ctx, c); err != nil {
			im.Log.Error("city failed", "city", c.ID, "error", err)
			errs = append(errs, fmt.Errorf("%s: %w", c.ID, err))
		}
	}
	return errors.Join(errs...)
}

// Basics saves a new city's places as OpenStreetMap has them, without photos
// or stories, so there is something to show within a minute. Run does the rest.
func (im *Importer) Basics(ctx context.Context, c cities.City) error {
	elements, _, err := im.fetchOSM(ctx, c)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	var all []candidate
	for _, e := range elements {
		if cand, ok := toCandidate(e, c, now); ok {
			all = append(all, cand)
		}
	}
	kept, _ := choose(all)
	return im.save(ctx, kept)
}

func (im *Importer) save(ctx context.Context, kept []candidate) error {
	list := make([]model.CatalogPlace, len(kept))
	for i, k := range kept {
		list[i] = k.CatalogPlace
	}
	return im.Store.PutPlaces(ctx, list)
}

func (im *Importer) city(ctx context.Context, c cities.City) error {
	var best model.PlacePhoto
	var placesErr error
	if c.Radius > 0 {
		best, placesErr = im.places(ctx, c)
	}
	return errors.Join(placesErr, im.destination(ctx, c, best))
}

// destination saves the city's Explore card. best is the photo of its best
// known place, for a city whose article has no free photo.
func (im *Importer) destination(ctx context.Context, c cities.City, best model.PlacePhoto) error {
	if c.PhotoOf == "" && best.URL == "" { // a new city, and nobody took a free photo there
		im.Log.Info("no city photo", "city", c.ID)
		return nil
	}
	var photo model.PlacePhoto
	err := errors.New("no landmark chosen")
	if c.PhotoOf != "" {
		photo, err = im.cityPhoto(ctx, c)
	}
	if err != nil {
		if best.URL == "" {
			return err
		}
		im.Log.Warn("using a place's photo for the city", "city", c.ID, "error", err)
		photo = best
	}
	if err := im.Store.PutDestination(ctx, model.CatalogDestination{ID: c.ID, Name: c.Name, CountryCode: c.CountryCode, Photo: photo}); err != nil {
		return err
	}
	im.Log.Info("city photo saved", "city", c.ID, "source", photo.Source, "licence", photo.Licence)
	return nil
}

func (im *Importer) places(ctx context.Context, c cities.City) (best model.PlacePhoto, err error) {
	shown, err := im.Store.CityPlaces(ctx, c.ID)
	if err != nil {
		return best, err
	}
	before := map[string]model.CatalogPlace{}
	for _, p := range shown {
		before[p.ID] = p
		c.TimeZone = cmp.Or(c.TimeZone, p.TimeZone) // the first cities that loaded by themselves did not keep it
	}
	elements, whole, err := im.fetchOSM(ctx, c)
	if err != nil {
		return best, err
	}
	now := time.Now().UTC()
	var all []candidate
	found, err := im.itemsNear(ctx, c)
	if err != nil {
		return best, err
	}
	for _, e := range elements {
		if cand, ok := toCandidate(e, c, now); ok {
			all = append(all, cand)
			if _, known := found[cand.wikidata]; !known && wikidataID.MatchString(cand.wikidata) {
				found[cand.wikidata] = item{}
			}
		}
	}
	var arts map[string]article
	if im.Gemini != nil {
		if arts, err = im.articles(ctx, c); err != nil {
			return best, err
		}
		for id, a := range arts {
			if _, known := found[id]; !known {
				found[id] = item{lat: a.lat, lng: a.lng}
			}
		}
	}
	if err := im.describe(ctx, found, c.Lang); err != nil {
		return best, err
	}
	for i := range all {
		if all[i].wikidata == "" {
			all[i].wikidata = match(all[i].CatalogPlace, found)
		}
		if en := found[all[i].wikidata].labels["en"]; en != "" && all[i].Name["en"] == "" {
			all[i].Name["en"] = en
		}
	}
	if im.Gemini != nil {
		all = im.addStories(ctx, c, all, found, arts, before)
	}
	for i := range all {
		it := found[all[i].wikidata]
		if all[i].file == "" {
			// A photo that an earlier import found by name is checked again, not searched for again.
			all[i].file = cmp.Or(it.file, arts[all[i].wikidata].file, before[all[i].ID].Provenance["photos"].SourceID)
		}
		if all[i].file != "" {
			all[i].score += 20
		}
		all[i].score += min(it.articles, 30)
		all[i].Articles = it.articles
	}
	kept, doubles := choose(all)
	if im.SaveEarly {
		if err := im.save(ctx, kept); err != nil {
			return best, err
		}
	}

	// Wikimedia slows down clients that ask a lot, so only the best known sights
	// and activities are looked up one by one.
	lookups := im.Lookups
	for i, k := range kept {
		if k.file != "" || lookups == 0 || (k.Group != model.GroupSee && k.Group != model.GroupDo) {
			continue
		}
		lookups--
		if kept[i].file, err = im.photoNamed(ctx, k.CatalogPlace, c.Name); err != nil {
			im.Log.Warn("photo search stopped early", "city", c.ID, "left", lookups, "error", err)
			break
		}
	}
	var wanted []string
	for _, k := range kept {
		if k.file != "" {
			wanted = append(wanted, k.file)
		}
	}
	infos, err := im.photoInfos(ctx, unique(wanted))
	if err != nil {
		return best, err
	}
	places := make([]model.CatalogPlace, len(kept))
	groups, photos, hours, stories := map[model.PlaceGroup]int{}, 0, 0, 0
	for i, k := range kept {
		if info, ok := infos[k.file]; ok {
			ph, err := im.savePhoto(ctx, k.file, info)
			if err != nil {
				im.Log.Warn("photo skipped", "place", k.ID, "error", err)
			} else {
				k.Photos = []model.PlacePhoto{ph}
				k.Provenance["photos"] = model.PlaceSource{Source: "Wikimedia Commons", Licence: ph.Licence, SourceID: k.file, RetrievedAt: now}
				photos++
				if best.URL == "" { // kept is sorted, best known first
					best = ph
				}
			}
		}
		if len(k.Hours) > 0 {
			hours++
		}
		if k.Story != nil {
			stories++
		}
		groups[k.Group]++
		places[i] = k.CatalogPlace
	}
	if err := im.Store.PutPlaces(ctx, places); err != nil {
		return best, err
	}
	im.hideGone(ctx, c, shown, all, kept, doubles, whole)
	im.Log.Info("city imported", "city", c.ID, "found", len(all), "kept", len(places), "groups", groups, "withPhoto", photos, "withHours", hours, "withStory", stories)
	return best, nil
}

// hideGone hides what is shown for a city and should not be any more: places
// that left OpenStreetMap or that we no longer take from it, and doubles of a
// place we keep. A place that only fell below its group's cap stays.
func (im *Importer) hideGone(ctx context.Context, c cities.City, shown []model.CatalogPlace, all, kept []candidate, doubles []string, whole bool) {
	there, told := map[string]bool{}, map[string]bool{}
	for _, k := range all {
		there[k.ID] = true
	}
	for _, k := range kept {
		if k.wikidata != "" && k.ID != "wd-"+k.wikidata {
			told["wd-"+k.wikidata] = true // OpenStreetMap has it now
		}
	}
	var gone, hide []string
	fromOSM := 0
	for _, p := range shown {
		osm := strings.HasPrefix(p.ID, "osm-")
		if osm {
			fromOSM++
		}
		switch {
		case osm && !there[p.ID] && near(p.Lat, p.Lng, c.Lat, c.Lng, c.Radius):
			im.Log.Info("place gone", "city", c.ID, "place", p.ID, "name", p.DisplayName("en"))
			gone = append(gone, p.ID)
		case told[p.ID] || slices.Contains(doubles, p.ID):
			hide = append(hide, p.ID)
		}
	}
	// Many at once is a bad answer from the source, not a town that closed.
	if !whole || len(gone) > max(5, fromOSM/5) {
		im.Log.Warn("gone places left alone", "city", c.ID, "gone", len(gone), "shown", fromOSM, "wholeAnswer", whole)
	} else {
		hide = append(hide, gone...)
	}
	if err := im.Store.HidePlaces(ctx, hide); err != nil { // the next import tries again
		im.Log.Warn("places not hidden", "city", c.ID, "error", err)
		return
	}
	im.Log.Info("places hidden", "city", c.ID, "count", len(hide), "doubles", len(doubles))
}

// maxLookups is the usual Lookups.
const maxLookups = 40

var wikidataID = regexp.MustCompile(`^Q\d+$`)

func unique(in []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, s := range in {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}

func (im *Importer) sleep(ctx context.Context, d time.Duration) error {
	if im.Sleep != nil {
		return im.Sleep(ctx, d)
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}

func (im *Importer) post(ctx context.Context, u string, form url.Values) ([]byte, error) {
	return im.do(ctx, http.MethodPost, u, form.Encode(), 64<<20)
}

func (im *Importer) get(ctx context.Context, u string) ([]byte, error) {
	return im.do(ctx, http.MethodGet, u, "", maxPhoto)
}

// do sends one request, waiting and trying again when the server says it is busy.
func (im *Importer) do(ctx context.Context, method, u, body string, limit int64) ([]byte, error) {
	for try := 1; ; try++ {
		req, err := http.NewRequestWithContext(ctx, method, u, strings.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", "places-import/0.1 (open data import; Go net/http)")
		if body != "" {
			req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		}
		res, err := im.HTTP.Do(req)
		if err != nil {
			return nil, err
		}
		var buf bytes.Buffer
		n, err := io.Copy(&buf, io.LimitReader(res.Body, limit+1))
		_ = res.Body.Close()
		if err != nil {
			return nil, err
		}
		if res.StatusCode == http.StatusOK {
			if n > limit {
				return nil, fmt.Errorf("answer is larger than %d bytes", limit)
			}
			return buf.Bytes(), nil
		}
		busy := res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= 500
		if !busy || try >= im.Tries {
			return nil, fmt.Errorf("HTTP %d", res.StatusCode)
		}
		wait := time.Duration(min(try, 12)) * 5 * time.Second
		if s, err := strconv.Atoi(res.Header.Get("Retry-After")); err == nil && s > 0 && s <= 120 {
			wait = time.Duration(s) * time.Second
		}
		im.Log.Warn("told to wait", "host", req.URL.Host, "status", res.StatusCode, "wait", wait.String())
		if err := im.sleep(ctx, wait); err != nil {
			return nil, err
		}
	}
}
