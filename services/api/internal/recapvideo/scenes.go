package recapvideo

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/recap"
)

const (
	sceneSeconds = 3
	// maxScenes keeps a full length video near three minutes.
	//
	// shortcut: a longer trip shows a fair pick of its moments, raise it when
	// videos no longer render inside the API's own service.
	maxScenes = 60
)

// scene is one still of the video: a photo, or a plain colour, with words on it.
type scene struct {
	photo  string // object in the media bucket, "" for a plain card
	credit string // who made an open photo, which its licence asks us to show
	label  string // small line above the title
	title  string
	text   string
}

// placePhoto is a stop's photo from our catalogue.
type placePhoto struct{ object, credit string }

// story is what a video is made from. Entries are only those the whole crew sees.
type story struct {
	trip    model.Trip
	stops   []model.Stop
	entries []model.JournalEntry
	photos  map[string]placePhoto // by catalogue place
	facts   recap.Result
}

// scenes tells the trip in order: a cover, each day in the crew's own photos
// and words or else its places, the numbers, and a goodbye. maxSeconds is -1
// for no cap; days are thinned out evenly when they do not all fit.
func scenes(s story, maxSeconds int) []scene {
	cover := scene{label: dateRange(s.trip.Dates), title: s.trip.Title}
	var middle []scene
	byDate := map[string][]model.Stop{}
	for _, st := range s.stops {
		byDate[st.Date] = append(byDate[st.Date], st)
	}
	entries := map[string][]model.JournalEntry{}
	for _, e := range s.entries {
		entries[e.Date] = append(entries[e.Date], e)
	}
	dates := make([]string, 0, len(byDate)+len(entries))
	for d := range byDate {
		dates = append(dates, d)
	}
	for d := range entries {
		if byDate[d] == nil {
			dates = append(dates, d)
		}
	}
	sort.Strings(dates)
	for i, date := range dates {
		label := dayLabel(s.trip.Dates.Start, date, i+1)
		var day []scene
		for _, e := range entries[date] {
			own := scene{label: label, title: e.Title, text: snippet(e.Text)}
			for _, id := range e.PhotoIDs {
				own.photo = e.Photo(s.trip.ID, id)
				day = append(day, own)
				own.title, own.text = "", "" // said once, on the first photo
			}
			if len(e.PhotoIDs) == 0 && (own.title != "" || own.text != "") {
				day = append(day, own)
			}
		}
		if len(day) == 0 {
			for _, st := range byDate[date] {
				p := s.photos[st.Place.PlaceID]
				if p.object == "" && len(day) > 0 {
					continue // one plain card a day is enough
				}
				day = append(day, scene{photo: p.object, credit: p.credit, label: label, title: st.Place.Name})
			}
		}
		middle = append(middle, day...)
	}
	for _, m := range middle {
		if m.photo != "" {
			cover.photo, cover.credit = m.photo, m.credit
			break
		}
	}
	numbers := scene{label: "In numbers", title: numbersOf(s.facts)}
	room := maxScenes - 3
	if maxSeconds >= 0 {
		room = min(room, maxSeconds/sceneSeconds-3)
	}
	out := append([]scene{cover}, spread(middle, room)...)
	return append(out, numbers, scene{title: "Until the next one."})
}

// spread keeps n scenes, evenly picked, the first and the last among them.
func spread(all []scene, n int) []scene {
	if len(all) <= n {
		return all
	}
	if n < 1 {
		return nil
	}
	if n == 1 {
		return all[:1]
	}
	out := make([]scene, n)
	for i := range out {
		out[i] = all[int(math.Round(float64(i)*float64(len(all)-1)/float64(n-1)))]
	}
	return out
}

func numbersOf(r recap.Result) string {
	var lines []string
	add := func(n int, one, many string) {
		if n == 1 {
			lines = append(lines, "1 "+one)
		} else if n > 1 {
			lines = append(lines, fmt.Sprintf("%d %s", n, many))
		}
	}
	add(r.Days, "day", "days")
	add(r.Stops, "stop", "stops")
	add(r.Crew, "traveller", "travellers")
	add(int(r.DistanceMeters/1000), "km between stops", "km between stops")
	return strings.Join(lines, "\n")
}

// dayLabel says which day of the trip a date is, or n when the trip has no dates.
func dayLabel(start, date string, n int) string {
	d, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return ""
	}
	if s, err := time.Parse(time.DateOnly, start); err == nil && !d.Before(s) {
		n = int(d.Sub(s).Hours()/24) + 1
	}
	return fmt.Sprintf("Day %d · %s", n, d.Format("2 Jan"))
}

func dateRange(d model.TripDates) string {
	s, err1 := time.Parse(time.DateOnly, d.Start)
	e, err2 := time.Parse(time.DateOnly, d.End)
	if err1 != nil || err2 != nil {
		return ""
	}
	return s.Format("2 Jan") + " to " + e.Format("2 Jan 2006")
}

// snippet is the start of a journal text, cut at a word.
func snippet(text string) string {
	const most = 160
	r := []rune(strings.Join(strings.Fields(text), " "))
	if len(r) <= most {
		return string(r)
	}
	cut := string(r[:most])
	if i := strings.LastIndex(cut, " "); i > 0 {
		cut = cut[:i]
	}
	return strings.TrimRight(cut, ".,;: ") + "…"
}
