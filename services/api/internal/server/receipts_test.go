package server

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log/slog"
	"reflect"
	"strings"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/receipt"
	"github.com/msriv/voyagami/services/api/internal/vertex"
)

type fakeReceipts struct {
	likely []string
	got    receipt.Receipt
	err    error
}

func (f *fakeReceipts) Read(_ context.Context, _ []byte, likely []string) (receipt.Receipt, vertex.Usage, error) {
	f.likely = likely
	return f.got, vertex.Usage{}, f.err
}

func TestScanReceipt(t *testing.T) {
	trips := newFakeTrips()
	reader := &fakeReceipts{got: receipt.Receipt{
		Merchant: "Bun Cha 34", Date: "2027-02-02", Category: "food", Currency: "VND", TotalMinor: 235000,
		Items: []receipt.Item{{Name: "Bun cha", AmountMinor: 140000}},
	}}
	plans := &livePlans{plus: true, usage: map[model.UsageCounter]int{}}
	v := tokenVerifier{"owner": "u-owner", "viewer": "u-viewer", "other": "u-other"}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithTrips(trips), WithExpenses(newFakeExpenses()), WithReceipts(reader),
		WithEntitlements(entitlements.New(entitlements.Free()), plans))
	var trip api.Trip
	body := strings.Replace(newTripBody, `"countryCode":"VN"`, `"countryCode":"VN","localCurrency":"VND"`, 1)
	body = strings.Replace(body, `"settlementCurrency":"VND"`, `"settlementCurrency":"INR"`, 1)
	if err := json.Unmarshal(call(h, "POST", "/v1/trips", "owner", body).Body.Bytes(), &trip); err != nil {
		t.Fatal(err)
	}
	trips.members[trip.Id]["u-viewer"] = model.Member{UID: "u-viewer", Role: model.RoleViewer, Status: model.MemberActive}
	path := "/v1/trips/" + trip.Id + "/expenses/receipt"
	photo := `{"jpegBase64":"` + base64.StdEncoding.EncodeToString([]byte("\xff\xd8\xff receipt")) + `"}`

	rec := call(h, "POST", path, "owner", photo)
	var res struct{ Receipt *api.Receipt }
	_ = json.Unmarshal(rec.Body.Bytes(), &res)
	if r := res.Receipt; rec.Code != 200 || r == nil || r.Total != (api.Money{AmountMinor: 235000, Currency: "VND"}) ||
		*r.Merchant != "Bun Cha 34" || *r.Date != "2027-02-02" || *r.Category != "food" || len(r.Items) != 1 {
		t.Fatalf("scan: %d %s", rec.Code, rec.Body)
	}
	if want := []string{"VND", "INR"}; !reflect.DeepEqual(reader.likely, want) {
		t.Errorf("likely currencies %v, want %v", reader.likely, want)
	}

	for _, tt := range []struct {
		name, token, body string
		want              int
	}{
		{"viewer", "viewer", photo, 403},
		{"not on the trip", "other", photo, 404},
		{"signed out", "", photo, 401},
		{"not a photo", "owner", `{"jpegBase64":"aGVsbG8="}`, 400},
	} {
		if got := call(h, "POST", path, tt.token, tt.body).Code; got != tt.want {
			t.Errorf("%s: got %d, want %d", tt.name, got, tt.want)
		}
	}

	reader.err = receipt.ErrUnreadable
	if rec := call(h, "POST", path, "owner", photo); rec.Code != 200 || strings.Contains(rec.Body.String(), "receipt") {
		t.Errorf("unreadable: %d %s", rec.Code, rec.Body)
	}
	reader.err = errors.New("model down")
	if rec := call(h, "POST", path, "owner", photo); rec.Code != 503 {
		t.Errorf("model down: %d", rec.Code)
	}
	plans.plus = false
	if rec := call(h, "POST", path, "owner", photo); rec.Code != 403 || !strings.Contains(rec.Body.String(), `"feature":"receiptScans"`) {
		t.Errorf("Free: %d %s", rec.Code, rec.Body)
	}
}
