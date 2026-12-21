# Push notifications

## Device tokens

The app registers each install with `PUT /v1/me/devices/{deviceId}` (`platform` ios or android, `pushToken`) after sign-in and whenever the token changes, and removes it with `DELETE` on sign-out. One document per device at `users/{uid}/devices/{deviceId}`; calling again replaces the token. The server reads them with the Admin SDK; clients never read them.

## Sending

`notify.Service.SendToUser(uid, message)` sends to all of a person's devices through a `Notifier`:

- `notify.Log` (dev): sends nothing. Logs the platform, the last four characters of the token and the message `kind`. Never the title, body or data, which can hold names and places.
- `notify.FCM`: Firebase Cloud Messaging HTTP v1, using the API's own service identity (no key). iOS goes through FCM to APNs. The identity needs `roles/firebasecloudmessaging.admin` (granted in `infra/envs/dev/main.tf`).

A token the push service no longer knows (`UNREGISTERED`) deletes that device. One failing device does not stop the others.

Message `data` carries a `kind` and ids for the deep link, never free text typed by people. Real APNs credentials (an APNs key uploaded to the Firebase project) arrive in D4 and P2; until then iOS devices are accepted but pushes to them fail at the push service.

The crew notification tickets (VOY-157 and VOY-158) are what call `SendToUser`.

## Crew notifications

When someone joins a trip, adds a place, starts a poll, adds an expense or adds a meet point, the API sends a push to the other active members. The code is in `internal/notify/crew.go`; handlers report events through `WithCrewEvents`.

- Title is the trip title. Body is the actor's name and what they did, for example "Asha added a place". No free text from people goes in a push.
- Data carries `kind`, `tripId` and `route`. The route opens the matching trip screen (crew, itinerary, polls, money, live).
- Settings: the person's `notifications` map. `all: false` mutes everything; a kind set to false mutes that kind.
- Quiet window: at most one push per kind, trip, actor and person each minute, so a burst of edits is one buzz.
- Dev logs pushes instead of sending them. Other environments send through FCM.

- Quiet hours: no crew push while the person's quiet hours cover now, read in their `timeZone`. A push skipped this way is dropped, not held for later.
- Muted trips: no crew push from a trip in the person's `mutedTrips`.

Not done yet: a Pub/Sub queue and a morning digest of what was skipped. The quiet window is in memory per instance.

## Notification settings

`GET /v1/me` returns `notifications`, `quietHours`, `mutedTrips` and `timeZone`, and `PATCH /v1/me` replaces each one sent. Notification keys are `all`, the five event kinds and `trialEnding`; a missing key means on; unknown keys answer 400. `quietHours` is `{enabled, start, end}` in 24-hour HH:MM and may cross midnight. The app sends the phone's IANA time zone with each quiet-hours change.

The Notifications screen under Profile has one switch per kind, quiet hours (start 21:00 to 23:00, end 06:00 to 08:00, shown in the person's clock format) and a mute switch for each trip.

Not done: asking for the push permission at a useful moment and registering the device token. The onboarding screen asks for permission already, but registering a token needs Firebase config files from Mihir.

## Trial ending reminder

Two days before a free trial ends, the person gets "Your free trial ends soon". The code is `internal/notify/trial.go`; a scheduler calls `POST /v1/jobs/trial-reminders` (setup in `infra/README.md`, "Scheduled jobs").

- Who: trials that end within the next 48 hours, for people with no paid Plus. Turning `all` or `trialEnding` off in settings skips the push. In quiet hours the run skips the person without claiming, so a later run sends it.
- Once: `entitlements/{uid}.trial.reminderFor` holds the end date already reminded. A trial extended later (for example the stamp week) has a new end date and is reminded again.
- The text names no date or price. Those come from the store and are shown on the trial-end screen; the push route is `/trial-end`.
- The reminder is claimed before sending, so a failed send is not retried. Fine for a reminder.

## Trial-end screen

`/trial-end` in the app says what changes on Free: each account limit the person is over (upcoming trips, Ask drafts) and the Plus-only features, with "Nothing you made is deleted". It offers Plus (to the plans screen) or going back to Free.

- Before the end it opens from the reminder push and from Manage subscription while on the trial.
- After the end, `GET /v1/me/entitlements` carries `trialEndedAt` while the person has had no Plus since. Home opens the screen once per trial end; `voyagami.trialEndSeen` on the phone holds the one already shown.

Not done: the "your week with Plus" numbers from the board (time saved by best order and the like are not counted anywhere yet) and the win-back offer.
