package main

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/config"
	"github.com/msriv/voyagami/services/api/internal/entitlements"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
	"github.com/msriv/voyagami/services/api/internal/signin"
)

// devFake keeps accounts (their number is their ID), plans, trips and stops in memory.
type devFake struct {
	names   map[string]string
	plans   map[string]string
	trips   map[string]model.Trip
	members map[string]model.Member // by trip and person
	stops   int
}

func (f *devFake) Account(_ context.Context, phone string, _ signin.Device) (model.User, error) {
	return model.User{ID: phone, DisplayName: f.names[phone]}, nil
}

func (f *devFake) DevPlan(_ context.Context, uid string) (string, error) { return f.plans[uid], nil }

func (f *devFake) SetDevPlan(_ context.Context, uid, plan string) error {
	f.plans[uid] = plan
	return nil
}

type devFakeUsers struct{ *devFake }

func (f devFakeUsers) Update(_ context.Context, id string, p model.UserPatch) (model.User, error) {
	f.names[id] = *p.DisplayName
	return model.User{}, nil
}

type devFakeTrips struct{ *devFake }

func (f devFakeTrips) Get(_ context.Context, id string) (model.Trip, error) {
	t, ok := f.trips[id]
	if !ok {
		return t, repo.ErrNotFound
	}
	return t, nil
}

func (f devFakeTrips) Create(_ context.Context, t model.Trip, owner model.Member) (model.Trip, error) {
	f.trips[t.ID] = t
	f.members[t.ID+owner.UID] = owner
	return t, t.Validate()
}

func (f devFakeTrips) Update(_ context.Context, id string, p model.TripPatch) (model.Trip, error) {
	t := f.trips[id]
	t.Dates = *p.Dates
	f.trips[id] = t
	return t, nil
}

func (f devFakeTrips) Member(_ context.Context, tripID, uid string) (model.Member, error) {
	m, ok := f.members[tripID+uid]
	if !ok {
		return m, repo.ErrNotFound
	}
	return m, nil
}

func (f devFakeTrips) AddMember(_ context.Context, tripID string, m model.Member) error {
	f.members[tripID+m.UID] = m
	return nil
}

type devFakeStops struct{ *devFake }

func (f devFakeStops) Create(_ context.Context, s model.Stop) (model.Stop, error) {
	f.stops++
	return s, s.Validate()
}

func TestTestPeopleGetTheirPlansRolesAndTrips(t *testing.T) {
	f := &devFake{names: map[string]string{}, plans: map[string]string{}, trips: map[string]model.Trip{}, members: map[string]model.Member{}}
	d := devPeopleSignIn{accounts: f, plans: f, users: devFakeUsers{f}, trips: devFakeTrips{f}, stops: devFakeStops{f}}
	prepare := func(phone string, now time.Time) {
		t.Helper()
		if err := d.prepare(context.Background(), phone, signin.Device{}, now); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	prepare(devViewer.phone, now)

	if len(f.trips) != 3 || len(f.members) != 9 || f.stops != 9 {
		t.Fatalf("want 3 trips of 3 people and 3 stops, got %d trips, %d members, %d stops", len(f.trips), len(f.members), f.stops)
	}
	for _, o := range devOwners {
		trip := "dev-test-" + o.plan
		if f.plans[o.phone] != o.plan || f.members[trip+o.phone].Role != model.RoleOwner {
			t.Errorf("%s: plan %q, role %q", o.name, f.plans[o.phone], f.members[trip+o.phone].Role)
		}
		if f.members[trip+devEditor.phone].Role != model.RoleEditor || f.members[trip+devViewer.phone].Role != model.RoleViewer {
			t.Errorf("%s: wrong crew", trip)
		}
	}
	if f.plans[devEditor.phone] != devPlanFree || f.plans[devViewer.phone] != devPlanFree {
		t.Error("the crew must be on Free, so only the owner's plan opens things")
	}

	// What the tester changed stays, and a test purchase lasts until that person signs in again.
	free := devOwners[0].phone
	f.plans[free] = "bought"
	changed := f.members["dev-test-free"+devViewer.phone]
	changed.Role = model.RoleEditor
	f.members["dev-test-free"+devViewer.phone] = changed
	prepare(devViewer.phone, now)
	if f.plans[free] != "bought" || f.members["dev-test-free"+devViewer.phone].Role != model.RoleEditor || f.stops != 9 {
		t.Error("a second sign-in must not undo what the tester did")
	}
	prepare(free, now)
	if f.plans[free] != devPlanFree {
		t.Error("signing in as someone puts them back on their plan")
	}

	// A trip that has ended moves on.
	prepare(free, now.AddDate(0, 1, 0))
	if got := f.trips["dev-test-free"].Dates.Start; got != "2027-02-05" {
		t.Errorf("start after a month: %s", got)
	}
}

func TestTestNumbersAreFictional(t *testing.T) {
	seen := map[string]bool{}
	for _, p := range append([]devPerson{devEditor, devViewer}, devOwners...) {
		if seen[p.phone] || len(p.phone) != 12 || !strings.HasPrefix(p.phone, "+155555501") || !isDevPerson(p.phone) {
			t.Errorf("%s: %s is used twice or not in the fictional 555-01xx range", p.name, p.phone)
		}
		seen[p.phone] = true
	}
	if isDevPerson("+14155550123") {
		t.Error("an ordinary number must stay an ordinary account")
	}
}

func TestLimitsForIsFreeEverywhere(t *testing.T) {
	if limitsFor(config.Config{Env: "dev"})[entitlements.UpcomingTrips] != 2 {
		t.Error("the table must be the Free values; dev opens it per account")
	}
}
