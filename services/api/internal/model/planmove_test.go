package model

import "testing"

// The same cases are in apps/mobile/src/trips/dates.test.ts, so the app never promises something else.
func TestMoveTo(t *testing.T) {
	fixed := func(start, end string) TripDates { return TripDates{Start: start, End: end} }
	flexible := func(planStart string) TripDates {
		return TripDates{Flexible: &FlexibleDates{Days: 7}, PlanStart: planStart}
	}
	for _, c := range []struct {
		name      string
		old, next TripDates
		firstStop string
		shift     int
		planStart string
	}{
		{"moved later", fixed("2027-05-03", "2027-05-10"), fixed("2027-05-05", "2027-05-12"), "2027-05-04", 2, ""},
		{"moved earlier, over a month end", fixed("2027-05-03", "2027-05-10"), fixed("2027-04-28", "2027-05-05"), "2027-05-04", -5, ""},
		{"moved over a leap day", fixed("2028-02-27", "2028-02-28"), fixed("2028-03-01", "2028-03-02"), "2028-02-27", 3, ""},
		{"moved and shorter", fixed("2027-05-03", "2027-05-10"), fixed("2027-06-01", "2027-06-03"), "2027-05-03", 29, ""},
		{"same dates again", fixed("2027-05-03", "2027-05-10"), fixed("2027-05-03", "2027-05-10"), "2027-05-04", 0, ""},
		{"a day added in front", fixed("2027-05-03", "2027-05-10"), fixed("2027-05-02", "2027-05-10"), "2027-05-04", 0, ""},
		{"shorter at both ends", fixed("2027-05-03", "2027-05-10"), fixed("2027-05-05", "2027-05-08"), "2027-05-03", 0, ""},
		{"fixed to flexible", fixed("2027-05-03", "2027-05-10"), flexible(""), "2027-05-04", 0, "2027-05-03"},
		{"flexible stays flexible", flexible("2027-05-03"), flexible(""), "2027-05-04", 0, "2027-05-03"},
		{"flexible to fixed", flexible("2027-05-03"), fixed("2027-06-01", "2027-06-07"), "2027-05-04", 29, ""},
		{"first dates, no plan", flexible(""), fixed("2027-06-01", "2027-06-07"), "", 0, ""},
		{"first dates, plan already inside", flexible(""), fixed("2027-06-01", "2027-06-07"), "2027-06-02", 0, ""},
		{"first dates, plan elsewhere", flexible(""), fixed("2027-06-01", "2027-06-07"), "2027-05-31", 1, ""},
	} {
		got, shift := c.old.MoveTo(c.next, c.firstStop)
		if shift != c.shift || got.PlanStart != c.planStart || got.Start != c.next.Start || got.End != c.next.End {
			t.Errorf("%s: %+v moved by %d, want %d and plan start %q", c.name, got, shift, c.shift, c.planStart)
		}
	}
}

func TestAddDays(t *testing.T) {
	if got := AddDays("2027-04-30", 1); got != "2027-05-01" {
		t.Error(got)
	}
	if got := AddDays("nope", 1); got != "nope" {
		t.Error(got)
	}
}
