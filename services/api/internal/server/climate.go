package server

import (
	"context"
	"errors"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/climate"
)

// WithClimate turns on the usual temperatures route. Without it the route answers 503.
func WithClimate(p climate.Provider) Option { return func(h *handlers) { h.climate = p } }

// GetClimate says how warm it usually is around a point, month by month.
func (h *handlers) GetClimate(ctx context.Context, req api.GetClimateRequestObject) (api.GetClimateResponseObject, error) {
	if _, err := identity(ctx, "GetClimate"); err != nil {
		return nil, err
	}
	down := api.GetClimate503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "Usual temperatures are not available right now."))}
	if h.climate == nil {
		return down, nil
	}
	// Written so that NaN fails too.
	if lat, lng := req.Params.Lat, req.Params.Lng; !(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) { //nolint:staticcheck // De Morgan would let NaN through
		return api.GetClimate400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "lat must be from -90 to 90 and lng from -180 to 180.")}, nil
	}
	got, err := h.climate.Normals(ctx, req.Params.Lat, req.Params.Lng)
	if errors.Is(err, climate.ErrUnavailable) {
		return down, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetClimate200JSONResponse{AverageC: got[:]}, nil
}
