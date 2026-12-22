package server

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// FileStore signs links to the private media bucket and checks what is in it.
// media.Bucket implements it.
type FileStore interface {
	// UploadURL signs a PUT. The uploader must send headers exactly.
	UploadURL(object, contentType string, maxSize int64, expires time.Time) (url string, headers map[string]string, err error)
	// DownloadURL signs a GET that saves as filename.
	DownloadURL(object, filename string, expires time.Time) (string, error)
	// Stat answers the stored size and content type, or repo.ErrNotFound.
	Stat(ctx context.Context, object string) (size int64, contentType string, err error)
	// Delete removes the object. A missing one is not an error.
	Delete(ctx context.Context, object string) error
}

// WithBookingFiles turns on booking file routes. They also need WithTrips and WithBookings.
func WithBookingFiles(s repo.BookingFiles, media FileStore) Option {
	return func(h *handlers) { h.bookingFiles, h.media = s, media }
}

// fileLinkTTL is how long a signed upload or download link works.
const fileLinkTTL = 15 * time.Minute

const msgNoFiles = "Booking files are not available right now."

func (h *handlers) bookingFilesOff() bool {
	return h.bookingsOff() || h.bookingFiles == nil || h.media == nil
}

func bookingFileFrom(f model.BookingFile) api.BookingFile {
	return api.BookingFile{Id: f.ID, Name: f.Name, ContentType: f.ContentType, Size: f.Size, CreatedBy: f.CreatedBy, CreatedAt: f.CreatedAt}
}

// fileAccess is bookingAccess plus a check that the booking exists on the trip.
func (h *handlers) fileAccess(ctx context.Context, op, tripID, bookingID string, write bool) (uid string, deny any, err error) {
	uid, deny, err = h.bookingAccess(ctx, op, tripID, write)
	if err != nil || deny != nil {
		return uid, deny, err
	}
	if _, err := h.bookings.Get(ctx, tripID, bookingID); errors.Is(err, repo.ErrNotFound) {
		return "", api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "No such trip or booking.")), nil
	} else if err != nil {
		return "", nil, err
	}
	return uid, nil, nil
}

func noSuchFile(ctx context.Context) api.NotFoundJSONResponse {
	return api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "No such file."))
}

// ListBookingFiles answers a booking's uploaded files to any member.
func (h *handlers) ListBookingFiles(ctx context.Context, req api.ListBookingFilesRequestObject) (api.ListBookingFilesResponseObject, error) {
	if h.bookingFilesOff() {
		return api.ListBookingFiles503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoFiles))}, nil
	}
	_, deny, err := h.fileAccess(ctx, "ListBookingFiles", req.TripId, req.BookingId, false)
	if err != nil {
		return nil, err
	}
	if d, ok := deny.(api.NotFoundJSONResponse); ok {
		return api.ListBookingFiles404JSONResponse{NotFoundJSONResponse: d}, nil
	}
	list, err := h.bookingFiles.List(ctx, req.TripId, req.BookingId)
	if err != nil {
		return nil, err
	}
	out := api.BookingFileList{Files: []api.BookingFile{}}
	for _, f := range list {
		if f.Ready {
			out.Files = append(out.Files, bookingFileFrom(f))
		}
	}
	return api.ListBookingFiles200JSONResponse(out), nil
}

// StartBookingFileUpload records a file and answers a signed upload link.
// Owners and editors only.
func (h *handlers) StartBookingFileUpload(ctx context.Context, req api.StartBookingFileUploadRequestObject) (api.StartBookingFileUploadResponseObject, error) {
	if h.bookingFilesOff() {
		return api.StartBookingFileUpload503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoFiles))}, nil
	}
	uid, deny, err := h.fileAccess(ctx, "StartBookingFileUpload", req.TripId, req.BookingId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.StartBookingFileUpload404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.StartBookingFileUpload403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	if over, err := h.overLimit(ctx, uid, req.TripId, entitlements.Files, msgFilesLimit); err != nil {
		return nil, err
	} else if over != nil {
		return api.StartBookingFileUpload403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}
	existing, err := h.bookingFiles.List(ctx, req.TripId, req.BookingId)
	if err != nil {
		return nil, err
	}
	// Records of uploads that were started but never finished count too, so
	// nobody can fill the bucket by starting uploads and never finishing them.
	if len(existing) >= model.MaxBookingFiles {
		return api.StartBookingFileUpload400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "A booking holds up to 20 files.")}, nil
	}
	f := model.BookingFile{
		ID: model.NewID(), BookingID: req.BookingId, Name: strings.TrimSpace(req.Body.Name),
		ContentType: string(req.Body.ContentType), Size: req.Body.Size, CreatedBy: uid,
	}
	if err := f.Validate(); err != nil {
		msg, _ := badRequest(err)
		return api.StartBookingFileUpload400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msg)}, nil
	}
	expires := time.Now().Add(fileLinkTTL).UTC().Truncate(time.Second)
	url, headers, err := h.media.UploadURL(f.Object(req.TripId), f.ContentType, f.Size, expires)
	if err != nil {
		return nil, err
	}
	if _, err := h.bookingFiles.Create(ctx, req.TripId, f); err != nil {
		if msg, ok := badRequest(err); ok {
			return api.StartBookingFileUpload400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, msg)}, nil
		}
		return nil, err
	}
	return api.StartBookingFileUpload201JSONResponse{FileId: f.ID, Url: url, Method: api.PUT, Headers: headers, ExpiresAt: expires}, nil
}

// FinishBookingFileUpload checks the upload and makes the file visible.
// Owners and editors only.
func (h *handlers) FinishBookingFileUpload(ctx context.Context, req api.FinishBookingFileUploadRequestObject) (api.FinishBookingFileUploadResponseObject, error) {
	if h.bookingFilesOff() {
		return api.FinishBookingFileUpload503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoFiles))}, nil
	}
	uid, deny, err := h.fileAccess(ctx, "FinishBookingFileUpload", req.TripId, req.BookingId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.FinishBookingFileUpload404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.FinishBookingFileUpload403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	f, err := h.bookingFiles.Get(ctx, req.TripId, req.BookingId, req.FileId)
	if errors.Is(err, repo.ErrNotFound) {
		return api.FinishBookingFileUpload404JSONResponse{NotFoundJSONResponse: noSuchFile(ctx)}, nil
	}
	if err != nil {
		return nil, err
	}
	if f.Ready {
		return api.FinishBookingFileUpload200JSONResponse(bookingFileFrom(f)), nil
	}
	size, ctype, err := h.media.Stat(ctx, f.Object(req.TripId))
	if errors.Is(err, repo.ErrNotFound) {
		return api.FinishBookingFileUpload409JSONResponse{ConflictJSONResponse: api.ConflictJSONResponse(errBody(ctx, codeConflict, "The file has not been uploaded yet."))}, nil
	}
	if err != nil {
		return nil, err
	}
	if size > f.Size || size < 1 || ctype != f.ContentType {
		if err := h.removeBookingFile(ctx, req.TripId, f); err != nil {
			return nil, err
		}
		return api.FinishBookingFileUpload400JSONResponse{BadRequestJSONResponse: errInvalid(ctx, "The uploaded file is not the size or type that was declared, so it was removed.")}, nil
	}
	// Asked again here, because several uploads can start while there is room for one.
	if over, err := h.overLimit(ctx, uid, req.TripId, entitlements.Files, msgFilesLimit); err != nil {
		return nil, err
	} else if over != nil {
		if err := h.removeBookingFile(ctx, req.TripId, f); err != nil {
			return nil, err
		}
		return api.FinishBookingFileUpload403JSONResponse{ForbiddenJSONResponse: api.ForbiddenJSONResponse(*over)}, nil
	}
	f, err = h.bookingFiles.MarkReady(ctx, req.TripId, req.BookingId, req.FileId)
	if err != nil {
		return nil, err
	}
	if err := h.countUsage(ctx, req.TripId, model.UsageFiles, 1); err != nil {
		return nil, err
	}
	return api.FinishBookingFileUpload200JSONResponse(bookingFileFrom(f)), nil
}

// GetBookingFileDownload answers a short-lived link to a ready file, to any member.
func (h *handlers) GetBookingFileDownload(ctx context.Context, req api.GetBookingFileDownloadRequestObject) (api.GetBookingFileDownloadResponseObject, error) {
	if h.bookingFilesOff() {
		return api.GetBookingFileDownload503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoFiles))}, nil
	}
	_, deny, err := h.fileAccess(ctx, "GetBookingFileDownload", req.TripId, req.BookingId, false)
	if err != nil {
		return nil, err
	}
	if d, ok := deny.(api.NotFoundJSONResponse); ok {
		return api.GetBookingFileDownload404JSONResponse{NotFoundJSONResponse: d}, nil
	}
	f, err := h.bookingFiles.Get(ctx, req.TripId, req.BookingId, req.FileId)
	if errors.Is(err, repo.ErrNotFound) || err == nil && !f.Ready {
		return api.GetBookingFileDownload404JSONResponse{NotFoundJSONResponse: noSuchFile(ctx)}, nil
	}
	if err != nil {
		return nil, err
	}
	expires := time.Now().Add(fileLinkTTL).UTC().Truncate(time.Second)
	url, err := h.media.DownloadURL(f.Object(req.TripId), f.Name, expires)
	if err != nil {
		return nil, err
	}
	return api.GetBookingFileDownload200JSONResponse{Url: url, ExpiresAt: expires}, nil
}

// DeleteBookingFile removes a file and its bytes. Owners and editors only.
func (h *handlers) DeleteBookingFile(ctx context.Context, req api.DeleteBookingFileRequestObject) (api.DeleteBookingFileResponseObject, error) {
	if h.bookingFilesOff() {
		return api.DeleteBookingFile503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoFiles))}, nil
	}
	_, deny, err := h.fileAccess(ctx, "DeleteBookingFile", req.TripId, req.BookingId, true)
	if err != nil {
		return nil, err
	}
	switch d := deny.(type) {
	case api.NotFoundJSONResponse:
		return api.DeleteBookingFile404JSONResponse{NotFoundJSONResponse: d}, nil
	case api.ForbiddenJSONResponse:
		return api.DeleteBookingFile403JSONResponse{ForbiddenJSONResponse: d}, nil
	}
	f, err := h.bookingFiles.Get(ctx, req.TripId, req.BookingId, req.FileId)
	if errors.Is(err, repo.ErrNotFound) {
		return api.DeleteBookingFile204Response{}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := h.removeBookingFile(ctx, req.TripId, f); err != nil {
		return nil, err
	}
	return api.DeleteBookingFile204Response{}, nil
}

// removeBookingFile deletes the bytes first, so a failure never leaves bytes with no record.
func (h *handlers) removeBookingFile(ctx context.Context, tripID string, f model.BookingFile) error {
	if err := h.media.Delete(ctx, f.Object(tripID)); err != nil {
		return err
	}
	if err := h.bookingFiles.Delete(ctx, tripID, f.BookingID, f.ID); err != nil {
		return err
	}
	if !f.Ready { // only finished uploads were counted
		return nil
	}
	return h.countUsage(ctx, tripID, model.UsageFiles, -1)
}

// deleteAllBookingFiles removes every file of a booking that is being deleted.
// Without file routes there is nothing to remove.
func (h *handlers) deleteAllBookingFiles(ctx context.Context, tripID, bookingID string) error {
	if h.bookingFilesOff() {
		return nil
	}
	list, err := h.bookingFiles.List(ctx, tripID, bookingID)
	if err != nil {
		return err
	}
	for _, f := range list {
		if err := h.removeBookingFile(ctx, tripID, f); err != nil {
			return err
		}
	}
	return nil
}
