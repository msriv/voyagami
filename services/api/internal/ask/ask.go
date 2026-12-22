// Package ask picks catalogue places for a request with a language model and
// spreads them over the trip's days. The model only picks from the places it is
// given, and everything it returns is checked against that list before anyone sees it.
package ask

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/msriv/voyagami/services/api/internal/facts"
)

// Limits on what goes in and what comes out.
const (
	MaxPrompt   = 1000 // runes, matches the API
	MaxDays     = 14
	MaxPlaces   = 10
	MaxNoteRune = 160
)

// Place is a catalogue place the model may pick.
type Place struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Group string   `json:"group"`
	City  string   `json:"city,omitempty"`
	Tags  []string `json:"tags,omitempty"`
	// Story is what we know about it from an open source, empty when nothing.
	Story string `json:"story,omitempty"`
	// Unusual is 1 to 5, zero without a story.
	Unusual int `json:"unusual,omitempty"`
	// Famous marks the sights every guidebook has.
	Famous bool `json:"famous,omitempty"`
}

// Input is one request. Prompt is the person's words and is treated as data.
type Input struct {
	Prompt string
	Lang   string
	Places []Place
	// Days is how long the trip is, zero when it has no dates.
	Days int
	// Cities says where the trip is on the days that already have stops, by day number.
	Cities map[int]string
}

// Item is one place on one day.
type Item struct {
	PlaceID string `json:"placeId"`
	Note    string `json:"note"`
	// WildCard is the one place the person would least expect.
	WildCard bool `json:"wildCard"`
}

// Day is one day of the draft, numbered from 1.
type Day struct {
	Day   int    `json:"day"`
	Items []Item `json:"items"`
}

// Usage is what the call cost, for logs. It never holds text.
type Usage struct {
	InputTokens  int
	OutputTokens int
}

// Drafter makes a draft.
type Drafter interface {
	Draft(ctx context.Context, in Input) ([]Day, Usage, error)
}

// Clean keeps only what the person may see: places that were offered, each at
// most once, on days the trip has, with short notes that hold no made-up
// number. Days come back in order, and exactly one place is the wild card.
func Clean(in Input, raw []Day) []Day {
	known := make(map[string]Place, len(in.Places))
	for _, p := range in.Places {
		known[p.ID] = p
	}
	last := MaxDays
	if in.Days > 0 {
		last = min(in.Days, MaxDays)
	}
	byDay := map[int][]Item{}
	seen := map[string]bool{}
	var wild string
	for _, d := range raw {
		if d.Day < 1 {
			continue
		}
		day := min(d.Day, last)
		for _, it := range d.Items {
			p, ok := known[it.PlaceID]
			if !ok || seen[it.PlaceID] || len(seen) == MaxPlaces {
				continue
			}
			seen[it.PlaceID] = true
			note := shorten(it.Note)
			if facts.UnknownNumber(note, p.Name+" "+p.Story+" "+in.Prompt) != "" {
				note = ""
			}
			if it.WildCard && wild == "" {
				wild = it.PlaceID
			}
			byDay[day] = append(byDay[day], Item{PlaceID: it.PlaceID, Note: note})
		}
	}
	if wild == "" { // the model named none, so the oddest one is it
		for _, p := range in.Places {
			if seen[p.ID] && (wild == "" || p.Unusual > known[wild].Unusual) {
				wild = p.ID
			}
		}
	}
	out := []Day{}
	for n := 1; n <= last; n++ {
		items := byDay[n]
		for i := range items {
			items[i].WildCard = items[i].PlaceID == wild
		}
		if len(items) > 0 {
			out = append(out, Day{Day: n, Items: items})
		}
	}
	return out
}

func shorten(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(s) <= MaxNoteRune {
		return s
	}
	r := []rune(s)
	return strings.TrimSpace(string(r[:MaxNoteRune-1])) + "…"
}
