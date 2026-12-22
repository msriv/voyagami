package firestorerepo

import (
	"fmt"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/cityload"
)

func TestCityLoads(t *testing.T) {
	client := testClient(t)
	s, ctx := NewCityLoads(client), testCtx(t)
	run := fmt.Sprint(time.Now().UnixNano())
	// Far ahead, so the day's counts start at zero whatever ran before.
	now := time.Now().AddDate(1, 0, 0).UTC().Truncate(24 * time.Hour).Add(time.Hour)
	city := func(n int) cities.City {
		return cities.City{ID: fmt.Sprintf("t%s-%d", run, n), Lat: 1, Lng: float64(n)}
	}
	claim := func(n int, uid string, at time.Time) bool {
		t.Helper()
		ok, err := s.Claim(ctx, city(n), uid, at)
		if err != nil {
			t.Fatal(err)
		}
		return ok
	}
	if _, err := client.Collection(cityLoadsCollection).Doc(cityLoadsToday).Delete(ctx); err != nil {
		t.Fatal(err)
	}
	if !claim(0, "a", now) || claim(0, "b", now) {
		t.Error("a city must be claimed once")
	}
	if at, err := s.Running(ctx, now.Add(-time.Minute)); err != nil || len(at) != 1 {
		t.Errorf("running %v, %v", at, err)
	}
	if !claim(0, "b", now.Add(cityload.Stale+time.Minute)) {
		t.Error("a dead load must be claimable")
	}
	if err := s.Finish(ctx, city(0).ID, false, now); err != nil {
		t.Fatal(err)
	}
	if claim(0, "b", now.Add(time.Hour)) || !claim(0, "b", now.Add(cityload.RetryAfter+time.Minute)) {
		t.Error("a failed load must rest first")
	}
	if err := s.Finish(ctx, city(0).ID, true, now); err != nil {
		t.Fatal(err)
	}
	if claim(0, "b", now.Add(20*time.Hour)) {
		t.Error("a loaded city must stay loaded")
	}

	// So far today: one by a, two by b.
	for n := 1; n < cityload.PerPerson; n++ {
		if !claim(n, "a", now) {
			t.Fatalf("city %d refused", n)
		}
	}
	if claim(50, "a", now) {
		t.Error("one person went over their cap")
	}
	n := 60
	for total := cityload.PerPerson + 2; total < cityload.PerDay; total++ {
		n++
		if !claim(n, fmt.Sprint("u", n), now) {
			t.Fatalf("total %d refused", total)
		}
	}
	if claim(80, "z", now) {
		t.Error("the day went over its cap")
	}
	if !claim(80, "a", now.Add(24*time.Hour)) {
		t.Error("a new day must start at zero")
	}
}
