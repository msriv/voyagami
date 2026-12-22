package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"testing"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

type fakeSaved struct{ list []model.SavedPlace }

func (f *fakeSaved) Save(ctx context.Context, trip string, p model.SavedPlace) (model.SavedPlace, error) {
	if err := p.Validate(); err != nil {
		return p, err
	}
	if old, err := f.Get(ctx, trip, p.ID()); err == nil {
		return old, nil
	}
	f.list = append(f.list, p)
	return p, nil
}
func (f *fakeSaved) List(context.Context, string) ([]model.SavedPlace, error) { return f.list, nil }
func (f *fakeSaved) Get(_ context.Context, _, id string) (model.SavedPlace, error) {
	for _, p := range f.list {
		if p.ID() == id {
			return p, nil
		}
	}
	return model.SavedPlace{}, repo.ErrNotFound
}
func (f *fakeSaved) Delete(_ context.Context, _, id string) error {
	for i, p := range f.list {
		if p.ID() == id {
			f.list = append(f.list[:i:i], f.list[i+1:]...)
			break
		}
	}
	return nil
}

func TestSavedPlaces(t *testing.T) {
	trips, saved := newFakeTrips(), &fakeSaved{}
	v := tokenVerifier{"owner": "u-owner", "viewer": "u-viewer", "other": "u-other"}
	h := NewHandler(slog.New(slog.DiscardHandler), v, WithTrips(trips), WithSavedPlaces(saved))
	var trip api.Trip
	_ = json.Unmarshal(call(h, "POST", "/v1/trips", "owner", newTripBody).Body.Bytes(), &trip)
	trips.members[trip.Id]["u-viewer"] = model.Member{UID: "u-viewer", Role: model.RoleViewer, Status: model.MemberActive}
	path := "/v1/trips/" + trip.Id + "/saved"

	save := func(who, body string) (int, api.SavedPlace) {
		rec := call(h, "POST", path, who, body)
		var s api.SavedPlace
		_ = json.Unmarshal(rec.Body.Bytes(), &s)
		return rec.Code, s
	}
	c, lake := save("owner", `{"place":{"name":"Hoan Kiem Lake","lat":21.0288,"lng":105.8522},"note":"at dawn"}`)
	if c != 201 || lake.Id == "" || lake.SavedBy != "u-owner" || lake.Place.Name == nil || *lake.Place.Name != "Hoan Kiem Lake" {
		t.Fatalf("save: %d %+v", c, lake)
	}
	// Kept once, by whoever was first.
	if _, again := save("viewer", `{"place":{"name":"hoan kiem lake","lat":21.0288,"lng":105.8522}}`); again.Id != lake.Id || again.SavedBy != "u-owner" || len(saved.list) != 1 {
		t.Fatalf("saved twice: %+v", again)
	}
	if c, _ := save("owner", `{"place":{"name":" ","lat":1,"lng":1}}`); c != 400 {
		t.Fatalf("no name: %d", c)
	}
	if c, _ := save("other", `{"place":{"name":"X","lat":1,"lng":1}}`); c != 404 {
		t.Fatalf("not on the trip: %d", c)
	}
	_, mine := save("viewer", `{"place":{"name":"Pho 10","lat":21.03,"lng":105.84}}`)
	if c := call(h, "DELETE", path+"/"+lake.Id, "viewer", "").Code; c != 403 {
		t.Fatalf("a viewer took off someone else's: %d", c)
	}
	for _, x := range []struct{ who, id string }{{"viewer", mine.Id}, {"owner", lake.Id}, {"viewer", lake.Id}} {
		if c := call(h, "DELETE", path+"/"+x.id, x.who, "").Code; c != 204 {
			t.Fatalf("%s deletes %s: %d", x.who, x.id, c)
		}
	}
	var l api.SavedPlaceList
	_ = json.Unmarshal(call(h, "GET", path, "viewer", "").Body.Bytes(), &l)
	if l.Places == nil || len(l.Places) != 0 {
		t.Fatalf("left: %+v", l)
	}
}
