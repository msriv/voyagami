package server

import (
	"context"
	"errors"
	"log/slog"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/ask"
	"github.com/msriv/voyagami/services/api/internal/bestorder"
	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// AskCounter counts a person's Ask drafts for the month.
type AskCounter interface {
	AddAskDraft(ctx context.Context, uid string, now time.Time) (int, error)
}

// WithAsk turns on Ask drafts. It also needs the catalogue, stops and trips.
func WithAsk(d ask.Drafter, c AskCounter) Option {
	return func(h *handlers) { h.asker, h.askCount = d, c }
}

const (
	msgNoAsk       = "Ask is not available right now."
	msgAskErr      = "We couldn't make a draft right now. Try again in a moment."
	msgAskLimit    = "The Free plan includes three Ask drafts a month. Plus lifts that."
	askRadius      = 15000
	askStories     = 90   // places with a story offered to the model, over all the trip's areas
	askPlain       = 40   // and places without one, for food, drink and shopping
	askFamous      = 20   // Wikipedias writing about a place that everyone knows
	askCityKm      = 30   // a stop this near a city's centre is in that city
	askPool        = 1000 // places looked at per area
	askDefaultLang = "en"
)

// CreateAskDraft asks the model to arrange nearby catalogue places into days.
// Nothing is saved and nothing is added to the trip.
func (h *handlers) CreateAskDraft(ctx context.Context, req api.CreateAskDraftRequestObject) (api.CreateAskDraftResponseObject, error) {
	id, err := identity(ctx, "CreateAskDraft")
	if err != nil {
		return nil, err
	}
	if h.asker == nil || h.catalog == nil || h.stops == nil || h.trips == nil {
		return api.CreateAskDraft503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoAsk))}, nil
	}
	role, err := h.myMembership(ctx, req.TripId, id.UserID)
	if errors.Is(err, repo.ErrNotFound) {
		return api.CreateAskDraft404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "No such trip."))}, nil
	} else if err != nil {
		return nil, err
	}
	if !model.Can(role, model.ActionEdit) {
		return api.CreateAskDraft403JSONResponse{ForbiddenJSONResponse: errForbidden(ctx)}, nil
	}
	if req.Body == nil {
		return api.CreateAskDraft400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "Tell us what you want.")}, nil
	}
	prompt := strings.TrimSpace(req.Body.Prompt)
	if prompt == "" || utf8.RuneCountInString(prompt) > ask.MaxPrompt {
		return api.CreateAskDraft400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "The request must be 1 to 1000 characters.")}, nil
	}
	lang := trimmed(req.Body.Lang)
	if lang == "" {
		lang = askDefaultLang
	}

	if over, err := h.overLimit(ctx, id.UserID, "", entitlements.AskDrafts, msgAskLimit); err != nil {
		return nil, err
	} else if over != nil {
		return api.CreateAskDraft403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}

	days, where, stopped, err := h.askTrip(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	skip := map[string]bool{}
	if req.Body.Exclude != nil {
		for _, id := range *req.Body.Exclude {
			skip[id] = true
		}
	}
	for _, id := range stopped {
		skip[id] = true
	}
	candidates, covered, err := h.askPlaces(ctx, req.TripId, prompt, skip)
	if err != nil {
		return nil, err
	}
	if len(candidates) == 0 {
		var loading *bool
		if !covered {
			if loading, err = h.placesLoading(ctx, req.TripId, id.UserID); err != nil {
				return nil, err
			}
		}
		return h.withRemaining(ctx, id.UserID, api.CreateAskDraft200JSONResponse(api.AskDraft{Days: []api.AskDraftDay{}, Covered: &covered, Loading: loading}), 0), nil
	}
	in := ask.Input{Prompt: prompt, Lang: lang, Days: days, Cities: where, Places: make([]ask.Place, len(candidates))}
	byID := make(map[string]model.CatalogPlace, len(candidates))
	for i, p := range candidates {
		byID[p.ID] = p
		in.Places[i] = ask.Place{ID: p.ID, Name: p.DisplayName(lang), Group: string(p.Group), City: cityName(p), Tags: p.Tags, Famous: p.Articles >= askFamous}
		if p.Story != nil {
			in.Places[i].Story, in.Places[i].Unusual = p.Story.Hook+". "+p.Story.Text, p.Story.Unusual
		}
	}

	start := time.Now()
	raw, usage, err := h.asker.Draft(ctx, in)
	// Cost and latency only. The prompt and the draft never go in a log.
	slog.Default().Info("ask draft", "requestId", requestIDFrom(ctx), "ms", time.Since(start).Milliseconds(),
		"inputTokens", usage.InputTokens, "outputTokens", usage.OutputTokens, "failed", err != nil)
	if err != nil {
		slog.Default().Error("ask draft failed", "requestId", requestIDFrom(ctx), "error", err)
		return api.CreateAskDraft503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgAskErr))}, nil
	}

	out := api.AskDraft{Days: []api.AskDraftDay{}}
	for _, d := range ask.Clean(in, raw) {
		day := api.AskDraftDay{Day: d.Day, Items: []api.AskDraftItem{}}
		for _, it := range d.Items {
			p, wild := byID[it.PlaceID], it.WildCard
			item := api.AskDraftItem{PlaceId: p.ID, Name: p.DisplayName(lang), Photo: firstPhoto(p), WildCard: &wild}
			if it.Note != "" {
				note := it.Note
				item.Note = &note
			}
			if city := cityName(p); city != "" {
				item.City = &city
			}
			group := api.PlaceGroup(p.Group)
			item.Group = &group
			if st := p.Story; st != nil {
				item.Story = &api.PlaceStory{Hook: st.Hook, Text: st.Text, Source: st.Source, Url: st.URL, Licence: st.Licence}
			}
			day.Items = append(day.Items, item)
		}
		out.Days = append(out.Days, day)
	}
	if len(out.Days) == 0 {
		return h.withRemaining(ctx, id.UserID, api.CreateAskDraft200JSONResponse(out), 0), nil
	}
	total, err := h.askCount.AddAskDraft(ctx, id.UserID, time.Now())
	if err != nil {
		return nil, err
	}
	count := 0
	for _, d := range out.Days {
		count += len(d.Items)
	}
	h.serverEvent(ctx, id.UserID, "ask_draft_created", map[string]any{
		"tripId": req.TripId, "places": float64(count), "durationMs": float64(time.Since(start).Milliseconds()),
	})
	return h.withRemaining(ctx, id.UserID, api.CreateAskDraft200JSONResponse(out), total), nil
}

// askTrip says how many days the trip has, which city it is in on the days that
// have stops, and which catalogue places are in it already.
func (h *handlers) askTrip(ctx context.Context, tripID string) (days int, where map[int]string, stopped []string, err error) {
	trip, err := h.trips.Get(ctx, tripID)
	if err != nil {
		return 0, nil, nil, err
	}
	start, startErr := time.Parse(time.DateOnly, trip.Dates.Start)
	dayOf := func(date string) int {
		d, err := time.Parse(time.DateOnly, date)
		if startErr != nil || err != nil {
			return 0
		}
		return int(d.Sub(start).Hours()/24) + 1
	}
	days = dayOf(trip.Dates.End)
	if trip.Dates.Flexible != nil {
		days = trip.Dates.Flexible.Days
	}
	stops, err := h.stops.List(ctx, tripID)
	if err != nil {
		return 0, nil, nil, err
	}
	where = map[int]string{}
	for _, s := range stops {
		if s.Place.PlaceID != "" {
			stopped = append(stopped, s.Place.PlaceID)
		}
		if n := dayOf(s.Date); n > 0 && where[n] == "" && s.Place.HasPosition() {
			at := bestorder.Point{Lat: s.Place.Lat, Lng: s.Place.Lng}
			nearest := float64(askCityKm)
			for _, c := range cities.WithPlaces() {
				if km := bestorder.DistanceKm(at, bestorder.Point{Lat: c.Lat, Lng: c.Lng}); km <= nearest {
					nearest, where[n] = km, c.Name
				}
			}
			for _, d := range trip.Destinations {
				if km := bestorder.DistanceKm(at, bestorder.Point{Lat: d.Lat, Lng: d.Lng}); (d.Lat != 0 || d.Lng != 0) && km <= nearest {
					nearest, where[n] = km, d.Name
				}
			}
		}
	}
	return days, where, stopped, nil
}

func cityName(p model.CatalogPlace) string {
	if c, ok := cities.ByID(p.CityID); ok {
		return c.Name
	}
	return p.CityName
}

// askPlaces picks the places the model may use: around the cities the text
// names, else around the trip. Places with a story come first, the most unusual
// ones at the front; of the rest, half are places to eat and half a mix of what
// there is to buy, drink, do and see. Stays have their own screen. covered is false when we hold no
// places there at all, skipped or not.
func (h *handlers) askPlaces(ctx context.Context, tripID, prompt string, skip map[string]bool) (out []model.CatalogPlace, covered bool, err error) {
	var anchors []bestorder.Point
	for _, c := range cities.Mentioned(prompt) {
		anchors = append(anchors, bestorder.Point{Lat: c.Lat, Lng: c.Lng})
	}
	if len(anchors) == 0 {
		if anchors, err = h.tripAnchors(ctx, tripID); err != nil {
			return nil, false, err
		}
	}
	seen := map[string]bool{}
	stories, plain := make([][]model.CatalogPlace, len(anchors)), make([][]model.CatalogPlace, len(anchors))
	for i, a := range anchors {
		found, _, err := h.catalog.Nearby(ctx, model.NearbyQuery{Lat: a.Lat, Lng: a.Lng, Radius: askRadius, Limit: askPool})
		if err != nil {
			return nil, false, err
		}
		groups := []model.PlaceGroup{model.GroupEat, model.GroupShop, model.GroupNightlife, model.GroupDo, model.GroupSee}
		byGroup := make([][]model.CatalogPlace, len(groups))
		for _, n := range found {
			g := slices.Index(groups, n.Group)
			if g < 0 || seen[n.ID] {
				continue
			}
			covered, seen[n.ID] = true, true
			switch {
			case skip[n.ID]:
			case n.Story != nil:
				stories[i] = append(stories[i], n.CatalogPlace)
			default:
				byGroup[g] = append(byGroup[g], n.CatalogPlace)
			}
		}
		for _, l := range append(byGroup, stories[i]) { // stable, so equally good places stay nearest first
			slices.SortStableFunc(l, func(a, b model.CatalogPlace) int { return askWorth(b) - askWorth(a) })
		}
		// Half of them are food: few places to eat have a story, and food is asked for a lot.
		plain[i] = interleave([][]model.CatalogPlace{byGroup[0], interleave(byGroup[1:])})
	}
	told, rest := interleave(stories), interleave(plain)
	return append(told[:min(askStories, len(told))], rest[:min(askPlain, len(rest))]...), covered, nil
}

// askWorth puts unusual places with a photo first and famous ones last. For
// places without a story it is how much we know about them.
func askWorth(p model.CatalogPlace) int {
	photo := min(len(p.Photos), 1)
	if p.Story == nil {
		return 4*photo + 2*min(len(p.Hours), 1) + min(len(p.Address), 1)
	}
	return 10*p.Story.Unusual + 12*photo - min(p.Articles, 40)/4
}

// withRemaining fills in how many drafts are left this month. total is the
// month's count after this draft, or 0 when nothing was counted.
func (h *handlers) withRemaining(ctx context.Context, uid string, r api.CreateAskDraft200JSONResponse, total int) api.CreateAskDraftResponseObject {
	left := entitlements.Unlimited
	if h.plans != nil && h.planSource != nil {
		if user, err := h.planSource.User(ctx, uid); err == nil {
			if d := h.plans.Check(user, nil, entitlements.AskDrafts); d.Limit != entitlements.Unlimited {
				// The plan source read the count before this draft was counted.
				used := d.Used
				if total > 0 {
					used = total
				}
				left = max(d.Limit-used, 0)
			}
		}
	}
	r.Remaining = &left
	return r
}
