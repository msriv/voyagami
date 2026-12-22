package server

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/importer"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/notify"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// fakeBookingMail gives everyone the address "box-<uid>".
type fakeBookingMail struct {
	full     bool
	mails    map[string][]model.BookingMail
	bookings *fakeBookings
}

func (f *fakeBookingMail) Address(_ context.Context, uid string) (string, error) {
	return "box-" + uid, nil
}

func (f *fakeBookingMail) NewAddress(_ context.Context, uid string) (string, error) {
	return "new-" + uid, nil
}

func (f *fakeBookingMail) Take(_ context.Context, name string, _ time.Time) (string, error) {
	uid, ok := strings.CutPrefix(name, "box-")
	if !ok {
		return "", repo.ErrNotFound
	}
	if f.full {
		return "", repo.ErrConflict
	}
	return uid, nil
}

func (f *fakeBookingMail) Add(_ context.Context, uid string, m model.BookingMail) error {
	f.mails[uid] = append(f.mails[uid], m)
	return nil
}

func (f *fakeBookingMail) List(_ context.Context, uid string, _ time.Time) ([]model.BookingMail, error) {
	return f.mails[uid], nil
}

func (f *fakeBookingMail) Delete(_ context.Context, uid, id string) error {
	var left []model.BookingMail
	for _, m := range f.mails[uid] {
		if m.ID != id {
			left = append(left, m)
		}
	}
	f.mails[uid] = left
	return nil
}

func (f *fakeBookingMail) MoveToTrip(ctx context.Context, uid, id, tripID string, bs []model.Booking) error {
	before := len(f.mails[uid])
	for _, b := range bs {
		if err := b.Validate(); err != nil {
			return err
		}
	}
	if _ = f.Delete(ctx, uid, id); len(f.mails[uid]) == before {
		return repo.ErrNotFound
	}
	for _, b := range bs {
		_, _ = f.bookings.Create(ctx, tripID, b)
	}
	return nil
}

type fakePush struct{ got []string }

func (f *fakePush) SendToUser(_ context.Context, uid string, m notify.Message) (int, error) {
	f.got = append(f.got, uid+": "+m.Title)
	return 1, nil
}

const testMail = "From: \"Not Asha\" <someone@example.com>\r\nSubject: Fwd\r\n\r\nFlight VN 1 is confirmed"

func TestBookingMail(t *testing.T) {
	trips, bookings := newFakeTrips(), &fakeBookings{byID: map[string]model.Booking{}}
	store := &fakeBookingMail{mails: map[string][]model.BookingMail{}, bookings: bookings}
	parser := &fakeParser{cands: []importer.Candidate{{Booking: model.Booking{Kind: "flight", Title: "VN 1"}, Confidence: 0.9}}}
	push := &fakePush{}
	plans := &livePlans{usage: map[model.UsageCounter]int{}}
	sum := sha256.Sum256([]byte("worker-secret"))
	v := tokenVerifier{"owner": "u-owner", "viewer": "u-viewer", "other": "u-other"}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithTrips(trips), WithBookings(bookings), WithImporter(parser),
		WithUsage(plans), WithEntitlements(entitlements.New(entitlements.Free()), plans),
		WithBookingMail(BookingMailConfig{Store: store, Push: push, Domain: "mail.example", SecretSHA256: hex.EncodeToString(sum[:])}))
	send := func(path, secret, to, mail string) int {
		req := httptest.NewRequest("POST", path+"?to="+to, strings.NewReader(mail))
		req.Header.Set("Authorization", "Bearer "+secret)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	in := "/v1/inbound/booking-mail"

	// Who may send: only the worker, only to an address somebody has.
	for _, tt := range []struct {
		name, path, secret, to, mail string
		want                         int
	}{
		{"no secret", in, "", "box-u-owner@mail.example", testMail, 401},
		{"the hash is not the secret", in, hex.EncodeToString(sum[:]), "box-u-owner@mail.example", testMail, 401},
		{"nobody's address", in, "worker-secret", "hello@mail.example", testMail, 404},
		{"not an email", in, "worker-secret", "box-u-owner@mail.example", "hi", 400},
		{"too big", in, "worker-secret", "box-u-owner@mail.example", testMail + strings.Repeat("x", maxMailBytes), 413},
		{"the open route is off outside dev", "/v1/dev/booking-mail", "", "box-u-owner", testMail, 404},
	} {
		if got := send(tt.path, tt.secret, tt.to, tt.mail); got != tt.want {
			t.Errorf("%s: %d, want %d", tt.name, got, tt.want)
		}
	}
	store.full = true
	if got := send(in, "worker-secret", "box-u-owner@mail.example", testMail); got != 429 {
		t.Errorf("over the day's limit: %d", got)
	}
	store.full = false
	parser.err = errors.New("model down")
	if got := send(in, "worker-secret", "box-u-owner@mail.example", testMail); got != 503 {
		t.Errorf("reader down: %d", got)
	}
	parser.err = nil
	if len(store.mails) != 0 || len(push.got) != 0 {
		t.Fatalf("something was kept: %+v %v", store.mails, push.got)
	}

	// A good one waits for its owner, joins no trip and shows to nobody else.
	if got := send(in, "worker-secret", "Box-U-Owner@mail.example", testMail); got != 204 {
		t.Fatalf("a good mail: %d", got)
	}
	if parser.got.Text != "Flight VN 1 is confirmed" || len(bookings.byID) != 0 || len(push.got) != 1 {
		t.Errorf("read %q, bookings %v, pushes %v", parser.got.Text, bookings.byID, push.got)
	}
	var box api.BookingMailbox
	_ = json.Unmarshal(call(h, "GET", "/v1/me/booking-mail", "owner", "").Body.Bytes(), &box)
	if box.Address == nil || *box.Address != "box-u-owner@mail.example" || len(box.Mails) != 1 || box.Mails[0].From != "someone@example.com" || len(box.Mails[0].Candidates) != 1 {
		t.Fatalf("the owner's mailbox: %+v", box)
	}
	if rec := call(h, "GET", "/v1/me/booking-mail", "other", ""); !strings.Contains(rec.Body.String(), `"mails":[]`) {
		t.Errorf("someone else's mailbox: %s", rec.Body)
	}

	// Adding it follows the trip's own rules.
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	trips.members[trip.Id]["u-viewer"] = model.Member{UID: "u-viewer", Role: model.RoleViewer, Status: model.MemberActive}
	add := "/v1/trips/" + trip.Id + "/bookings/from-mail"
	body := `{"mailId":"` + box.Mails[0].Id + `","bookings":[{"kind":"flight","title":"VN 1A"}]}`
	for _, tt := range []struct {
		name, who, body string
		want            int
	}{
		{"a viewer", "viewer", body, 403},
		{"not on the trip", "other", body, 404},
		{"no bookings", "owner", `{"mailId":"m","bookings":[]}`, 400},
		{"a booking with no title", "owner", `{"mailId":"` + box.Mails[0].Id + `","bookings":[{"kind":"flight","title":" "}]}`, 400},
	} {
		if rec := call(h, "POST", add, tt.who, tt.body); rec.Code != tt.want {
			t.Errorf("%s: %d, want %d: %s", tt.name, rec.Code, tt.want, rec.Body)
		}
	}
	plans.usage[model.UsageForwardedBookings] = 5
	if rec := call(h, "POST", add, "owner", body); rec.Code != 403 || !strings.Contains(rec.Body.String(), `"forwardedBookings"`) {
		t.Errorf("the sixth on Free: %d %s", rec.Code, rec.Body)
	}
	plans.usage[model.UsageForwardedBookings] = 4
	if rec := call(h, "POST", add, "owner", body); rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), "VN 1A") {
		t.Fatalf("add: %d %s", rec.Code, rec.Body)
	}
	if len(bookings.byID) != 1 || plans.usage[model.UsageForwardedBookings] != 5 {
		t.Errorf("bookings %v, used %v", bookings.byID, plans.usage)
	}
	plans.plus = true
	if rec := call(h, "POST", add, "owner", body); rec.Code != 404 {
		t.Errorf("the same email twice: %d", rec.Code)
	}

	// One with nothing to read still shows, so the person knows it came.
	parser.cands, parser.err = nil, importer.ErrNothingFound
	if got := send(in, "worker-secret", "box-u-owner@mail.example", testMail); got != 204 {
		t.Fatalf("nothing found: %d", got)
	}
	_ = json.Unmarshal(call(h, "POST", "/v1/me/booking-mail/address", "owner", "").Body.Bytes(), &box)
	if *box.Address != "new-u-owner@mail.example" || len(box.Mails) != 1 || len(box.Mails[0].Candidates) != 0 {
		t.Fatalf("after a new address: %+v", box)
	}
	if rec := call(h, "DELETE", "/v1/me/booking-mail/"+box.Mails[0].Id, "owner", ""); rec.Code != 204 || len(store.mails["u-owner"]) != 0 {
		t.Errorf("delete: %d, left %v", rec.Code, store.mails)
	}
}

func TestBookingMailOnDev(t *testing.T) {
	store := &fakeBookingMail{mails: map[string][]model.BookingMail{}}
	h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner"}, WithImporter(oneBooking{}), WithBookingMail(BookingMailConfig{Store: store, Dev: true}))
	if rec := call(h, "GET", "/v1/me/booking-mail", "owner", ""); rec.Code != 200 || strings.Contains(rec.Body.String(), "address") {
		t.Errorf("no domain, so no address: %d %s", rec.Code, rec.Body)
	}
	if rec := call(h, "POST", "/v1/dev/booking-mail?to=box-u-owner", "", testMail); rec.Code != 204 || len(store.mails["u-owner"]) != 1 {
		t.Errorf("the dev route: %d", rec.Code)
	}
	if rec := call(h, "POST", "/v1/inbound/booking-mail?to=box-u-owner", "", testMail); rec.Code != 404 {
		t.Errorf("with no secret set the worker's route is off: %d", rec.Code)
	}
}
