package server

import (
	"encoding/json"
	"log/slog"
	"strings"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
)

func TestOfflineMaps(t *testing.T) {
	trips := newFakeTrips()
	media := &fakeMedia{objects: map[string]storedObject{"maps/hanoi.pack": {2_000_000, "application/octet-stream"}}}
	handler := func(plus bool) func(token string) (int, api.OfflineMapList, api.Error) {
		h := NewHandler(slog.New(slog.DiscardHandler), tokenVerifier{"owner": "u-owner", "other": "u-other"}, WithTrips(trips),
			WithBookingFiles(&fakeBookingFiles{byID: map[string]model.BookingFile{}}, media),
			WithEntitlements(entitlements.New(entitlements.Free()), fakePlans{user: entitlements.User{Plus: plus}}))
		return func(token string) (int, api.OfflineMapList, api.Error) {
			rec := call(h, "GET", "/v1/trips/t1/offline-maps", token, "")
			var l api.OfflineMapList
			var e api.Error
			_ = json.Unmarshal(rec.Body.Bytes(), &l)
			_ = json.Unmarshal(rec.Body.Bytes(), &e)
			return rec.Code, l, e
		}
	}
	// Hanoi twice, and Hue, which has no map yet.
	trips.trips["t1"] = model.Trip{ID: "t1", Destinations: []model.Destination{
		{Name: "Hanoi", CountryCode: "VN"}, {Name: "Ha Noi", CountryCode: "VN"}, {Name: "Hue", CountryCode: "VN"},
	}}
	trips.members["t1"] = map[string]model.Member{"u-owner": {UID: "u-owner", Role: model.RoleOwner, Status: model.MemberActive}}

	code, list, _ := handler(true)("owner")
	if code != 200 || len(list.Maps) != 1 || list.Maps[0].CityId != "hanoi" || list.Maps[0].Size != 2_000_000 || !strings.Contains(list.Maps[0].Url, "maps/hanoi.pack") {
		t.Fatalf("plus: %d %+v", code, list)
	}
	if code, _, e := handler(false)("owner"); code != 403 || e.Code != "limit_reached" || e.Feature == nil || *e.Feature != "offlineMaps" {
		t.Fatalf("free: %d %+v", code, e)
	}
	if code, _, _ := handler(true)("other"); code != 404 {
		t.Fatalf("not on the trip: %d", code)
	}
}
