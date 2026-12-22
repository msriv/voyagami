package firestorerepo

import (
	"slices"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/model"
)

func TestNewDatesNeverLoseAStop(t *testing.T) {
	client := testClient(t)
	trips, stops := NewTrips(client), NewStops(client)
	ctx := testCtx(t)
	trip, _ := newOwnedTrip(t, trips, "2027-05-03", "2027-05-10")
	add := func(name, date, order string) string {
		st, err := stops.Create(ctx, model.Stop{ID: model.NewID(), TripID: trip.ID, Date: date, Order: order, TimeZone: "Asia/Tokyo",
			Place: model.PlaceRef{Name: name}, StartLocal: "09:30", Note: "Keep me"})
		if err != nil {
			t.Fatal(err)
		}
		return st.ID
	}
	add("Temple", "2027-05-04", "a")
	add("Lunch", "2027-05-04", "b")
	add("Pass", "2027-05-10", "a")
	gone := add("Removed", "2027-05-05", "a")
	if _, err := stops.Update(ctx, trip.ID, gone, model.StopPatch{Deleted: true}); err != nil {
		t.Fatal(err)
	}

	for _, step := range []struct {
		name  string
		dates model.TripDates
		want  []string
	}{
		{"moved two days later", model.TripDates{Start: "2027-05-05", End: "2027-05-12"}, []string{"2027-05-06 Temple", "2027-05-06 Lunch", "2027-05-12 Pass"}},
		{"the same again", model.TripDates{Start: "2027-05-05", End: "2027-05-12"}, []string{"2027-05-06 Temple", "2027-05-06 Lunch", "2027-05-12 Pass"}},
		{"shorter, one stop left outside", model.TripDates{Start: "2027-05-05", End: "2027-05-08"}, []string{"2027-05-06 Temple", "2027-05-06 Lunch", "2027-05-12 Pass"}},
		{"no fixed dates", model.TripDates{Flexible: &model.FlexibleDates{Days: 4}}, []string{"2027-05-06 Temple", "2027-05-06 Lunch", "2027-05-12 Pass"}},
		{"fixed dates again", model.TripDates{Start: "2027-06-01", End: "2027-06-08"}, []string{"2027-06-02 Temple", "2027-06-02 Lunch", "2027-06-08 Pass"}},
	} {
		if _, err := trips.Update(ctx, trip.ID, model.TripPatch{Dates: &step.dates}); err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		list, err := stops.List(ctx, trip.ID)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, s := range list {
			got = append(got, s.Date+" "+s.Place.Name)
			if s.StartLocal != "09:30" || s.Note != "Keep me" {
				t.Errorf("%s: %s lost its time or note: %+v", step.name, s.Place.Name, s)
			}
		}
		if !slices.Equal(got, step.want) {
			t.Errorf("%s: plan is %v, want %v", step.name, got, step.want)
		}
	}
	if tr, err := trips.Get(ctx, trip.ID); err != nil || tr.Dates.PlanStart != "" || tr.Dates.Flexible != nil {
		t.Errorf("after fixing the dates: %+v, %v", tr.Dates, err)
	}
}
