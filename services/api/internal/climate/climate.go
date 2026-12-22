// Package climate answers "how warm is it usually there in that month", from
// long-term averages. It is not a forecast.
package climate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"sync"
	"time"
)

// ErrUnavailable means the source could not be read.
var ErrUnavailable = errors.New("climate: source unavailable")

// Normals are the usual temperatures of the twelve months in Celsius, January first.
type Normals [12]float64

// Provider looks up the usual temperatures around a point.
type Provider interface {
	Normals(ctx context.Context, lat, lng float64) (Normals, error)
}

const (
	cell       = 0.5 // degrees: about the size of the source's own grid
	retryAfter = time.Minute
	maxCells   = 5000
)

var months = [12]string{"JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"}

// NASAPower reads the climatology of NASA POWER (power.larc.nasa.gov): free, no
// key, CC BY 4.0. Averages do not change, so each cell is read once.
// shortcut: cells are kept per instance, so a new instance reads them again; store them if the source gets slow.
type NASAPower struct {
	URL    string // empty means the public service
	logger *slog.Logger
	client *http.Client
	now    func() time.Time

	mu      sync.Mutex
	cells   map[[2]float64]Normals
	nextTry time.Time
}

// NewNASAPower returns the live provider.
func NewNASAPower(logger *slog.Logger) *NASAPower {
	return &NASAPower{logger: logger, client: &http.Client{Timeout: 10 * time.Second}, now: time.Now, cells: map[[2]float64]Normals{}}
}

// Normals returns the usual temperatures of the cell the point is in.
func (n *NASAPower) Normals(ctx context.Context, lat, lng float64) (Normals, error) {
	at := [2]float64{math.Round(lat/cell) * cell, math.Round(lng/cell) * cell}
	n.mu.Lock()
	got, ok := n.cells[at]
	wait := n.now().Before(n.nextTry)
	n.mu.Unlock()
	if ok {
		return got, nil
	}
	if wait {
		return Normals{}, ErrUnavailable
	}
	got, err := n.fetch(ctx, at)
	n.mu.Lock()
	defer n.mu.Unlock()
	if err != nil {
		if ctx.Err() == nil { // the caller hanging up says nothing about the source
			n.nextTry = n.now().Add(retryAfter)
			n.logger.Warn("usual temperatures could not be read", "error", err)
		}
		return Normals{}, ErrUnavailable
	}
	if len(n.cells) >= maxCells {
		clear(n.cells)
	}
	n.cells[at] = got
	return got, nil
}

func (n *NASAPower) fetch(ctx context.Context, at [2]float64) (Normals, error) {
	base := n.URL
	if base == "" {
		base = "https://power.larc.nasa.gov"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(
		"%s/api/temporal/climatology/point?parameters=T2M&community=AG&format=JSON&latitude=%.1f&longitude=%.1f", base, at[0], at[1]), nil)
	if err != nil {
		return Normals{}, err
	}
	res, err := n.client.Do(req)
	if err != nil {
		return Normals{}, errors.New("request failed") // the error itself would log the address
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return Normals{}, fmt.Errorf("HTTP %d", res.StatusCode)
	}
	var body struct {
		Properties struct {
			Parameter struct {
				T2M map[string]float64
			}
		}
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body); err != nil {
		return Normals{}, err
	}
	var out Normals
	for i, m := range months {
		v, ok := body.Properties.Parameter.T2M[m]
		if !ok || v < -90 || v > 60 { // -999 stands for a missing value
			return Normals{}, fmt.Errorf("no usable value for %s", m)
		}
		out[i] = v
	}
	return out, nil
}
