package placesimport

import (
	"regexp"
	"strings"

	"github.com/msriv/voyagami/services/api/internal/model"
)

var weekdays = []string{"mon", "tue", "wed", "thu", "fri", "sat", "sun"}

var osmDays = map[string]int{"Mo": 0, "Tu": 1, "We": 2, "Th": 3, "Fr": 4, "Sa": 5, "Su": 6}

var span = regexp.MustCompile(`^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$`)

// parseHours reads the common shapes of an OpenStreetMap opening_hours value:
// "24/7", "08:00-22:00", "Mo-Fr 08:00-11:30,13:30-17:00; Sa,Su 09:00-12:00" and
// "Mo off". Anything else (seasons, holidays, sunrise) gives nil, which means
// unknown: a wrong "closed" is worse than no answer.
func parseHours(s string) []model.OpeningPeriod {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	if s == "24/7" {
		s = "00:00-24:00"
	}
	byDay := map[int][]model.OpeningPeriod{}
	for _, rule := range strings.Split(s, ";") {
		rule = strings.TrimSpace(rule)
		if rule == "" {
			continue
		}
		days, times := []int{0, 1, 2, 3, 4, 5, 6}, rule
		if rule[0] < '0' || rule[0] > '9' {
			var spec string
			var ok bool
			// "Mo, We 08:00-10:00": days may hold spaces after commas.
			spec, times, ok = strings.Cut(strings.ReplaceAll(rule, ", ", ","), " ")
			if !ok {
				return nil
			}
			if days = parseDays(spec); days == nil {
				return nil
			}
		}
		var periods [][2]string
		if t := strings.TrimSpace(times); t != "off" && t != "closed" {
			for _, part := range strings.Split(t, ",") {
				m := span.FindStringSubmatch(strings.TrimSpace(part))
				if m == nil {
					return nil
				}
				from, to := clock(m[1]), clock(m[2])
				if from == "" || to == "" {
					return nil
				}
				periods = append(periods, [2]string{from, to})
			}
		}
		for _, d := range days { // a later rule replaces an earlier one for its days
			byDay[d] = nil
			for _, p := range periods {
				byDay[d] = append(byDay[d], model.OpeningPeriod{Day: weekdays[d], Open: p[0], Close: p[1]})
			}
		}
	}
	var out []model.OpeningPeriod
	for d := range weekdays {
		out = append(out, byDay[d]...)
	}
	return out
}

func parseDays(spec string) []int {
	var out []int
	for _, part := range strings.Split(spec, ",") {
		from, to, ranged := strings.Cut(part, "-")
		a, ok := osmDays[from]
		if !ok {
			return nil
		}
		b := a
		if ranged {
			if b, ok = osmDays[to]; !ok {
				return nil
			}
		}
		for d := a; ; d = (d + 1) % 7 {
			out = append(out, d)
			if d == b {
				break
			}
		}
	}
	return out
}

// clock turns "8:00" into "08:00". Midnight at the end of the day becomes 23:59,
// because the catalogue's times stop there.
func clock(s string) string {
	if len(s) == 4 {
		s = "0" + s
	}
	switch {
	case s == "24:00":
		return "23:59"
	case s > "23:59" || s[3:] > "59":
		return ""
	}
	return s
}
