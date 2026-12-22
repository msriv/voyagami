package main

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
	"github.com/msriv/voyagami/services/api/internal/signin"
)

const (
	devPlanFree = "free"
	devPlanPlus = "plus"
	devPlanPass = "pass"
)

// devPerson is a dev account that stands for one way of seeing the app.
type devPerson struct {
	phone string
	name  string
	plan  string
}

// The people to test as. Their numbers are in the reserved fictional 555-01xx
// range, so they never reach a real phone. Sign in with any of them and the
// stub code 123456; every other number is an ordinary dev account with no limits.
// The app has the same list in src/dev/ViewAs.tsx.
var (
	devOwners = []devPerson{
		{"+15555550101", "Test owner, Free", devPlanFree},
		{"+15555550102", "Test owner, Plus", devPlanPlus},
		{"+15555550103", "Test owner, Trip Pass", devPlanPass},
	}
	devEditor = devPerson{"+15555550104", "Test editor", devPlanFree}
	devViewer = devPerson{"+15555550105", "Test viewer", devPlanFree}
)

// devTripTitles names each owner's trip after the plan that covers its crew.
var devTripTitles = map[string]string{
	devPlanFree: "Test trip, no Plus",
	devPlanPlus: "Test trip with Plus",
	devPlanPass: "Test trip with a Trip Pass",
}

// devAccounts finds or makes the account behind a number.
type devAccounts interface {
	Account(ctx context.Context, phone string, dev signin.Device) (model.User, error)
}

// devPlanStore marks an account as a plan mock.
type devPlanStore interface {
	DevPlan(ctx context.Context, uid string) (string, error)
	SetDevPlan(ctx context.Context, uid, plan string) error
}

type devUsers interface {
	Update(ctx context.Context, id string, p model.UserPatch) (model.User, error)
}

type devTrips interface {
	Get(ctx context.Context, id string) (model.Trip, error)
	Create(ctx context.Context, t model.Trip, owner model.Member) (model.Trip, error)
	Update(ctx context.Context, id string, p model.TripPatch) (model.Trip, error)
	Member(ctx context.Context, tripID, uid string) (model.Member, error)
	AddMember(ctx context.Context, tripID string, m model.Member) error
}

type devStops interface {
	Create(ctx context.Context, s model.Stop) (model.Stop, error)
}

// devPeopleSignIn wraps sign-in for the test people. Signing in as one of them
// puts that account back on its plan, which undoes a test purchase, and makes
// sure the test trips exist.
//
// The mark lives on the account, so the plan follows the account, not the
// server. The pass mock is Free itself, but every trip it belongs to counts as
// having a Trip Pass, so the crew sees that plan too.
//
// Anyone who reads this repository can sign in as these people on dev, so they
// are only ever put on their own trips, never on a real person's.
type devPeopleSignIn struct {
	*signin.Service
	accounts devAccounts
	plans    devPlanStore
	users    devUsers
	trips    devTrips
	stops    devStops
}

func (d devPeopleSignIn) Verify(ctx context.Context, phone, code string, dev signin.Device) (signin.Tokens, error) {
	t, err := d.Service.Verify(ctx, phone, code, dev)
	if err != nil || !isDevPerson(phone) {
		return t, err
	}
	if err := d.prepare(ctx, phone, dev, time.Now().UTC()); err != nil {
		return signin.Tokens{}, fmt.Errorf("prepare test people: %w", err)
	}
	return t, nil
}

func isDevPerson(phone string) bool {
	for _, p := range append([]devPerson{devEditor, devViewer}, devOwners...) {
		if p.phone == phone {
			return true
		}
	}
	return false
}

// prepare makes the accounts, plans and trips of the test people. It is safe to run again.
func (d devPeopleSignIn) prepare(ctx context.Context, phone string, dev signin.Device, now time.Time) error {
	member := func(p devPerson, role model.Role) (model.Member, error) {
		u, err := d.accounts.Account(ctx, p.phone, dev)
		if err != nil {
			return model.Member{}, err
		}
		if u.DisplayName == "" {
			if _, err := d.users.Update(ctx, u.ID, model.UserPatch{DisplayName: &p.name}); err != nil {
				return model.Member{}, err
			}
			u.DisplayName = p.name
		}
		// The others keep a test purchase, so the crew can be looked at after one.
		marked, err := d.plans.DevPlan(ctx, u.ID)
		if err != nil {
			return model.Member{}, err
		}
		if p.phone == phone || marked == "" {
			if err := d.plans.SetDevPlan(ctx, u.ID, p.plan); err != nil {
				return model.Member{}, err
			}
		}
		return model.Member{UID: u.ID, DisplayName: u.DisplayName, Role: role}, nil
	}
	editor, err := member(devEditor, model.RoleEditor)
	if err != nil {
		return err
	}
	viewer, err := member(devViewer, model.RoleViewer)
	if err != nil {
		return err
	}
	for _, p := range devOwners {
		owner, err := member(p, model.RoleOwner)
		if err != nil {
			return err
		}
		if err := d.trip(ctx, p.plan, owner, []model.Member{editor, viewer}, now); err != nil {
			return err
		}
	}
	return nil
}

// trip makes one plan's test trip when it is missing. One that exists stays as the
// tester changed it, roles and removed people included, but gets new dates once it has ended.
func (d devPeopleSignIn) trip(ctx context.Context, plan string, owner model.Member, crew []model.Member, now time.Time) error {
	id := "dev-test-" + plan
	day := func(n int) string { return now.AddDate(0, 0, n).Format(time.DateOnly) }
	dates := model.TripDates{Start: day(14), End: day(16)}

	t, err := d.trips.Get(ctx, id)
	switch {
	case errors.Is(err, repo.ErrNotFound):
		if err := d.newTrip(ctx, model.Trip{ID: id, Title: devTripTitles[plan], Dates: dates}, owner); err != nil {
			return err
		}
	case err != nil:
		return err
	case t.Dates.End != "" && t.Dates.End < day(0):
		if _, err := d.trips.Update(ctx, id, model.TripPatch{Dates: &dates}); err != nil {
			return err
		}
	}
	for _, m := range crew {
		// Someone who left or was removed still has a member record, so they are not put back.
		if _, err := d.trips.Member(ctx, id, m.UID); err == nil {
			continue
		} else if !errors.Is(err, repo.ErrNotFound) {
			return err
		}
		if err := d.trips.AddMember(ctx, id, m); err != nil && !errors.Is(err, repo.ErrAlreadyExists) {
			return err
		}
	}
	return nil
}

func (d devPeopleSignIn) newTrip(ctx context.Context, t model.Trip, owner model.Member) error {
	const zone = "Asia/Ho_Chi_Minh"
	t.TimeZone, t.SettlementCurrency, t.Status = zone, "VND", model.TripPlanned
	t.Destinations = []model.Destination{{Name: "Hanoi", CountryCode: "VN", TimeZone: zone, LocalCurrency: "VND", Lat: 21.0285, Lng: 105.8542}}
	_, err := d.trips.Create(ctx, t, owner)
	if errors.Is(err, repo.ErrAlreadyExists) {
		return nil // another sign-in made it a moment ago
	}
	if err != nil {
		return err
	}
	for i, s := range []model.Stop{
		{Date: t.Dates.Start, Place: model.PlaceRef{Name: "Hoan Kiem Lake", Lat: 21.0288, Lng: 105.8525}, StartLocal: "09:00", DurationMin: 60},
		{Date: t.Dates.Start, Place: model.PlaceRef{Name: "Temple of Literature", Lat: 21.0294, Lng: 105.8355}, StartLocal: "11:00", DurationMin: 90},
		{Date: t.Dates.End, Place: model.PlaceRef{Name: "Long Bien Bridge", Lat: 21.0433, Lng: 105.8586}, StartLocal: "17:00", DurationMin: 60},
	} {
		s.ID, s.TripID, s.TimeZone, s.Order = model.NewID(), t.ID, zone, fmt.Sprintf("a%d", i+1)
		if _, err := d.stops.Create(ctx, s); err != nil {
			return err
		}
	}
	return nil
}
