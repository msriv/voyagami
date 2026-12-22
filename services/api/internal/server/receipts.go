package server

import (
	"context"
	"errors"
	"log/slog"
	"slices"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/receipt"
)

// WithReceipts turns on reading receipts. It also needs WithExpenses.
func WithReceipts(r receipt.Reader) Option { return func(h *handlers) { h.receipts = r } }

const (
	msgNoReceipts = "Reading receipts is not available right now."
	msgReceipts   = "Scanning receipts is part of Plus."
)

// ScanReceipt reads a photo of a receipt. Nothing is saved, the photo included.
func (h *handlers) ScanReceipt(ctx context.Context, req api.ScanReceiptRequestObject) (api.ScanReceiptResponseObject, error) {
	off := api.ScanReceipt503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoReceipts))}
	if h.expensesOff() || h.receipts == nil {
		return off, nil
	}
	uid, deny, err := h.bookingAccess(ctx, "ScanReceipt", req.TripId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.ScanReceipt404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.ScanReceipt403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	if over, err := h.overLimit(ctx, uid, req.TripId, entitlements.ReceiptScans, msgReceipts); err != nil {
		return nil, err
	} else if over != nil {
		return api.ScanReceipt403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}
	photo := importedFile(req.Body.JpegBase64, "\xff\xd8\xff")
	if photo == nil {
		return api.ScanReceipt400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "That is not a JPEG we can read, or it is too big.")}, nil
	}
	trip, err := h.trips.Get(ctx, req.TripId)
	if err != nil {
		return nil, err
	}

	r, used, err := h.receipts.Read(ctx, photo, likelyCurrencies(trip))
	// Counts only: what the receipt says never goes into the log.
	slog.Default().Info("receipt read", "requestId", requestIDFrom(ctx), "found", err == nil, "items", len(r.Items), "tokensIn", used.Input, "tokensOut", used.Output)
	switch {
	case errors.Is(err, receipt.ErrUnreadable):
		return api.ScanReceipt200JSONResponse{}, nil
	case err != nil:
		slog.Default().Error("receipt read failed", "requestId", requestIDFrom(ctx), "error", err)
		return off, nil
	}
	return api.ScanReceipt200JSONResponse{Receipt: receiptFrom(r)}, nil
}

// likelyCurrencies are the currencies of the places a trip goes to, then its own.
func likelyCurrencies(t model.Trip) []string {
	var out []string
	for _, d := range t.Destinations {
		if d.LocalCurrency != "" && !slices.Contains(out, d.LocalCurrency) {
			out = append(out, d.LocalCurrency)
		}
	}
	if !slices.Contains(out, t.SettlementCurrency) {
		out = append(out, t.SettlementCurrency)
	}
	return out
}

func receiptFrom(r receipt.Receipt) *api.Receipt {
	out := api.Receipt{Total: api.Money{AmountMinor: r.TotalMinor, Currency: r.Currency}, Items: []api.ReceiptItem{}}
	if r.Merchant != "" {
		out.Merchant = &r.Merchant
	}
	if r.Date != "" {
		out.Date = &r.Date
	}
	if r.Category != "" {
		c := api.ReceiptCategory(r.Category)
		out.Category = &c
	}
	for _, it := range r.Items {
		out.Items = append(out.Items, api.ReceiptItem{Name: it.Name, AmountMinor: it.AmountMinor})
	}
	return &out
}
