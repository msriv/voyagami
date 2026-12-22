# Entitlements

Every plan limit is decided on the server by `services/api/internal/entitlements`. The app only reflects the answer. The numbers come from the Plans Spec board. One thing there has changed: Plus is sold monthly as well as yearly (VOY-239). The free trial and the Trip Pass credit are for yearly only.

## Using it

```go
svc := entitlements.New(entitlements.Free())
d := svc.Check(user, trip, entitlements.BestOrder)
// d.Allowed, d.Limit (-1 is unlimited), d.Used, d.NeedsPlus
```

- `Check` asks about adding one more of a counted feature (`used < limit`), or using a flag feature. Pass `nil` for the trip when the check is not about one trip.
- `User.Plus` is true for an active subscription or trial. `User.Used` holds the person's counters (`UpcomingTrips`, `AskDrafts`).
- `Trip.Pass` is an active Trip Pass. `Trip.MemberPlus` is true when any member has Plus. `Trip.Used` holds the trip's counters (`BestOrder`, `ForwardedBookings`, `Files`, `JournalPhotos`).
- Unknown features are refused.

## Adding a feature

1. Server: a constant and one line in `rules` in `entitlements.go`: who it opens for, how it is limited, and what Free gets. Who it opens for is one of:
   - `scopeTrip`: the whole crew, when anyone has Plus or the trip has a Trip Pass.
   - `scopeUser`: the person with Plus, or anyone on a trip with a Trip Pass.
   - `scopeAccount`: only the person with Plus. A Trip Pass never opens it.
2. Contract: its name in `PlanFeature` in `api/openapi.yaml`, then `make api-client`. A test fails when the two lists differ.
3. Endpoint: refuse with `overLimit` (it answers `403 limit_reached`, and the app opens the paywall by itself). A feature that lives only on the phone, like dark mode, has no endpoint to refuse it.
4. App: `usePlanGate("receiptScans", tripId)`. Use `allowed` to show or hide something, or `run(action)` on a button everyone sees; it opens the paywall when the plan is too small.
5. Its words: a row in `CompareTable`, and its own paywall text in `Paywall.tsx` if the general one is too vague.

Plus monthly, Plus yearly and the free trial open the same features. The store product is only told apart on the Manage subscription screen (`subscription.productId`).

## Rules

- Free values: 2 upcoming trips, 1 best order per trip, 5 forwarded bookings, 3 files, 30 photos, 3 Ask drafts a month. Multi-currency, live crew map, receipt scans, offline maps, Gmail import and dark mode are Plus only.
- Whole-trip features (best order, bookings, files, multi-currency, live crew map) unlock for everyone on a trip when any member has Plus or the trip has a Trip Pass.
- A Trip Pass opens trip features for the crew but never the account ones: upcoming-trip count, Ask drafts, dark mode.
- Always free, whatever the table says: joining trips, settle-up, meet points, data export, offline plan and tickets.
- Every environment uses the Free table. In dev, an account with no mock plan gets `User.Unlimited` and skips it; the three mock accounts get Free, Plus and Trip Pass (see `limits.md`).
- Downgrading never deletes data. When a person or trip is over a cap (for example after Plus ends), `Decision.ReadOnly` is true: the content stays and can be read, but it cannot be changed until the count is back under the cap or Plus returns. Being exactly at the cap is full, not read-only.

## Endpoints and app hook

- `GET /v1/me/entitlements` answers every feature for the caller with no trip in view.
- `GET /v1/trips/{tripId}/entitlements` answers for one trip, so a Trip Pass or a crew member's Plus counts. Non-members get 404.
- Both return `{plan, features}` where each feature is `{allowed, limit, used, needsPlus}`. They answer 503 if plans are not wired.
- The trip's answer also carries `pass: {boughtBy, endsOn}` while the trip has a Trip Pass that works: `boughtBy` is the member's id, `endsOn` is the last day the pass works (trip end date plus 2 days) and is left out when the trip has no end date.
- The answers carry `subscription: {state, endsAt, willRenew, billingIssue, productId}` while the person has Plus of their own (a subscription or a trial). `endsAt` is the renewal date when `willRenew` is true, else the end date. It is left out on Free and when Plus comes only from a crew member or a Trip Pass.
- `GET /v1/me/entitlements` also carries `trialEndedAt` when the person's free trial ended and they have had no Plus of their own since. The app uses it to show the trial-ended screen once.
- Plan facts come from the server-owned `entitlements/{uid}` Firestore document (`plus.active`, a future `trial.endsAt`, `usage.askDrafts`). No document means Free.
- Trip Passes and per-trip counters have no storage yet, so they read as none and zero. Dev accounts without a mock plan have no limits anyway.
- Dark mode lives only on the phone: the choice is kept there (`src/theme/look.ts`) and the tabs tell the theme when the plan does not include it, which turns the app light and keeps the choice.
- In the app, `useEntitlement(feature, tripId?)` reflects the answer, and asks again each time its screen comes back. It allows nothing until the server has answered once. The last answer is kept on the phone, so a feature that was open stays open without a signal.

`DEV_PLAN=free` or `DEV_PLAN=plus` (dev only) forces every account onto that plan, mock accounts included.
