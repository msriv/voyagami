package server

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/media"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// JournalStore is the journal storage the routes need. repo.Journal implements it.
type JournalStore = repo.Journal

// WithJournal turns on the journal routes. They also need WithTrips.
func WithJournal(s JournalStore) Option { return func(h *handlers) { h.journal = s } }

// journalPhotos is where the journal keeps its photos.
type journalPhotos struct {
	media PostMedia
	links linkCache
}

// WithJournalPhotos lets journal entries hold photos. It also needs WithJournal.
func WithJournalPhotos(m PostMedia) Option {
	return func(h *handlers) { h.journalPhotos = &journalPhotos{media: m} }
}

const (
	msgNoJournal       = "The journal is not available right now."
	msgNoJournalPhotos = "Journal photos are not available right now."
	msgPhotoMissing    = "A photo was not uploaded, or is not a JPEG we can read."
)

func (h *handlers) journalOff() bool { return h.trips == nil || h.journal == nil }

func journalFrom(e model.JournalEntry) api.JournalEntry {
	out := api.JournalEntry{
		Date: e.Date, AuthorUid: e.AuthorUID, Visibility: api.JournalEntryVisibility(e.Visibility), Text: e.Text,
		StopIds: e.StopIDs, Title: strPtr(e.Title), Photos: []api.JournalPhoto{},
	}
	if out.StopIds == nil {
		out.StopIds = []string{}
	}
	out.Mood = strPtr(e.Mood)
	return out
}

// journalWithPhotos turns entries into what the app shows, with a link to every photo.
func (h *handlers) journalWithPhotos(tripID string, entries []model.JournalEntry) ([]api.JournalEntry, error) {
	out := make([]api.JournalEntry, len(entries))
	var objects []string
	for i, e := range entries {
		out[i] = journalFrom(e)
		for _, id := range e.PhotoIDs {
			objects = append(objects, e.Photo(tripID, id))
		}
	}
	if h.journalPhotos == nil {
		return out, nil
	}
	urls, err := signPhotos(h.journalPhotos.media, &h.journalPhotos.links, objects)
	if err != nil {
		return nil, err
	}
	for i, e := range entries {
		for j, id := range e.PhotoIDs {
			out[i].Photos = append(out[i].Photos, api.JournalPhoto{Id: id, Url: urls[j]})
		}
		urls = urls[len(e.PhotoIDs):]
	}
	return out, nil
}

// takeIn makes the copy of an uploaded photo that people see, without the camera's own data.
func (p *journalPhotos) takeIn(ctx context.Context, tripID string, e model.JournalEntry, id string) error {
	raw, err := p.media.Read(ctx, e.Upload(tripID, id), model.MaxJournalPhotoSize)
	if errors.Is(err, repo.ErrNotFound) {
		return errPhotoMissing
	}
	if err != nil {
		return err
	}
	clean, err := media.CleanJPEG(raw)
	if err != nil {
		return errPhotoMissing
	}
	return p.media.Put(ctx, e.Photo(tripID, id), "image/jpeg", clean)
}

// myEntry is the caller's entry for a day as it stands, or an empty one.
//
// shortcut: reads the whole journal, which is one short note per person per day; add a Get when trips run for months.
func (h *handlers) myEntry(ctx context.Context, tripID, date, uid string) (model.JournalEntry, error) {
	all, err := h.journal.List(ctx, tripID)
	if err != nil {
		return model.JournalEntry{}, err
	}
	for _, e := range all {
		if e.Date == date && e.AuthorUID == uid {
			return e, nil
		}
	}
	return model.JournalEntry{}, nil
}

// journalAccess checks the caller is on the trip and, for writes, not a viewer.
func (h *handlers) journalAccess(ctx context.Context, op, tripID string, write bool) (uid string, deny any, err error) {
	id, err := identity(ctx, op)
	if err != nil {
		return "", nil, err
	}
	role, err := h.myMembership(ctx, tripID, id.UserID)
	if errors.Is(err, repo.ErrNotFound) {
		return "", api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "No such trip.")), nil
	}
	if err != nil {
		return "", nil, err
	}
	if write && !model.Can(role, model.ActionJournal) {
		return "", errForbidden(ctx), nil
	}
	return id.UserID, nil, nil
}

// ListJournal returns crew entries and the caller's own private ones.
func (h *handlers) ListJournal(ctx context.Context, req api.ListJournalRequestObject) (api.ListJournalResponseObject, error) {
	if h.journalOff() {
		return api.ListJournal503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoJournal))}, nil
	}
	uid, deny, err := h.journalAccess(ctx, "ListJournal", req.TripId, false)
	if err != nil {
		return nil, err
	}
	if d, ok := deny.(api.NotFoundJSONResponse); ok {
		return api.ListJournal404JSONResponse{NotFoundJSONResponse: d}, nil
	}
	all, err := h.journal.List(ctx, req.TripId)
	if err != nil {
		return nil, err
	}
	entries, err := h.journalWithPhotos(req.TripId, slices.DeleteFunc(all, func(e model.JournalEntry) bool {
		return e.Visibility == model.VisibilityPrivate && e.AuthorUID != uid
	}))
	if err != nil {
		return nil, err
	}
	return api.ListJournal200JSONResponse{Entries: entries}, nil
}

// PutJournalEntry saves the caller's entry for a day.
func (h *handlers) PutJournalEntry(ctx context.Context, req api.PutJournalEntryRequestObject) (api.PutJournalEntryResponseObject, error) {
	if h.journalOff() {
		return api.PutJournalEntry503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoJournal))}, nil
	}
	uid, deny, err := h.journalAccess(ctx, "PutJournalEntry", req.TripId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.PutJournalEntry404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.PutJournalEntry403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	b := req.Body
	e := model.JournalEntry{Date: req.Date, AuthorUID: uid, Visibility: model.VisibilityCrew, Text: b.Text}
	if b.Visibility != nil {
		e.Visibility = string(*b.Visibility)
	}
	if b.Mood != nil {
		e.Mood = string(*b.Mood)
	}
	if b.StopIds != nil {
		e.StopIDs = *b.StopIds
	}
	old, err := h.myEntry(ctx, req.TripId, req.Date, uid)
	if err != nil {
		return nil, err
	}
	e.Title, e.PhotoIDs = old.Title, old.PhotoIDs
	if b.Title != nil {
		e.Title = trimmed(b.Title)
	}
	if b.PhotoIds != nil {
		e.PhotoIDs = *b.PhotoIds
	}
	if err := e.Validate(); err != nil {
		msg, _ := badRequest(err)
		return api.PutJournalEntry400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msg)}, nil
	}
	added := without(e.PhotoIDs, old.PhotoIDs)
	if len(added) > 0 {
		if h.journalPhotos == nil {
			return api.PutJournalEntry503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoJournalPhotos))}, nil
		}
		if over, err := h.overLimitBy(ctx, uid, req.TripId, entitlements.JournalPhotos, len(added), msgPhotoLimit); err != nil {
			return nil, err
		} else if over != nil {
			return api.PutJournalEntry403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
		}
	}
	for _, id := range added {
		if err := h.journalPhotos.takeIn(ctx, req.TripId, e, id); errors.Is(err, errPhotoMissing) {
			return api.PutJournalEntry400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msgPhotoMissing)}, nil
		} else if err != nil {
			return nil, err
		}
	}
	saved, err := h.journal.Put(ctx, req.TripId, e)
	if err != nil {
		return nil, err
	}
	removed := without(old.PhotoIDs, e.PhotoIDs)
	if err := h.dropPhotos(ctx, req.TripId, e, added, removed); err != nil {
		return nil, err
	}
	if err := h.countUsage(ctx, req.TripId, model.UsagePhotos, len(added)-len(removed)); err != nil {
		return nil, err
	}
	h.award(ctx, uid, model.StampWriteJournal)
	out, err := h.journalWithPhotos(req.TripId, []model.JournalEntry{saved})
	if err != nil {
		return nil, err
	}
	return api.PutJournalEntry200JSONResponse(out[0]), nil
}

// without is a less everything in b.
func without(a, b []string) []string {
	var out []string
	for _, x := range a {
		if !slices.Contains(b, x) {
			out = append(out, x)
		}
	}
	return out
}

// dropPhotos deletes the raw uploads that were taken in and the photos that were taken off.
func (h *handlers) dropPhotos(ctx context.Context, tripID string, e model.JournalEntry, added, removed []string) error {
	if h.journalPhotos == nil {
		return nil
	}
	for _, id := range added {
		if err := h.journalPhotos.media.Delete(ctx, e.Upload(tripID, id)); err != nil {
			return err
		}
	}
	for _, id := range removed {
		if err := h.journalPhotos.media.Delete(ctx, e.Photo(tripID, id)); err != nil {
			return err
		}
	}
	return nil
}

// CreateJournalPhotos answers where to upload photos for the caller's entry.
//
// shortcut: an upload that is never saved in an entry stays in the bucket until the entry, trip or account goes; add a bucket rule for uploads/ when that adds up.
func (h *handlers) CreateJournalPhotos(ctx context.Context, req api.CreateJournalPhotosRequestObject) (api.CreateJournalPhotosResponseObject, error) {
	if h.journalOff() || h.journalPhotos == nil {
		return api.CreateJournalPhotos503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoJournalPhotos))}, nil
	}
	uid, deny, err := h.journalAccess(ctx, "CreateJournalPhotos", req.TripId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.CreateJournalPhotos404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.CreateJournalPhotos403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	if !model.ValidDate(req.Date) || req.Body.Count < 1 || req.Body.Count > model.MaxJournalPhotos {
		return api.CreateJournalPhotos400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "An entry is for one day and holds up to 6 photos.")}, nil
	}
	if over, err := h.overLimitBy(ctx, uid, req.TripId, entitlements.JournalPhotos, req.Body.Count, msgPhotoLimit); err != nil {
		return nil, err
	} else if over != nil {
		return api.CreateJournalPhotos403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}
	e := model.JournalEntry{Date: req.Date, AuthorUID: uid}
	expires := time.Now().Add(fileLinkTTL).UTC().Truncate(time.Second)
	out := api.JournalUploads{Uploads: []api.JournalUpload{}}
	for range req.Body.Count {
		id := model.NewID()
		url, headers, err := h.journalPhotos.media.UploadURL(e.Upload(req.TripId, id), "image/jpeg", model.MaxJournalPhotoSize, expires)
		if err != nil {
			return nil, err
		}
		out.Uploads = append(out.Uploads, api.JournalUpload{PhotoId: id, Url: url, Headers: headers, ExpiresAt: expires})
	}
	return api.CreateJournalPhotos201JSONResponse(out), nil
}

// DeleteJournalEntry removes the caller's own entry for a day.
func (h *handlers) DeleteJournalEntry(ctx context.Context, req api.DeleteJournalEntryRequestObject) (api.DeleteJournalEntryResponseObject, error) {
	if h.journalOff() {
		return api.DeleteJournalEntry503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoJournal))}, nil
	}
	uid, deny, err := h.journalAccess(ctx, "DeleteJournalEntry", req.TripId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.DeleteJournalEntry404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.DeleteJournalEntry403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	if !model.ValidDate(req.Date) {
		return api.DeleteJournalEntry404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "No such day."))}, nil
	}
	if h.journalPhotos != nil {
		old, err := h.myEntry(ctx, req.TripId, req.Date, uid)
		if err != nil {
			return nil, err
		}
		// Files first: a failure leaves the entry, so deleting again finishes the job.
		if err := h.journalPhotos.media.DeletePrefix(ctx, model.JournalEntry{Date: req.Date, AuthorUID: uid}.MediaPrefix(req.TripId)); err != nil {
			return nil, err
		}
		if err := h.countUsage(ctx, req.TripId, model.UsagePhotos, -len(old.PhotoIDs)); err != nil {
			return nil, err
		}
	}
	if err := h.journal.Delete(ctx, req.TripId, req.Date, uid); err != nil {
		return nil, err
	}
	return api.DeleteJournalEntry204Response{}, nil
}
