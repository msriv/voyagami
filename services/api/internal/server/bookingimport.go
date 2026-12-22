package server

import (
	"context"
	"encoding/base64"
	"errors"
	"log/slog"
	"strings"
	"unicode/utf8"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/importer"
	"github.com/msriv/voyagami/services/api/internal/model"
)

// WithImporter turns on reading bookings from pasted text and PDFs. It also
// needs WithBookings.
func WithImporter(p importer.Parser) Option { return func(h *handlers) { h.importer = p } }

const (
	msgNoImport  = "Reading bookings is not available right now."
	msgImportErr = "We couldn't read that right now. Try again, or add the booking by hand."
)

// importedFile decodes a file of the right size that starts the way its kind does. Nil when it does not.
func importedFile(encoded, start string) []byte {
	if base64.StdEncoding.DecodedLen(len(encoded)) > importer.MaxFileBytes+4 {
		return nil
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(raw) > importer.MaxFileBytes || !strings.HasPrefix(string(raw), start) {
		return nil
	}
	return raw
}

// ImportBookings asks the parser what bookings a document holds. Nothing is saved.
func (h *handlers) ImportBookings(ctx context.Context, req api.ImportBookingsRequestObject) (api.ImportBookingsResponseObject, error) {
	if h.bookingsOff() || h.importer == nil {
		return api.ImportBookings503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoImport))}, nil
	}
	uid, deny, err := h.bookingAccess(ctx, "ImportBookings", req.TripId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.ImportBookings404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.ImportBookings403JSONResponse{ForbiddenJSONResponse: d}, nil
	}

	if over, err := h.overLimit(ctx, uid, req.TripId, entitlements.ForwardedBookings, msgImportLimit); err != nil {
		return nil, err
	} else if over != nil {
		return api.ImportBookings403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}

	b := req.Body
	var in importer.Input
	text := strings.TrimSpace(strOr(b.Text))
	pdf, jpeg := strOr(b.PdfBase64), strOr(b.JpegBase64)
	sent := 0
	for _, s := range []string{text, pdf, jpeg} {
		if s != "" {
			sent++
		}
	}
	switch {
	case sent != 1:
		return api.ImportBookings400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "Send one of text, a PDF or a JPEG.")}, nil
	case text != "":
		if utf8.RuneCountInString(text) > importer.MaxTextRunes {
			return api.ImportBookings400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "That text is too long.")}, nil
		}
		in.Text = text
	case pdf != "":
		b := importedFile(pdf, "%PDF")
		if b == nil {
			return api.ImportBookings400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "That is not a PDF we can read, or it is too big.")}, nil
		}
		in.PDFs = [][]byte{b}
	default:
		if in.JPEG = importedFile(jpeg, "\xff\xd8\xff"); in.JPEG == nil {
			return api.ImportBookings400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "That is not a JPEG we can read, or it is too big.")}, nil
		}
	}

	cands, err := h.importer.Parse(ctx, in)
	out := api.BookingImportResult{Candidates: []api.BookingCandidate{}}
	switch {
	case errors.Is(err, importer.ErrNothingFound):
		return api.ImportBookings200JSONResponse(out), nil
	case err != nil:
		// The error holds no document text. Log it without the request body.
		slog.Default().Error("booking import failed", "requestId", requestIDFrom(ctx), "error", err)
		return api.ImportBookings503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgImportErr))}, nil
	}
	if err := h.countUsage(ctx, req.TripId, model.UsageForwardedBookings, len(cands)); err != nil {
		return nil, err
	}
	for _, c := range cands {
		out.Candidates = append(out.Candidates, candidateOut(c.Booking, c.Confidence))
	}
	return api.ImportBookings200JSONResponse(out), nil
}

func candidateOut(b model.Booking, confidence float64) api.BookingCandidate {
	bk := bookingFrom(b)
	return api.BookingCandidate{
		Confidence: confidence,
		Booking: api.BookingCreate{
			Kind: bk.Kind, Title: bk.Title, Provider: bk.Provider, StartsAt: bk.StartsAt, EndsAt: bk.EndsAt,
			StartTimeZone: bk.StartTimeZone, EndTimeZone: bk.EndTimeZone, From: bk.From, To: bk.To, Price: bk.Price,
		},
	}
}
