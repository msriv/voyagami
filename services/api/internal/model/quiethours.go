package model

import (
	"slices"
	"time"
)

// QuietHours is a daily window with no pushes, from Start to End ("HH:MM",
// 24-hour) in the person's own time zone. It may cross midnight.
type QuietHours struct {
	Enabled    bool
	Start, End string
}

// Contains reports whether t falls inside the window, read in loc. A disabled
// or malformed window contains nothing.
func (q QuietHours) Contains(t time.Time, loc *time.Location) bool {
	start, ok1 := clockMinutes(q.Start)
	end, ok2 := clockMinutes(q.End)
	if !q.Enabled || !ok1 || !ok2 || start == end {
		return false
	}
	local := t.In(loc)
	now := local.Hour()*60 + local.Minute()
	if start < end {
		return now >= start && now < end
	}
	return now >= start || now < end // crosses midnight
}

// Quiet reports whether the person's quiet hours cover t. An unknown time
// zone reads as UTC.
func (u User) Quiet(t time.Time) bool {
	loc := time.UTC
	if u.TimeZone != "" {
		if l, err := time.LoadLocation(u.TimeZone); err == nil {
			loc = l
		}
	}
	return u.QuietHours.Contains(t, loc)
}

// Muted reports whether the person muted this trip.
func (u User) Muted(tripID string) bool { return slices.Contains(u.MutedTrips, tripID) }

// MaxMutedTrips caps the muted-trip list.
const MaxMutedTrips = 200

func clockMinutes(s string) (int, bool) {
	t, err := time.Parse("15:04", s)
	if err != nil {
		return 0, false
	}
	return t.Hour()*60 + t.Minute(), true
}

func (q QuietHours) validate(p *problems) {
	_, ok1 := clockMinutes(q.Start)
	_, ok2 := clockMinutes(q.End)
	if !ok1 || !ok2 {
		p.addf("quietHours.start and quietHours.end must be HH:MM")
	} else if q.Enabled && q.Start == q.End {
		p.addf("quietHours.start and quietHours.end must differ")
	}
}
