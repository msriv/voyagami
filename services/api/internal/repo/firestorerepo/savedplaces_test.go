package firestorerepo

import (
	"errors"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

func TestSavedPlaces(t *testing.T) {
	client := testClient(t)
	trips, saved := NewTrips(client), NewSavedPlaces(client)
	ctx := testCtx(t)
	trip, _ := newOwnedTrip(t, trips, "2026-11-21", "2026-11-29")

	lake := model.SavedPlace{Place: model.PlaceRef{Name: "Hoan Kiem Lake", Lat: 21.0288, Lng: 105.8522, Category: "sights"}, Note: "at dawn", SavedBy: "u1"}
	first, err := saved.Save(ctx, trip.ID, lake)
	if err != nil {
		t.Fatal(err)
	}
	lake.SavedBy = "u2"
	again, err := saved.Save(ctx, trip.ID, lake)
	if err != nil || again.SavedBy != "u1" || !again.SavedAt.Equal(first.SavedAt) {
		t.Fatalf("second save: %+v, %v", again, err)
	}
	if _, err := saved.Save(ctx, trip.ID, model.SavedPlace{Place: model.PlaceRef{PlaceID: "pl1", Name: "Temple"}, SavedBy: "u2"}); err != nil {
		t.Fatal(err)
	}
	list, err := saved.List(ctx, trip.ID)
	if err != nil || len(list) != 2 || list[0].Place.PlaceID != "pl1" || list[1].Place != lake.Place || list[1].Note != "at dawn" {
		t.Fatalf("list: %+v, %v", list, err)
	}
	for range 2 {
		if err := saved.Delete(ctx, trip.ID, first.ID()); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := saved.Get(ctx, trip.ID, first.ID()); !errors.Is(err, repo.ErrNotFound) {
		t.Fatalf("after delete: %v", err)
	}
}
