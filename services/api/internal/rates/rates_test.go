package rates

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/model"
)

const body = `[
	{"date":"2026-12-21","base":"USD","quote":"USD","rate":1.0},
	{"date":"2026-12-21","base":"USD","quote":"VND","rate":25000},
	{"date":"2026-12-19","base":"USD","quote":"INR","rate":92.25},
	{"date":"2026-12-21","base":"USD","quote":"JPY","rate":150},
	{"date":"2026-12-21","base":"USD","quote":"THB","rate":0}
]`

// source is a stand-in for the live service that can be switched off.
type source struct {
	calls int
	down  bool
	body  string
}

func start(t *testing.T) (*Frankfurter, *source, *time.Time) {
	t.Helper()
	src := &source{body: body}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		src.calls++
		if src.down || r.URL.Path != "/v2/rates" || r.URL.Query().Get("base") != "USD" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		_, _ = w.Write([]byte(src.body))
	}))
	t.Cleanup(srv.Close)
	clock := time.Date(2026, 12, 21, 23, 0, 0, 0, time.UTC)
	f := NewFrankfurter(slog.New(slog.DiscardHandler))
	f.URL, f.now = srv.URL, func() time.Time { return clock }
	return f, src, &clock
}

func TestQuote(t *testing.T) {
	f, src, clock := start(t)
	ctx := context.Background()
	for _, c := range []struct {
		from, to string
		want     model.Rate
		day      string
	}{
		{"usd", "VND", model.Rate{Numerator: 250, Denominator: 1}, "2026-12-21"},               // 100 cents -> 25,000 dong
		{"VND", "INR", model.Rate{Numerator: 369, Denominator: 1000}, "2026-12-19"},            // 1 dong -> 0.369 paise, as old as the older side
		{"INR", "VND", model.Rate{Numerator: 2_710_027, Denominator: 1_000_000}, "2026-12-19"}, // 1 paisa -> 2.71 dong
		{"JPY", "USD", model.Rate{Numerator: 6_666_667, Denominator: 10_000_000}, "2026-12-21"},
		{"INR", "INR", model.Rate{Numerator: 1, Denominator: 1}, "2026-12-19"},
	} {
		q, err := f.Quote(ctx, c.from, c.to)
		if err != nil || q.Rate != c.want || q.AsOf != c.day || !q.FetchedAt.Equal(*clock) {
			t.Errorf("%s>%s: %+v, %v", c.from, c.to, q, err)
		}
	}
	// Not a currency, not in the table, and a row with a rate of zero.
	for _, to := range []string{"XQX", "EUR", "THB"} {
		if _, err := f.Quote(ctx, "USD", to); !errors.Is(err, ErrNoRate) {
			t.Errorf("USD>%s: %v", to, err)
		}
	}
	if src.calls != 1 {
		t.Errorf("one table should serve every pair, asked %d times", src.calls)
	}
}

func TestRefreshAndOutage(t *testing.T) {
	f, src, clock := start(t)
	ctx := context.Background()
	quote := func() Quote {
		t.Helper()
		q, err := f.Quote(ctx, "USD", "VND")
		if err != nil {
			t.Fatal(err)
		}
		return q
	}
	first := quote().FetchedAt

	*clock = clock.Add(59 * time.Minute)
	if quote(); src.calls != 1 {
		t.Fatalf("asked again within the hour: %d calls", src.calls)
	}
	src.body = `[{"date":"2026-12-22","base":"USD","quote":"USD","rate":1},{"date":"2026-12-22","base":"USD","quote":"VND","rate":26000}]`
	*clock = clock.Add(time.Minute)
	if q := quote(); src.calls != 2 || q.Rate.Numerator != 260 || q.AsOf != "2026-12-22" || !q.FetchedAt.After(first) {
		t.Fatalf("after an hour: %d calls, %+v", src.calls, q)
	}

	// Down: the last table stays, with its own time, and the source is asked once a minute at most.
	src.down = true
	last := *clock
	*clock = clock.Add(2 * time.Hour)
	for range 3 {
		if q := quote(); q.Rate.Numerator != 260 || !q.FetchedAt.Equal(last) {
			t.Fatalf("during an outage: %+v", q)
		}
	}
	if src.calls != 3 {
		t.Errorf("asked %d times", src.calls)
	}
	src.down = false
	*clock = clock.Add(time.Minute)
	if q := quote(); !q.FetchedAt.Equal(*clock) {
		t.Errorf("did not recover: %+v", q)
	}
}

func TestNoTableYet(t *testing.T) {
	for name, set := range map[string]func(*source){
		"down":  func(s *source) { s.down = true },
		"junk":  func(s *source) { s.body = "<html>" },
		"empty": func(s *source) { s.body = "[]" },
	} {
		f, src, _ := start(t)
		set(src)
		for range 2 {
			if _, err := f.Quote(context.Background(), "USD", "VND"); !errors.Is(err, ErrUnavailable) {
				t.Errorf("%s: %v", name, err)
			}
		}
		if src.calls != 1 {
			t.Errorf("%s: asked %d times in a minute", name, src.calls)
		}
	}
}
