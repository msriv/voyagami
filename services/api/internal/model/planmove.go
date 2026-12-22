package model

import "time"

// MoveTo works out what new dates mean for the plan. It returns the dates to store and how many
// days every stop moves. The app shows the same thing before saving: planShift in
// apps/mobile/src/trips/dates.ts, tested with the same cases.
//
//   - A trip that goes somewhere else in the calendar takes its plan with it: day 2 stays day 2.
//   - A trip that only gets longer or shorter at either end leaves the plan where it is. Stops can
//     end up outside the dates. They are kept, and the itinerary still shows them.
//   - A trip whose dates are no longer fixed keeps its plan, and remembers where it started.
//
// firstStop is the day of the earliest stop, or empty.
func (d TripDates) MoveTo(next TripDates, firstStop string) (TripDates, int) {
	next.PlanStart = ""
	from := d.Start
	if from == "" {
		from = d.PlanStart
	}
	if next.Start == "" {
		next.PlanStart = from
		return next, 0
	}
	if d.Start != "" && (d.within(next) || next.within(d)) {
		return next, 0
	}
	if from == "" {
		// The plan was made before the trip ever had dates.
		if firstStop == "" || (firstStop >= next.Start && firstStop <= next.End) {
			return next, 0
		}
		from = firstStop
	}
	return next, daysFrom(from, next.Start)
}

func (d TripDates) within(o TripDates) bool { return d.Start >= o.Start && d.End <= o.End }

// daysFrom counts the days from a to b, negative when b is earlier. Both must be real dates.
func daysFrom(a, b string) int {
	from, _ := time.Parse(time.DateOnly, a)
	to, _ := time.Parse(time.DateOnly, b)
	return int(to.Sub(from).Hours() / 24)
}

// AddDays moves a YYYY-MM-DD day. Anything else comes back as it was.
func AddDays(date string, n int) string {
	t, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return date
	}
	return t.AddDate(0, 0, n).Format(time.DateOnly)
}
