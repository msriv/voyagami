package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/climate"
)

// fakeClimate knows the northern half of the world only.
type fakeClimate struct{}

func (fakeClimate) Normals(_ context.Context, lat, _ float64) (climate.Normals, error) {
	if lat < 0 {
		return climate.Normals{}, climate.ErrUnavailable
	}
	return climate.Normals{0: 16.4, 11: 17.7}, nil
}

func TestGetClimate(t *testing.T) {
	v := tokenVerifier{"owner": "u-owner"}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithClimate(fakeClimate{}))
	rec := call(h, "GET", "/v1/climate?lat=21&lng=105.9", "owner", "")
	var got api.Climate
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != 200 || len(got.AverageC) != 12 || got.AverageC[0] != 16.4 || got.AverageC[11] != 17.7 {
		t.Fatalf("usual temperatures: %d %s", rec.Code, rec.Body)
	}
	for target, want := range map[string]int{
		"/v1/climate?lat=21": 400, "/v1/climate?lat=91&lng=0": 400, "/v1/climate?lat=0&lng=181": 400, "/v1/climate?lat=NaN&lng=1": 400, "/v1/climate?lat=-8&lng=115": 503,
	} {
		if rec := call(h, "GET", target, "owner", ""); rec.Code != want {
			t.Errorf("%s: %d, want %d", target, rec.Code, want)
		}
	}
	if rec := call(h, "GET", "/v1/climate?lat=21&lng=105.9", "", ""); rec.Code != 401 {
		t.Errorf("no token: %d", rec.Code)
	}
	if rec := call(NewHandler(slog.New(slog.DiscardHandler), v), "GET", "/v1/climate?lat=21&lng=105.9", "owner", ""); rec.Code != 503 {
		t.Errorf("without provider: %d", rec.Code)
	}
}
