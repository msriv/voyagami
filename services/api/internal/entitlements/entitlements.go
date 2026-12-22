// Package entitlements decides what a person may do on their plan.
//
// Every limit is checked here, on the server. The app only reflects the answer.
// The numbers come from the Plans Spec board. Dev accounts that are not
// plan mock accounts skip every limit (see User.Unlimited); Free holds the real values.
package entitlements

import (
	"sort"
	"time"
)

// Feature is something a plan can limit.
type Feature string

// Counted features have a number limit. Flag features are on or off.
const (
	// UpcomingTrips counts a person's upcoming trips. Past trips are not counted.
	UpcomingTrips Feature = "upcomingTrips"
	// BestOrder counts route-optimisation runs on a trip.
	BestOrder Feature = "bestOrder"
	// ForwardedBookings counts bookings imported from forwarded email on a trip.
	ForwardedBookings Feature = "forwardedBookings"
	// Files counts files attached to a trip.
	Files Feature = "files"
	// JournalPhotos counts photos in a trip's journal.
	JournalPhotos Feature = "journalPhotos"
	// AskDrafts counts a person's Ask drafts in the current month.
	AskDrafts Feature = "askDrafts"
	// RecapSeconds is the longest recap video a trip may make. Free is capped and
	// watermarked; Plus, a Trip Pass or a Plus crew member lifts both. It is a
	// length, not a counter, so Used is always 0. Use Recap for the full answer.
	RecapSeconds Feature = "recapSeconds"

	// TopPicks is how many recommendations a person sees per category. It is a
	// cap on a list, not a counter, so Used is always 0. Use PickLimit.
	TopPicks Feature = "topPicks"

	// MultiCurrency lets a trip hold expenses in more than one currency.
	MultiCurrency Feature = "multiCurrency"
	// LiveCrewMap shows the crew's live locations all day.
	LiveCrewMap Feature = "liveCrewMap"
	// ReceiptScans reads receipts and splits them by item.
	ReceiptScans Feature = "receiptScans"
	// OfflineMaps downloads maps for use without a signal.
	OfflineMaps Feature = "offlineMaps"
	// GmailImport finds bookings in the person's inbox.
	GmailImport Feature = "gmailImport"
	// DarkMode switches the app to its dark theme.
	DarkMode Feature = "darkMode"

	// The always-free features. No plan, limit table or override can close them.
	JoinTrip    Feature = "joinTrip"
	SettleUp    Feature = "settleUp"
	MeetPoints  Feature = "meetPoints"
	DataExport  Feature = "dataExport"
	OfflinePlan Feature = "offlinePlan"
)

// Unlimited as a limit means no cap. For a flag feature, 0 means Plus only and
// anything else means open to everyone.
const Unlimited = -1

// scope says who a Plus or Trip Pass unlocks a feature for.
type scope int

const (
	// scopeFree is never limited.
	scopeFree scope = iota
	// scopeAccount unlocks only for the person who has Plus. A Trip Pass never opens it.
	scopeAccount
	// scopeUser unlocks for the person who has Plus, or anyone on a trip with a pass.
	scopeUser
	// scopeTrip unlocks for everyone on the trip when any member has Plus or the trip has a pass.
	scopeTrip
)

// kind says how a feature is limited on Free.
type kind int

const (
	// flag is on or off: closed on Free when the limit is 0.
	flag kind = iota
	// perPerson counts what the person has used (User.Used).
	perPerson
	// perTrip counts what the trip has used (Trip.Used).
	perTrip
	// size is the longest or largest one may be, so nothing is counted.
	size
)

type rule struct {
	scope scope
	kind  kind
	// free is what a person without Plus gets. 0 closes a flag.
	free int
}

// rules is the one place that says which plan opens what. A new feature is a
// constant above, a line here and its name in PlanFeature in api/openapi.yaml.
// docs/entitlements.md has the steps.
var rules = map[Feature]rule{
	UpcomingTrips:     {scopeAccount, perPerson, 2},
	AskDrafts:         {scopeAccount, perPerson, 3},
	DarkMode:          {scopeAccount, flag, 0},
	JournalPhotos:     {scopeUser, perTrip, 30},
	TopPicks:          {scopeUser, size, 5},
	ReceiptScans:      {scopeUser, flag, 0},
	OfflineMaps:       {scopeUser, flag, 0},
	GmailImport:       {scopeUser, flag, 0},
	BestOrder:         {scopeTrip, perTrip, 1},
	ForwardedBookings: {scopeTrip, perTrip, 5},
	Files:             {scopeTrip, perTrip, 3},
	RecapSeconds:      {scopeTrip, size, 30},
	MultiCurrency:     {scopeTrip, flag, 0},
	LiveCrewMap:       {scopeTrip, flag, 0},
	JoinTrip:          {scope: scopeFree},
	SettleUp:          {scope: scopeFree},
	MeetPoints:        {scope: scopeFree},
	DataExport:        {scope: scopeFree},
	OfflinePlan:       {scope: scopeFree},
}

// Limits holds what a person without Plus gets, per feature.
type Limits map[Feature]int

// Free returns the Free plan values from the Plans Spec board.
func Free() Limits {
	l := Limits{}
	for f, r := range rules {
		if r.scope != scopeFree {
			l[f] = r.free
		}
	}
	return l
}

// NoLimits returns a table with every limit off, for dev.
func NoLimits() Limits {
	l := Free()
	for f := range l {
		l[f] = Unlimited
	}
	return l
}

// Subscription is how a person's Plus is running. The app shows it on the
// Manage subscription screen.
type Subscription struct {
	// Trial is true while the Plus comes from a free trial, not a purchase.
	Trial bool
	// EndsAt is when the subscription renews or ends, or when the trial ends.
	// Zero when the store has not told us.
	EndsAt       time.Time
	WillRenew    bool
	BillingIssue bool
	ProductID    string
}

// User is what the service needs to know about the person asking.
type User struct {
	// Plus is true while the person has an active Plus subscription or trial.
	Plus bool
	// Sub says how Plus is running, and is nil without it. Dev mock accounts have none.
	Sub *Subscription
	// TrialEndedAt is when the person's trial ended, while they have had no Plus
	// since. Zero otherwise.
	TrialEndedAt time.Time
	// Unlimited lifts every limit for the person. Only dev accounts that are not
	// one of the plan mock accounts get it, so the owner can test without caps.
	Unlimited bool
	// Used holds the person's own counters: UpcomingTrips and AskDrafts.
	Used map[Feature]int
}

// Trip is what the service needs to know about the trip. A nil Trip means the
// check is not about one trip.
type Trip struct {
	// Pass is true while the trip has an active Trip Pass.
	Pass bool
	// PassBoughtBy and PassEndsOn describe the pass when Pass is true. PassEndsOn
	// is YYYY-MM-DD, or "" when the trip has no end date.
	PassBoughtBy, PassEndsOn string
	// MemberPlus is true when any member of the trip has Plus.
	MemberPlus bool
	// Used holds the trip's counters: BestOrder, ForwardedBookings, Files and JournalPhotos.
	Used map[Feature]int
}

// Decision is the answer to a check.
type Decision struct {
	Allowed bool
	// Limit is the cap, or Unlimited. For a flag feature it is 0 when closed.
	Limit int
	// Used is how many the person or trip has already used.
	Used int
	// NeedsPlus is true when the answer is no and Plus (or a Trip Pass) would change it.
	NeedsPlus bool
	// ReadOnly is true when the person or trip is already over the cap, which
	// happens after a downgrade. The existing content stays and can be read, but
	// not changed, until the count is back under the cap or Plus returns.
	ReadOnly bool
}

// Service answers entitlement checks.
type Service struct {
	free Limits
}

// New returns a service that gives Free people the given limits.
func New(free Limits) *Service { return &Service{free: free} }

// Check says whether the user may add one more of a counted feature, or use a
// flag feature. Unknown features are refused.
func (s *Service) Check(user User, trip *Trip, f Feature) Decision {
	r, known := rules[f]
	if !known {
		return Decision{}
	}
	if r.scope == scopeFree {
		return Decision{Allowed: true, Limit: Unlimited}
	}
	used := user.Used[f]
	if trip != nil && r.kind == perTrip {
		used = trip.Used[f]
	}
	if user.Unlimited {
		return Decision{Allowed: true, Limit: Unlimited, Used: used}
	}
	if unlocked(r.scope, user, trip) {
		return Decision{Allowed: true, Limit: Unlimited, Used: used}
	}
	limit, ok := s.free[f]
	if !ok {
		return Decision{Used: used, NeedsPlus: true}
	}
	switch {
	case limit == Unlimited:
		return Decision{Allowed: true, Limit: Unlimited, Used: used}
	case r.kind == flag:
		return Decision{Allowed: limit != 0, Limit: limit, Used: used, NeedsPlus: limit == 0}
	default:
		ok := used < limit
		return Decision{Allowed: ok, Limit: limit, Used: used, NeedsPlus: !ok, ReadOnly: used > limit}
	}
}

func unlocked(sc scope, user User, trip *Trip) bool {
	if user.Plus {
		return true
	}
	if trip == nil {
		return false
	}
	if trip.Pass && sc != scopeAccount {
		return true
	}
	return sc == scopeTrip && trip.MemberPlus
}

// All lists every feature the service knows, in a stable order.
func All() []Feature {
	all := make([]Feature, 0, len(rules))
	for f := range rules {
		all = append(all, f)
	}
	sort.Slice(all, func(i, j int) bool { return all[i] < all[j] })
	return all
}

// RecapPolicy is what a trip's recap video may be.
type RecapPolicy struct {
	// MaxSeconds is the longest recap, or Unlimited.
	MaxSeconds int
	// Watermark is true when the video carries the Voyagami watermark.
	Watermark bool
}

// Recap says how long a recap video may be and whether it is watermarked. The
// whole crew gets the Plus answer when any member has Plus or the trip has a pass.
func (s *Service) Recap(user User, trip *Trip) RecapPolicy {
	d := s.Check(user, trip, RecapSeconds)
	return RecapPolicy{MaxSeconds: d.Limit, Watermark: d.Limit != Unlimited}
}

// PickLimit is how many recommendations the person may see per category, or
// Unlimited. Free sees the top 5; Plus, or a Trip Pass on the trip, sees all.
func (s *Service) PickLimit(user User, trip *Trip) int {
	return s.Check(user, trip, TopPicks).Limit
}
