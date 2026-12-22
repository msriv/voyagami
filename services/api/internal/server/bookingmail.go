package server

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/importer"
	"github.com/msriv/voyagami/services/api/internal/mailread"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/notify"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// maxMailBytes is a little more than the biggest PDFs we keep, as an email carries them.
const maxMailBytes = 20 << 20

const msgNoBookingMail = "Forwarding emails is not available right now."

// Pusher sends one push to a person's phones. notify.Service implements it.
type Pusher interface {
	SendToUser(ctx context.Context, uid string, m notify.Message) (int, error)
}

// BookingMailConfig is what forwarding emails needs.
type BookingMailConfig struct {
	Store repo.BookingMail
	Push  Pusher
	// Domain is what comes after the @. Empty means there is no address to show yet.
	Domain string
	// SecretSHA256 is the hex SHA-256 of the bearer secret that the mail worker
	// sends. Empty leaves POST /v1/inbound/booking-mail off.
	SecretSHA256 string
	// Dev turns on POST /v1/dev/booking-mail, which takes no secret: knowing the
	// address is all it takes, as it is for an email. Never set it outside dev.
	Dev bool
}

type bookingMail struct{ BookingMailConfig }

// WithBookingMail turns on forwarding confirmations by email. It also needs
// WithBookings and WithImporter. docs/booking-mail.md says how it fits together.
func WithBookingMail(c BookingMailConfig) Option {
	return func(h *handlers) { h.bookingMail = &bookingMail{c} }
}

func (h *handlers) mountBookingMail(mux *http.ServeMux) {
	if want := h.bookingMail.SecretSHA256; want != "" {
		mux.HandleFunc("POST /v1/inbound/booking-mail", func(w http.ResponseWriter, r *http.Request) {
			sum := sha256.Sum256([]byte(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")))
			if subtle.ConstantTimeCompare([]byte(hex.EncodeToString(sum[:])), []byte(want)) != 1 {
				writeError(w, r, http.StatusUnauthorized, codeUnauthenticated, "Sign-in is required.")
				return
			}
			h.takeBookingMail(w, r)
		})
	}
	if h.bookingMail.Dev {
		lim := &logLimiter{}
		mux.HandleFunc("POST /v1/dev/booking-mail", func(w http.ResponseWriter, r *http.Request) {
			if !lim.allow(clientIP(r)) {
				writeError(w, r, http.StatusTooManyRequests, codeRateLimited, "Too many emails. Slow down.")
				return
			}
			h.takeBookingMail(w, r)
		})
	}
}

// takeBookingMail reads one raw email (the body) sent to ?to=. Whoever sent it
// is not known, so all it can do is wait in the list of the address's owner.
func (h *handlers) takeBookingMail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	fail := func(what string, err error) {
		// Neither error holds words of the email.
		slog.Default().Error(what, "requestId", requestIDFrom(ctx), "error", err)
		writeError(w, r, http.StatusServiceUnavailable, codeUnavailable, msgNoBookingMail)
	}
	if h.importer == nil {
		writeError(w, r, http.StatusServiceUnavailable, codeUnavailable, msgNoBookingMail)
		return
	}
	name, _, _ := strings.Cut(strings.ToLower(strings.TrimSpace(r.URL.Query().Get("to"))), "@")
	uid, err := h.bookingMail.Store.Take(ctx, name, time.Now())
	switch {
	case errors.Is(err, repo.ErrNotFound):
		writeError(w, r, http.StatusNotFound, codeNotFound, "Nobody has this address.")
		return
	case errors.Is(err, repo.ErrConflict):
		writeError(w, r, http.StatusTooManyRequests, codeRateLimited, "Too many emails to this address today.")
		return
	case err != nil:
		fail("booking mail address failed", err)
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxMailBytes))
	if err != nil {
		writeError(w, r, http.StatusRequestEntityTooLarge, codeBadRequest, "The email is too big.")
		return
	}
	m, err := mailread.Read(raw)
	if err != nil {
		writeError(w, r, http.StatusBadRequest, codeBadRequest, "That is not an email we can read.")
		return
	}
	cands, err := h.importer.Parse(ctx, importer.Input{Text: mailread.Cut(m.Text, importer.MaxTextRunes), PDFs: m.PDFs})
	if err != nil && !errors.Is(err, importer.ErrNothingFound) {
		fail("booking mail not read", err)
		return
	}
	kept := model.BookingMail{ID: model.NewID(), From: m.From, ReceivedAt: time.Now().UTC()}
	for _, c := range cands {
		kept.Found = append(kept.Found, model.FoundBooking{Booking: c.Booking, Confidence: c.Confidence})
	}
	if err := h.bookingMail.Store.Add(ctx, uid, kept); err != nil {
		fail("booking mail not kept", err)
		return
	}
	if h.bookingMail.Push != nil {
		if _, err := h.bookingMail.Push.SendToUser(ctx, uid, bookingMailPush(len(cands))); err != nil {
			slog.Default().Warn("booking mail push failed", "requestId", requestIDFrom(ctx), "error", err)
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func bookingMailPush(found int) notify.Message {
	m := notify.Message{Title: "Your email is in", Body: "Open your trip's bookings to check it and add it.", Data: map[string]string{"kind": "bookingMail"}}
	if found == 0 {
		m.Title, m.Body = "We couldn't read that email", "We found no booking in the email you forwarded. A PDF or a screenshot may work better."
	}
	return m
}

func (h *handlers) bookingMailOff() bool { return h.bookingMail == nil || h.importer == nil }

// mailbox is the caller's address, under the name given, with what waits in it.
func (h *handlers) mailbox(ctx context.Context, op string, name func(context.Context, string) (string, error)) (api.BookingMailbox, error) {
	id, err := identity(ctx, op)
	if err != nil {
		return api.BookingMailbox{}, err
	}
	n, err := name(ctx, id.UserID)
	if err != nil {
		return api.BookingMailbox{}, err
	}
	list, err := h.bookingMail.Store.List(ctx, id.UserID, time.Now())
	if err != nil {
		return api.BookingMailbox{}, err
	}
	out := api.BookingMailbox{Name: n, Mails: make([]api.BookingMail, len(list))}
	if h.bookingMail.Domain != "" {
		address := n + "@" + h.bookingMail.Domain
		out.Address = &address
	}
	for i, m := range list {
		out.Mails[i] = api.BookingMail{Id: m.ID, From: m.From, ReceivedAt: m.ReceivedAt, Candidates: []api.BookingCandidate{}}
		for _, f := range m.Found {
			out.Mails[i].Candidates = append(out.Mails[i].Candidates, candidateOut(f.Booking, f.Confidence))
		}
	}
	return out, nil
}

// GetMyBookingMail returns the caller's address and the emails that wait.
func (h *handlers) GetMyBookingMail(ctx context.Context, _ api.GetMyBookingMailRequestObject) (api.GetMyBookingMailResponseObject, error) {
	if h.bookingMailOff() {
		return api.GetMyBookingMail503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoBookingMail))}, nil
	}
	box, err := h.mailbox(ctx, "GetMyBookingMail", h.bookingMail.Store.Address)
	if err != nil {
		return nil, err
	}
	return api.GetMyBookingMail200JSONResponse(box), nil
}

// ReplaceMyBookingMailAddress gives the caller another address.
func (h *handlers) ReplaceMyBookingMailAddress(ctx context.Context, _ api.ReplaceMyBookingMailAddressRequestObject) (api.ReplaceMyBookingMailAddressResponseObject, error) {
	if h.bookingMailOff() {
		return api.ReplaceMyBookingMailAddress503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoBookingMail))}, nil
	}
	box, err := h.mailbox(ctx, "ReplaceMyBookingMailAddress", h.bookingMail.Store.NewAddress)
	if err != nil {
		return nil, err
	}
	return api.ReplaceMyBookingMailAddress200JSONResponse(box), nil
}

// DeleteMyBookingMail removes an email of the caller's.
func (h *handlers) DeleteMyBookingMail(ctx context.Context, req api.DeleteMyBookingMailRequestObject) (api.DeleteMyBookingMailResponseObject, error) {
	if h.bookingMailOff() {
		return api.DeleteMyBookingMail503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoBookingMail))}, nil
	}
	id, err := identity(ctx, "DeleteMyBookingMail")
	if err != nil {
		return nil, err
	}
	if err := h.bookingMail.Store.Delete(ctx, id.UserID, req.MailId); err != nil {
		return nil, err
	}
	return api.DeleteMyBookingMail204Response{}, nil
}

// AddBookingsFromMail puts what the caller kept of an email on a trip.
func (h *handlers) AddBookingsFromMail(ctx context.Context, req api.AddBookingsFromMailRequestObject) (api.AddBookingsFromMailResponseObject, error) {
	if h.bookingsOff() || h.bookingMailOff() {
		return api.AddBookingsFromMail503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoBookingMail))}, nil
	}
	uid, deny, err := h.bookingAccess(ctx, "AddBookingsFromMail", req.TripId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.AddBookingsFromMail404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.AddBookingsFromMail403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	n := len(req.Body.Bookings)
	if n == 0 || n > importer.MaxResults || req.Body.MailId == "" {
		return api.AddBookingsFromMail400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, fmt.Sprintf("Send the email's id and 1 to %d bookings.", importer.MaxResults))}, nil
	}
	if over, err := h.overLimitBy(ctx, uid, req.TripId, entitlements.ForwardedBookings, n, msgImportLimit); err != nil {
		return nil, err
	} else if over != nil {
		return api.AddBookingsFromMail403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}
	list, out := make([]model.Booking, n), api.BookingList{Bookings: make([]api.Booking, n)}
	for i, b := range req.Body.Bookings {
		list[i] = newBooking(uid, b)
		out.Bookings[i] = bookingFrom(list[i])
	}
	err = h.bookingMail.Store.MoveToTrip(ctx, uid, req.Body.MailId, req.TripId, list)
	if errors.Is(err, repo.ErrNotFound) {
		return api.AddBookingsFromMail404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "That email is not waiting any more."))}, nil
	}
	if msg, ok := badRequest(err); err != nil && ok {
		return api.AddBookingsFromMail400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msg)}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := h.countUsage(ctx, req.TripId, model.UsageForwardedBookings, n); err != nil {
		return nil, err
	}
	for _, b := range list {
		h.record(ctx, req.TripId, model.Activity{Kind: model.ActivityBookingAdded, ActorUID: uid, Subject: b.Title, TargetID: b.ID})
	}
	return api.AddBookingsFromMail201JSONResponse(out), nil
}
