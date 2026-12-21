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
	askCandidates  = 120  // places offered to the model, over all the trip's areas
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

	candidates, err := h.askPlaces(ctx, req.TripId, prompt)
	if err != nil {
		return nil, err
	}
	if len(candidates) == 0 {
		covered := false
		return h.withRemaining(ctx, id.UserID, api.CreateAskDraft200JSONResponse(api.AskDraft{Days: []api.AskDraftDay{}, Covered: &covered}), 0), nil
	}
	offered := make([]ask.Place, len(candidates))
	names := make(map[string]string, len(candidates))
	photos := make(map[string]*api.CatalogPlacePhoto, len(candidates))
	for i, p := range candidates {
		name := p.DisplayName(lang)
		offered[i] = ask.Place{ID: p.ID, Name: name, Group: string(p.Group), Tags: p.Tags}
		if c, ok := cities.ByID(p.CityID); ok {
			offered[i].City = c.Name
		}
		names[p.ID], photos[p.ID] = name, firstPhoto(p)
	}

	start := time.Now()
	raw, usage, err := h.asker.Draft(ctx, ask.Input{Prompt: prompt, Lang: lang, Places: offered})
	// Cost and latency only. The prompt and the draft never go in a log.
	slog.Default().Info("ask draft", "requestId", requestIDFrom(ctx), "ms", time.Since(start).Milliseconds(),
		"inputTokens", usage.InputTokens, "outputTokens", usage.OutputTokens, "failed", err != nil)
	if err != nil {
		slog.Default().Error("ask draft failed", "requestId", requestIDFrom(ctx), "error", err)
		return api.CreateAskDraft503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgAskErr))}, nil
	}

	out := api.AskDraft{Days: []api.AskDraftDay{}}
	for _, d := range ask.Clean(offered, raw) {
		day := api.AskDraftDay{Day: d.Day, Items: []api.AskDraftItem{}}
		for _, it := range d.Items {
			item := api.AskDraftItem{PlaceId: it.PlaceID, Name: names[it.PlaceID], Photo: photos[it.PlaceID]}
			if it.Note != "" {
				note := it.Note
				item.Note = &note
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

// askPlaces picks the places the model may use: around the cities the text
// names, else around the trip. Each area gives an even mix of what there is to
// see, eat, do, buy and drink, the best described first. Stays have their own screen.
func (h *handlers) askPlaces(ctx context.Context, tripID, prompt string) ([]model.CatalogPlace, error) {
	var anchors []bestorder.Point
	for _, c := range cities.Mentioned(prompt) {
		anchors = append(anchors, bestorder.Point{Lat: c.Lat, Lng: c.Lng})
	}
	if len(anchors) == 0 {
		var err error
		if anchors, err = h.tripAnchors(ctx, tripID); err != nil {
			return nil, err
		}
	}
	seen := map[string]bool{}
	areas := make([][]model.CatalogPlace, len(anchors))
	for i, a := range anchors {
		found, _, err := h.catalog.Nearby(ctx, model.NearbyQuery{Lat: a.Lat, Lng: a.Lng, Radius: askRadius, Limit: askPool})
		if err != nil {
			return nil, err
		}
		groups := []model.PlaceGroup{model.GroupSee, model.GroupEat, model.GroupDo, model.GroupShop, model.GroupNightlife}
		byGroup := make([][]model.CatalogPlace, len(groups))
		for _, n := range found {
			if g := slices.Index(groups, n.Group); g >= 0 && !seen[n.ID] {
				seen[n.ID] = true
				byGroup[g] = append(byGroup[g], n.CatalogPlace)
			}
		}
		for _, l := range byGroup { // stable, so equally good places stay nearest first
			slices.SortStableFunc(l, func(a, b model.CatalogPlace) int { return askWorth(b) - askWorth(a) })
		}
		areas[i] = interleave(byGroup)
	}
	out := interleave(areas)
	return out[:min(askCandidates, len(out))], nil
}

// askWorth is how much we know about a place, which stands in for ratings.
func askWorth(p model.CatalogPlace) int {
	return 4*min(len(p.Photos), 1) + 2*min(len(p.Hours), 1) + min(len(p.Address), 1)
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
