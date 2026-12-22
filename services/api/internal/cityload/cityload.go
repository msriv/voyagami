// Package cityload fetches the places of a city we do not know yet, once, when
// somebody plans a trip there.
//
// Start runs inside the person's request: it finds the city, claims it and
// hands it over by calling the API's own job route. Load runs in that second
// request, which stays open until the work is done, because Cloud Run only
// gives a container processor time while a request is open.
package cityload

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptrace"
	"time"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/model"
)

// Path is the job route Start calls. It needs hours, not seconds, so the API
// serves it without its usual request timeout.
const Path = "/v1/jobs/load-places"

const (
	// PerDay caps how many new cities are loaded in a day (UTC). Gemini reads up
	// to 160 articles a city, about USD 0.30, so a day costs USD 3 at most.
	PerDay = 10
	// PerPerson is one person's share of PerDay.
	PerPerson = 5

	// Stale is when a load that never ended counts as dead.
	Stale = time.Hour
	// RetryAfter is how long a failed load rests.
	RetryAfter = 6 * time.Hour

	// RefreshEvery is how often the places import goes through a city again.
	RefreshEvery = 30 * 24 * time.Hour
	// RefreshRetry is when it tries again after a refresh that failed.
	RefreshRetry = 3 * 24 * time.Hour

	startTimeout = 6 * time.Second
	loadTimeout  = 55 * time.Minute // inside Cloud Run's hour and Stale
	nearKm       = 30               // a load this near a trip's area is for that trip
	knownRadius  = 3000             // metres
	knownPlaces  = 20               // this many places of another city there means we know the area
)

// Store remembers which cities were loaded. firestorerepo.CityLoads implements it.
type Store interface {
	// Claim answers true when the caller should load the city: nobody has, or
	// is doing so, and neither cap is reached.
	Claim(ctx context.Context, c cities.City, uid string, now time.Time) (bool, error)
	// Finish ends a claimed load.
	Finish(ctx context.Context, cityID string, ok bool, now time.Time) error
	// Running gives the position of every load that began after since.
	Running(ctx context.Context, since time.Time) ([]bestorder.Point, error)
}

// Finder says which city a destination is. places.Photon implements it.
type Finder interface {
	FindCity(ctx context.Context, name, country string, lat, lng float64) (cities.City, bool, error)
}

// Catalog finds the places we hold.
type Catalog interface {
	Nearby(ctx context.Context, q model.NearbyQuery) ([]model.NearbyPlace, bool, error)
}

// Importer fetches a city. placesimport.Importer implements it.
type Importer interface {
	Basics(ctx context.Context, c cities.City) error
	Run(ctx context.Context, list []cities.City) error
}

// Loader loads cities. Every field is needed.
type Loader struct {
	Store    Store
	Finder   Finder
	Catalog  Catalog
	Importer Importer
	Log      *slog.Logger
	HTTP     *http.Client // no timeout: a load takes minutes
	URL      string       // the API's own address
	Secret   string       // what the job routes ask for
}

// Start begins loading the places of the destinations we do not know, and says
// whether it did. Problems are logged, never returned: a trip is a trip
// without them.
func (l *Loader) Start(ctx context.Context, uid string, ds []model.Destination) bool {
	ctx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	var claimed []cities.City
	for _, d := range ds {
		c, ok, err := l.claim(ctx, uid, d)
		if err != nil {
			l.Log.Warn("city not claimed", "error", err)
		}
		if ok {
			claimed = append(claimed, c)
		}
	}
	if len(claimed) == 0 {
		return false
	}
	if err := l.handOver(context.WithoutCancel(ctx), claimed); err != nil {
		l.Log.Error("city loads not handed over", "error", err)
		l.finish(ctx, claimed, false)
		return false
	}
	return true
}

func (l *Loader) claim(ctx context.Context, uid string, d model.Destination) (cities.City, bool, error) {
	if len(cities.In(d.Name, d.CountryCode)) > 0 {
		return cities.City{}, false, nil
	}
	c, ok, err := l.Finder.FindCity(ctx, d.Name, d.CountryCode, d.Lat, d.Lng)
	if err != nil || !ok {
		return c, false, err
	}
	near, _, err := l.Catalog.Nearby(ctx, model.NearbyQuery{Lat: c.Lat, Lng: c.Lng, Radius: knownRadius, Limit: 2 * knownPlaces})
	if err != nil {
		return c, false, err
	}
	others := 0
	for _, p := range near {
		if p.CityID != c.ID {
			others++
		}
	}
	if others >= knownPlaces {
		return c, false, nil
	}
	ok, err = l.Store.Claim(ctx, c, uid, time.Now())
	return c, ok, err
}

// handOver sends the cities to the job route and returns once the request is
// on its way. The answer comes when the load ends, and nobody waits for it.
func (l *Loader) handOver(ctx context.Context, list []cities.City) error {
	body, err := json.Marshal(list)
	if err != nil {
		return err
	}
	sent := make(chan error, 1)
	report := func(err error) {
		select {
		case sent <- err:
		default:
		}
	}
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{WroteRequest: func(i httptrace.WroteRequestInfo) { report(i.Err) }})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, l.URL+Path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+l.Secret)
	req.Header.Set("Content-Type", "application/json")
	go func() {
		res, err := l.HTTP.Do(req)
		if err == nil {
			_, _ = io.Copy(io.Discard, res.Body)
			_ = res.Body.Close()
			if res.StatusCode != http.StatusOK {
				l.Log.Error("city loads refused or failed", "status", res.StatusCode)
			}
		}
		report(err)
	}()
	select {
	case err := <-sent:
		return err
	case <-time.After(startTimeout):
		return errors.New("the job route did not take the request in time")
	}
}

// Load fetches the cities: first what OpenStreetMap has for all of them, so
// the trip has something to show, then photos and stories one by one.
func (l *Loader) Load(ctx context.Context, list []cities.City) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), loadTimeout)
	defer cancel()
	var errs []error
	var begun []cities.City
	for _, c := range list {
		if err := l.Importer.Basics(ctx, c); err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", c.ID, err))
			l.finish(ctx, []cities.City{c}, false)
			continue
		}
		begun = append(begun, c)
	}
	for _, c := range begun {
		err := l.Importer.Run(ctx, []cities.City{c})
		if err != nil {
			errs = append(errs, err)
		}
		l.finish(ctx, []cities.City{c}, err == nil)
	}
	return errors.Join(errs...)
}

func (l *Loader) finish(ctx context.Context, list []cities.City, ok bool) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	for _, c := range list {
		if err := l.Store.Finish(ctx, c.ID, ok, time.Now()); err != nil {
			l.Log.Error("city load not closed", "city", c.ID, "error", err)
		}
	}
}

// Loading says whether a city near any of these points is being loaded.
func (l *Loader) Loading(ctx context.Context, at []bestorder.Point) (bool, error) {
	if len(at) == 0 {
		return false, nil
	}
	running, err := l.Store.Running(ctx, time.Now().Add(-Stale))
	if err != nil {
		return false, err
	}
	for _, r := range running {
		for _, a := range at {
			if bestorder.DistanceKm(r, a) <= nearKm {
				return true, nil
			}
		}
	}
	return false, nil
}
