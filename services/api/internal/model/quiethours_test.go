package model

import (
	"testing"
	"time"
)

func TestQuietHoursContains(t *testing.T) {
	night := QuietHours{Enabled: true, Start: "22:00", End: "07:00"}
	lunch := QuietHours{Enabled: true, Start: "12:00", End: "13:30"}
	at := func(h, m int) time.Time { return time.Date(2026, 1, 1, h, m, 0, 0, time.UTC) }
	for _, c := range []struct {
		q    QuietHours
		t    time.Time
		want bool
	}{
		{night, at(23, 0), true},
		{night, at(3, 0), true},
		{night, at(7, 0), false},
		{night, at(21, 59), false},
		{lunch, at(13, 0), true},
		{lunch, at(13, 30), false},
		{QuietHours{Start: "22:00", End: "07:00"}, at(23, 0), false}, // disabled
	} {
		if got := c.q.Contains(c.t, time.UTC); got != c.want {
			t.Errorf("%+v at %s = %v, want %v", c.q, c.t.Format("15:04"), got, c.want)
		}
	}
}

func TestUserPatchQuietHoursAndMutes(t *testing.T) {
	bad := []UserPatch{
		{QuietHours: &QuietHours{Enabled: true, Start: "25:00", End: "07:00"}},
		{QuietHours: &QuietHours{Enabled: true, Start: "22:00", End: "22:00"}},
		{TimeZone: ptr("Mars/Olympus")},
		{MutedTrips: ptr(make([]string, MaxMutedTrips+1))},
	}
	for _, p := range bad {
		if p.Validate() == nil {
			t.Errorf("%+v should be refused", p)
		}
	}
	ok := UserPatch{QuietHours: &QuietHours{Start: "22:00", End: "07:00"}, TimeZone: ptr("Asia/Kolkata"), MutedTrips: ptr([]string{"t1"})}
	if err := ok.Validate(); err != nil {
		t.Error(err)
	}
}

func ptr[T any](v T) *T { return &v }
