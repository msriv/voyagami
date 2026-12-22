package climate

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const hanoi = `{"properties":{"parameter":{"T2M":{"JAN":16.4,"FEB":18,"MAR":20.7,"APR":24.5,"MAY":27.6,"JUN":29.1,"JUL":28.8,"AUG":28.2,"SEP":27,"OCT":24.7,"NOV":21.4,"DEC":17.7,"ANN":23.7}}}}`

func TestNormals(t *testing.T) {
	calls, status, body := 0, http.StatusOK, hanoi
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if q := r.URL.Query(); r.URL.Path != "/api/temporal/climatology/point" || q.Get("latitude") != "21.0" || q.Get("longitude") != "106.0" || q.Get("parameters") != "T2M" {
			t.Errorf("asked for %s", r.URL)
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	defer srv.Close()
	now := time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC)
	p := NewNASAPower(slog.New(slog.DiscardHandler))
	p.URL, p.now = srv.URL, func() time.Time { return now }

	status = http.StatusBadGateway
	for range 2 { // the second one waits instead of asking a source that is down
		if _, err := p.Normals(context.Background(), 21.03, 105.85); !errors.Is(err, ErrUnavailable) {
			t.Fatalf("source down: %v", err)
		}
	}
	if calls != 1 {
		t.Fatalf("%d calls while down, want 1", calls)
	}

	now, status, body = now.Add(2*retryAfter), http.StatusOK, `{"properties":{"parameter":{"T2M":{"JAN":-999}}}}`
	if _, err := p.Normals(context.Background(), 21.03, 105.85); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("missing value: %v", err)
	}

	now, body = now.Add(2*retryAfter), hanoi
	for _, at := range [][2]float64{{21.03, 105.85}, {20.95, 106.1}} { // same cell
		got, err := p.Normals(context.Background(), at[0], at[1])
		if err != nil || got[0] != 16.4 || got[11] != 17.7 {
			t.Fatalf("%v: %v %v", at, got, err)
		}
	}
	if calls != 3 {
		t.Errorf("%d calls, want 3: a cell is read once", calls)
	}
}
