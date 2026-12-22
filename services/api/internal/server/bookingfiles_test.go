package server

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

type fakeBookingFiles struct{ byID map[string]model.BookingFile }

func (f *fakeBookingFiles) Create(_ context.Context, _ string, file model.BookingFile) (model.BookingFile, error) {
	if err := file.Validate(); err != nil {
		return model.BookingFile{}, err
	}
	file.CreatedAt = time.Now()
	f.byID[file.ID] = file
	return file, nil
}

func (f *fakeBookingFiles) Get(_ context.Context, _, bookingID, id string) (model.BookingFile, error) {
	file, ok := f.byID[id]
	if !ok || file.BookingID != bookingID {
		return model.BookingFile{}, repo.ErrNotFound
	}
	return file, nil
}

func (f *fakeBookingFiles) List(_ context.Context, _, bookingID string) ([]model.BookingFile, error) {
	var out []model.BookingFile
	for _, file := range f.byID {
		if file.BookingID == bookingID {
			out = append(out, file)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

func (f *fakeBookingFiles) MarkReady(ctx context.Context, tripID, bookingID, id string) (model.BookingFile, error) {
	file, err := f.Get(ctx, tripID, bookingID, id)
	if err != nil {
		return file, err
	}
	file.Ready = true
	f.byID[id] = file
	return file, nil
}

func (f *fakeBookingFiles) Delete(_ context.Context, _, _, id string) error {
	delete(f.byID, id)
	return nil
}

type storedObject struct {
	size  int64
	ctype string
}

// fakeMedia stands in for the bucket: put fakes an upload.
type fakeMedia struct{ objects map[string]storedObject }

func (m *fakeMedia) UploadURL(object, ctype string, maxSize int64, _ time.Time) (string, map[string]string, error) {
	return "https://upload.test/" + object, map[string]string{"Content-Type": ctype, "x-goog-content-length-range": fmt.Sprintf("0,%d", maxSize)}, nil
}

func (m *fakeMedia) DownloadURL(object, filename string, _ time.Time) (string, error) {
	return "https://download.test/" + object + "?name=" + filename, nil
}

func (m *fakeMedia) Stat(_ context.Context, object string) (int64, string, error) {
	o, ok := m.objects[object]
	if !ok {
		return 0, "", repo.ErrNotFound
	}
	return o.size, o.ctype, nil
}

func (m *fakeMedia) Delete(_ context.Context, object string) error {
	delete(m.objects, object)
	return nil
}

func TestBookingFiles(t *testing.T) {
	trips := newFakeTrips()
	v := tokenVerifier{"owner": "u-owner", "viewer": "u-viewer", "other": "u-other"}
	files := &fakeBookingFiles{byID: map[string]model.BookingFile{}}
	media := &fakeMedia{objects: map[string]storedObject{}}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithTrips(trips),
		WithBookings(&fakeBookings{byID: map[string]model.Booking{}}), WithBookingFiles(files, media))
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	trips.members[trip.Id]["u-viewer"] = model.Member{UID: "u-viewer", Role: model.RoleViewer, Status: model.MemberActive}
	var b api.Booking
	_ = json.Unmarshal(call(h, "POST", "/v1/trips/"+trip.Id+"/bookings", "owner", `{"kind":"activity","title":"Water puppets"}`).Body.Bytes(), &b)
	path := "/v1/trips/" + trip.Id + "/bookings/" + b.Id + "/files"
	ticket := `{"name":"ticket.pdf","contentType":"application/pdf","size":5000}`

	rec := call(h, "POST", path, "owner", ticket)
	var up api.BookingFileUpload
	_ = json.Unmarshal(rec.Body.Bytes(), &up)
	object := "trips/" + trip.Id + "/bookings/" + b.Id + "/files/" + up.FileId
	if rec.Code != 201 || up.Method != api.PUT || !strings.HasSuffix(up.Url, object) ||
		up.Headers["Content-Type"] != "application/pdf" || up.Headers["x-goog-content-length-range"] != "0,5000" || !up.ExpiresAt.After(time.Now()) {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}

	// Not uploaded yet: hidden from the list, finishing is a conflict, no download.
	var list api.BookingFileList
	_ = json.Unmarshal(call(h, "GET", path, "viewer", "").Body.Bytes(), &list)
	if len(list.Files) != 0 {
		t.Fatalf("pending file listed: %+v", list)
	}
	one := path + "/" + up.FileId
	if c := call(h, "POST", one+"/done", "owner", "").Code; c != 409 {
		t.Fatalf("done before upload: %d", c)
	}
	if c := call(h, "GET", one+"/download", "viewer", "").Code; c != 404 {
		t.Fatalf("download before upload: %d", c)
	}

	media.objects[object] = storedObject{4800, "application/pdf"}
	rec = call(h, "POST", one+"/done", "owner", "")
	var done api.BookingFile
	_ = json.Unmarshal(rec.Body.Bytes(), &done)
	if rec.Code != 200 || done.Name != "ticket.pdf" || done.Size != 5000 || done.CreatedBy != "u-owner" {
		t.Fatalf("done: %d %s", rec.Code, rec.Body)
	}
	_ = json.Unmarshal(call(h, "GET", path, "viewer", "").Body.Bytes(), &list)
	if len(list.Files) != 1 || list.Files[0].Id != up.FileId {
		t.Fatalf("list: %+v", list)
	}
	rec = call(h, "GET", one+"/download", "viewer", "")
	var link api.SignedLink
	_ = json.Unmarshal(rec.Body.Bytes(), &link)
	if rec.Code != 200 || !strings.Contains(link.Url, object) || !strings.Contains(link.Url, "ticket.pdf") {
		t.Fatalf("download: %d %s", rec.Code, rec.Body)
	}

	// An upload that does not match what was declared is removed.
	_ = json.Unmarshal(call(h, "POST", path, "owner", `{"name":"pass.png","contentType":"image/png","size":100}`).Body.Bytes(), &up)
	sneaky := "trips/" + trip.Id + "/bookings/" + b.Id + "/files/" + up.FileId
	media.objects[sneaky] = storedObject{100, "text/html"}
	if c := call(h, "POST", path+"/"+up.FileId+"/done", "owner", "").Code; c != 400 {
		t.Fatalf("wrong type: %d", c)
	}
	if _, ok := media.objects[sneaky]; ok {
		t.Fatal("a mismatched upload must be removed")
	}
	if _, ok := files.byID[up.FileId]; ok {
		t.Fatal("a mismatched upload's record must be removed")
	}

	for name, c := range map[string]struct {
		method, path, token, body string
		want                      int
	}{
		"viewer start":    {"POST", path, "viewer", ticket, 403},
		"outsider list":   {"GET", path, "other", "", 404},
		"missing booking": {"GET", "/v1/trips/" + trip.Id + "/bookings/nope/files", "owner", "", 404},
		"html":            {"POST", path, "owner", `{"name":"x.html","contentType":"text/html","size":10}`, 400},
		"too big":         {"POST", path, "owner", `{"name":"x.pdf","contentType":"application/pdf","size":20971521}`, 400},
		"empty":           {"POST", path, "owner", `{"name":"x.pdf","contentType":"application/pdf","size":0}`, 400},
		"path in name":    {"POST", path, "owner", `{"name":"../x.pdf","contentType":"application/pdf","size":10}`, 400},
		"viewer delete":   {"DELETE", one, "viewer", "", 403},
		"missing file":    {"POST", path + "/nope/done", "owner", "", 404},
	} {
		if got := call(h, c.method, c.path, c.token, c.body).Code; got != c.want {
			t.Errorf("%s: got %d, want %d", name, got, c.want)
		}
	}

	// Deleting the booking removes its files and their bytes.
	if c := call(h, "DELETE", "/v1/trips/"+trip.Id+"/bookings/"+b.Id, "owner", "").Code; c != 204 {
		t.Fatalf("delete booking: %d", c)
	}
	if len(files.byID) != 0 || len(media.objects) != 0 {
		t.Fatalf("left behind: %+v %+v", files.byID, media.objects)
	}
}

func TestBookingFilesCap(t *testing.T) {
	trips := newFakeTrips()
	v := tokenVerifier{"owner": "u-owner"}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithTrips(trips),
		WithBookings(&fakeBookings{byID: map[string]model.Booking{}}),
		WithBookingFiles(&fakeBookingFiles{byID: map[string]model.BookingFile{}}, &fakeMedia{objects: map[string]storedObject{}}))
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	var b api.Booking
	_ = json.Unmarshal(call(h, "POST", "/v1/trips/"+trip.Id+"/bookings", "owner", `{"kind":"stay","title":"Hotel"}`).Body.Bytes(), &b)
	path := "/v1/trips/" + trip.Id + "/bookings/" + b.Id + "/files"
	for i := 0; i < model.MaxBookingFiles; i++ {
		if c := call(h, "POST", path, "owner", `{"name":"a.jpg","contentType":"image/jpeg","size":10}`).Code; c != 201 {
			t.Fatalf("file %d: %d", i, c)
		}
	}
	if c := call(h, "POST", path, "owner", `{"name":"a.jpg","contentType":"image/jpeg","size":10}`).Code; c != 400 {
		t.Fatalf("over the cap: %d", c)
	}
}

func TestBookingFilesPlanLimit(t *testing.T) {
	plans := &livePlans{usage: map[model.UsageCounter]int{}}
	media := &fakeMedia{objects: map[string]storedObject{}}
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithTrips(newFakeTrips()),
		WithBookings(&fakeBookings{byID: map[string]model.Booking{}}),
		WithBookingFiles(&fakeBookingFiles{byID: map[string]model.BookingFile{}}, media),
		WithUsage(plans), WithEntitlements(entitlements.New(entitlements.Free()), plans))
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	var b api.Booking
	_ = json.Unmarshal(call(h, "POST", "/v1/trips/"+trip.Id+"/bookings", "owner", `{"kind":"stay","title":"Hotel"}`).Body.Bytes(), &b)
	path := "/v1/trips/" + trip.Id + "/bookings/" + b.Id + "/files"
	refused := func(rec *httptest.ResponseRecorder) bool {
		var e api.Error
		_ = json.Unmarshal(rec.Body.Bytes(), &e)
		return rec.Code == 403 && e.Code == "limit_reached" && e.Feature != nil && *e.Feature == "files"
	}

	// Four uploads start while there is room; only three can finish.
	ids := make([]string, 4)
	for i := range ids {
		var up api.BookingFileUpload
		_ = json.Unmarshal(call(h, "POST", path, "owner", `{"name":"a.jpg","contentType":"image/jpeg","size":10}`).Body.Bytes(), &up)
		ids[i] = up.FileId
		media.objects["trips/"+trip.Id+"/bookings/"+b.Id+"/files/"+up.FileId] = storedObject{10, "image/jpeg"}
	}
	for _, id := range ids[:3] {
		if rec := call(h, "POST", path+"/"+id+"/done", "owner", ""); rec.Code != 200 {
			t.Fatalf("done: %d %s", rec.Code, rec.Body)
		}
	}
	if rec := call(h, "POST", path+"/"+ids[3]+"/done", "owner", ""); !refused(rec) {
		t.Fatalf("fourth done: %d %s", rec.Code, rec.Body)
	}
	if len(media.objects) != 3 {
		t.Fatalf("a refused upload must be removed: %+v", media.objects)
	}
	if rec := call(h, "POST", path, "owner", `{"name":"a.jpg","contentType":"image/jpeg","size":10}`); !refused(rec) {
		t.Fatalf("fourth start: %d %s", rec.Code, rec.Body)
	}

	// Deleting one makes room, and deleting the booking gives all of them back.
	call(h, "DELETE", path+"/"+ids[0], "owner", "")
	if rec := call(h, "POST", path, "owner", `{"name":"a.jpg","contentType":"image/jpeg","size":10}`); rec.Code != 201 {
		t.Fatalf("after a delete: %d %s", rec.Code, rec.Body)
	}
	call(h, "DELETE", "/v1/trips/"+trip.Id+"/bookings/"+b.Id, "owner", "")
	if n := plans.usage[model.UsageFiles]; n != 0 {
		t.Fatalf("still counted: %d", n)
	}
}

func TestBookingFilesOff(t *testing.T) {
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithTrips(newFakeTrips()),
		WithBookings(&fakeBookings{byID: map[string]model.Booking{}}))
	if c := call(h, "GET", "/v1/trips/t/bookings/b/files", "owner", "").Code; c != 503 {
		t.Errorf("got %d", c)
	}
}
