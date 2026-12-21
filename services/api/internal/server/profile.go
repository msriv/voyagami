package server

import (
	"context"
	"errors"
	"strings"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/auth"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/notify"
)

// Profile is the profile storage the routes need. repo.Users implements it.
type Profile interface {
	Get(ctx context.Context, id string) (model.User, error)
	Update(ctx context.Context, id string, patch model.UserPatch) (model.User, error)
}

// WithProfile turns on profile changes. Without it they answer 503.
func WithProfile(p Profile) Option { return func(h *handlers) { h.profile = p } }

// UpdateMe changes the signed-in person's own profile. The ID always comes from
// the token, never from the request.
func (h *handlers) UpdateMe(ctx context.Context, req api.UpdateMeRequestObject) (api.UpdateMeResponseObject, error) {
	id, ok := auth.FromContext(ctx)
	if !ok {
		return nil, errors.New("UpdateMe reached without an identity")
	}
	if h.profile == nil {
		return api.UpdateMe503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "Profiles are not available right now."))}, nil
	}
	var patch model.UserPatch
	if req.Body != nil {
		patch.DisplayName = req.Body.DisplayName
		if s := req.Body.TravelStyle; s != nil {
			patch.TravelStyle = &model.TravelStyle{}
			for _, i := range deref(s.Interests) {
				patch.TravelStyle.Interests = append(patch.TravelStyle.Interests, string(i))
			}
			if s.Pace != nil {
				patch.TravelStyle.Pace = string(*s.Pace)
			}
			if s.Spend != nil {
				patch.TravelStyle.Spend = string(*s.Spend)
			}
		}
		b := req.Body
		if b.Notifications != nil {
			for k := range *b.Notifications {
				if !notify.ValidSetting(k) {
					return api.UpdateMe400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "Unknown notification setting.")}, nil
				}
			}
			patch.Notifications = b.Notifications
		}
		if q := b.QuietHours; q != nil {
			patch.QuietHours = &model.QuietHours{Enabled: q.Enabled, Start: q.Start, End: q.End}
		}
		patch.MutedTrips, patch.TimeZone = b.MutedTrips, b.TimeZone
		patch.HomeRegion, patch.HomeCurrency = b.HomeRegion, b.HomeCurrency
		if u := b.Units; u != nil {
			patch.Units = &model.Units{
				Distance:     string(u.Distance),
				Temperature:  string(u.Temperature),
				Clock:        string(u.Clock),
				FirstWeekday: u.FirstWeekday,
			}
		}
		if b.RegionSource != nil {
			src := string(*b.RegionSource)
			patch.RegionSource = &src
		}
	}
	user, err := h.profile.Update(ctx, id.UserID, patch)
	if err != nil {
		var invalid *model.ValidationError
		if errors.As(err, &invalid) {
			return api.UpdateMe400JSONResponse{BadRequestJSONResponse: api.BadRequestJSONResponse(errBody(ctx, codeBadRequest, strings.Join(invalid.Problems, ". ")+"."))}, nil
		}
		return nil, err
	}
	// Trips keep a copy of each member's name. A failure here answers an error, and saving again repairs it.
	if patch.DisplayName != nil && h.trips != nil {
		if err := h.trips.RenameMember(ctx, id.UserID, *patch.DisplayName); err != nil {
			return nil, err
		}
	}
	return api.UpdateMe200JSONResponse(meFrom(user)), nil
}

func deref[T any](p *[]T) []T {
	if p == nil {
		return nil
	}
	return *p
}

func meFrom(u model.User) api.Me {
	me := api.Me{Id: u.ID, AvatarSeed: model.AvatarSeed(u.ID)}
	if u.DisplayName != "" {
		me.DisplayName = &u.DisplayName
	}
	s := u.TravelStyle
	if len(s.Interests) > 0 || s.Pace != "" || s.Spend != "" {
		style := api.TravelStyle{}
		if len(s.Interests) > 0 {
			interests := make([]api.TravelStyleInterests, len(s.Interests))
			for i, v := range s.Interests {
				interests[i] = api.TravelStyleInterests(v)
			}
			style.Interests = &interests
		}
		if s.Pace != "" {
			pace := api.TravelStylePace(s.Pace)
			style.Pace = &pace
		}
		if s.Spend != "" {
			spend := api.TravelStyleSpend(s.Spend)
			style.Spend = &spend
		}
		me.TravelStyle = &style
	}
	if len(u.Notifications) > 0 {
		n := u.Notifications
		me.Notifications = &n
	}
	if q := u.QuietHours; q != (model.QuietHours{}) {
		me.QuietHours = &api.QuietHours{Enabled: q.Enabled, Start: q.Start, End: q.End}
	}
	if len(u.MutedTrips) > 0 {
		muted := u.MutedTrips
		me.MutedTrips = &muted
	}
	if u.TimeZone != "" {
		me.TimeZone = &u.TimeZone
	}
	if u.HomeRegion != "" {
		me.HomeRegion = &u.HomeRegion
	}
	if u.HomeCurrency != "" {
		me.HomeCurrency = &u.HomeCurrency
	}
	if u.Units.Distance != "" {
		me.Units = &api.Units{
			Distance:     api.UnitsDistance(u.Units.Distance),
			Temperature:  api.UnitsTemperature(u.Units.Temperature),
			Clock:        api.UnitsClock(u.Units.Clock),
			FirstWeekday: u.Units.FirstWeekday,
		}
	}
	if u.RegionSource != "" {
		src := api.MeRegionSource(u.RegionSource)
		me.RegionSource = &src
	}
	return me
}
