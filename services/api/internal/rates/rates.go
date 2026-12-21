// Package rates answers "how many X is one Y worth" so the app can suggest the
// rate for an expense in another currency. The rate itself is then stored on
// the expense, so a later change here never alters old expenses.
package rates

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/msriv/voyagami/services/api/internal/locale"
	"github.com/msriv/voyagami/services/api/internal/model"
)

var (
	// ErrNoRate means the provider has no rate for the pair.
	ErrNoRate = errors.New("rates: no rate for that pair")
	// ErrUnavailable means the source could not be read and there is no earlier table to use.
	ErrUnavailable = errors.New("rates: source unavailable")
)

// Quote converts minor units of From into minor units of To:
// to = from x Numerator / Denominator, with the rounding rule in model.Rate.
// It already accounts for each currency's decimals (JPY and VND have none).
type Quote struct {
	From, To  string
	Rate      model.Rate
	AsOf      string    // YYYY-MM-DD the source gives the rate for
	FetchedAt time.Time // when we last read it from the source
}

// Provider looks up rates.
type Provider interface {
	Quote(ctx context.Context, from, to string) (Quote, error)
}

const (
	refreshEvery = time.Hour
	retryAfter   = time.Minute // how long a failed read keeps us from asking again
)

// Frankfurter reads mid-market rates blended from central banks (frankfurter.dev):
// no key, commercial use and caching allowed. It holds one table for every
// currency, so all pairs together cost one request an hour. When the source is
// down it keeps answering from the last table; Quote.FetchedAt tells its age.
// shortcut: the table is per instance, so a cold start during an outage has none; store it if that ever bites.
type Frankfurter struct {
	URL    string // empty means the public service
	logger *slog.Logger
	client *http.Client
	now    func() time.Time

	mu        sync.Mutex
	perUSD    map[string]dayRate
	fetchedAt time.Time
	nextTry   time.Time
}

type dayRate struct {
	rate float64 // how many of the currency one US dollar buys
	day  string
}

// NewFrankfurter returns the live provider.
func NewFrankfurter(logger *slog.Logger) *Frankfurter {
	return &Frankfurter{logger: logger, client: &http.Client{Timeout: 5 * time.Second}, now: time.Now}
}

// Quote returns the latest rate for the pair, crossed through the US dollar.
func (f *Frankfurter) Quote(ctx context.Context, from, to string) (Quote, error) {
	from, to = strings.ToUpper(from), strings.ToUpper(to)
	fromDigits, errFrom := locale.MinorDigits(from)
	toDigits, errTo := locale.MinorDigits(to)
	if errFrom != nil || errTo != nil {
		return Quote{}, ErrNoRate
	}
	table, fetchedAt, err := f.table(ctx)
	if err != nil {
		return Quote{}, err
	}
	a, okFrom := table[from]
	b, okTo := table[to]
	if !okFrom || !okTo {
		return Quote{}, ErrNoRate
	}
	return Quote{
		From: from, To: to,
		Rate:      ratio(b.rate / a.rate * math.Pow10(toDigits-fromDigits)),
		AsOf:      min(a.day, b.day),
		FetchedAt: fetchedAt,
	}, nil
}

// table returns the current table, reading the source when it is over an hour old.
func (f *Frankfurter) table(ctx context.Context) (map[string]dayRate, time.Time, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if now := f.now(); !now.Before(f.nextTry) {
		// One caller hanging up must not fail the read for the others waiting on it.
		table, err := f.fetch(context.WithoutCancel(ctx))
		if err != nil {
			f.nextTry = now.Add(retryAfter)
			f.logger.Warn("exchange rates could not be refreshed", "error", err, "lastFetchedAt", f.fetchedAt)
		} else {
			f.perUSD, f.fetchedAt, f.nextTry = table, now, now.Add(refreshEvery)
		}
	}
	if f.perUSD == nil {
		return nil, time.Time{}, ErrUnavailable
	}
	return f.perUSD, f.fetchedAt, nil
}

func (f *Frankfurter) fetch(ctx context.Context) (map[string]dayRate, error) {
	url := f.URL
	if url == "" {
		url = "https://api.frankfurter.dev"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url+"/v2/rates?base=USD", nil)
	if err != nil {
		return nil, err
	}
	res, err := f.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", res.StatusCode)
	}
	var rows []struct {
		Date, Base, Quote string
		Rate              float64
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&rows); err != nil {
		return nil, err
	}
	table := map[string]dayRate{}
	for _, r := range rows {
		if _, err := time.Parse(time.DateOnly, r.Date); err == nil && r.Base == "USD" && r.Rate > 0 {
			table[r.Quote] = dayRate{r.Rate, r.Date}
		}
	}
	if len(table) == 0 {
		return nil, errors.New("no usable rates in the answer")
	}
	return table, nil
}

// ratio writes v as whole numbers with seven significant digits, small enough
// for the app to multiply amounts by without losing precision.
func ratio(v float64) model.Rate {
	den := math.Pow10(max(0, 6-int(math.Floor(math.Log10(v)))))
	n, d := int64(math.Round(v*den)), int64(den)
	g := gcd(n, d)
	return model.Rate{Numerator: n / g, Denominator: d / g}
}

func gcd(a, b int64) int64 {
	for b != 0 {
		a, b = b, a%b
	}
	return a
}
