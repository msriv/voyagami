# Data model

Firestore at launch, in the `voyagami-dev` project during the D phases. A later move to Cloud SQL and PowerSync is planned (P3), so every shape below maps cleanly to a table. This page is the contract for the Go repository layer (VOY-96) and the security rules and indexes (VOY-97). Sources: the Data Map, Tech Stack, Locale Spec and Plans Spec boards (see [BOARD_INDEX](../design/BOARD_INDEX.md)). If this page and a spec board disagree, the board wins until this page is updated.

## Contents

- [Conventions](#conventions)
- [Value types](#value-types)
- [Collection map](#collection-map)
- [Roles and access](#roles-and-access)
- [Collections](#collections)
- [Indexes](#indexes)
- [Offline sync](#offline-sync)
- [Moving to Cloud SQL](#moving-to-cloud-sql)
- [Decisions to confirm](#decisions-to-confirm)

## Conventions

- **Trip membership drives all access.** Everything a trip owns lives under `trips/{tripId}/…` and carries `tripId`. Access is decided from the member document at `trips/{tripId}/members/{uid}`, never from a field on the trip.
- **Two writers.** Content that must work offline and merge freely (stops, notes, comments, votes, tasks, expenses, journal) is written by the app straight to Firestore, within the rules. Anything that is gated by a plan limit, needs one consistent answer, or touches permissions or money settlement is written only by the Go API (`server` in the access tables). Rules deny client writes to server-owned collections and fields. **Today the rules deny all direct client access** (VOY-97) and the API does every read and write; collections are opened to the app one at a time by the tickets that need them (D2 co-editing, D3 local-first sync), each with its own rule and tests. See [security.md](security.md). Limits are always checked on the server (CLAUDE.md), so every create that a limit can stop goes through the API.
- **IDs** are strings. The app makes the ID for content it creates (UUID v7), so a retried write cannot create a duplicate. The server makes IDs for server-owned documents. User IDs are our own stable account ID, not the phone number.
- **Every document** has `createdAt`, `updatedAt` (UTC instants, set by the server clock), `createdBy` and `updatedBy` (user IDs). They are left out of the tables below.
- **Instants** (booking times, `createdAt`) are UTC. **Calendar dates** the person thinks of as "21 Nov" are `YYYY-MM-DD` strings, and **local clock times** are `HH:mm` strings, each paired with an IANA time zone (`Asia/Ho_Chi_Minh`). Display follows the trip's time zone, then the viewer's formats.
- **Deleting** is a real delete except where noted (`deletedAt` tombstone) so that Restore in the activity feed works.
- **No arrays that grow without bound.** Small bounded lists (poll options, destinations, expense shares) are arrays; anything that can grow is a subcollection. Each such array becomes a child table later.
- **Nothing is hard-coded to a country.** No document stores a currency symbol, a date format, a unit label or a payment app name. Fields hold codes (ISO 3166-1 alpha-2 country, ISO 4217 currency, BCP 47 language, IANA zone) and the locale module (VOY-58) renders them.

## Value types

**Money** is the only way an amount is stored. Never a float.

```
Money { amountMinor: integer, currency: string }   // ISO 4217. 1000 with "VND" is 1000 dong; 1000 with "USD" is 10 dollars
```

Decimals come from ISO data (JPY and VND have 0, USD has 2, KWD has 3). Negative amounts are allowed only where a table says so.

**Rate** is a decimal string of how many settlement-currency units one original unit buys, for example `"0.003451"`. It is a string so no float touches it, and it is kept with its date and source:

```
Rate { value: string, asOf: string /* YYYY-MM-DD */, source: string }
```

**PlaceRef** points at a place without copying it:

```
PlaceRef = { kind: "catalog", placeId: string }
         | { kind: "custom", name: string, lat: number, lng: number, address?: string, category?: string }
```

A custom place is a pin the person dropped. A catalog place is a document in `places`.

**Provenance** records where a piece of places data came from, per field, so licences are honoured: `{ source, licence, sourceId, retrievedAt }`.

## Collection map

```
users/{uid}
  devices/{deviceId}
  stamps/{stampId}
phoneIndex/{phoneHash}
sessions/{sessionId}
entitlements/{uid}
invites/{inviteId}
places/{placeId}
cityLoads/{cityId}
noStories/{cityId}
posts/{postId}
postReports/{postId_uid}
blocks/{byUid_uid}
trips/{tripId}
  members/{uid}
  days/{date}
  stops/{stopId}
  saved/{savedId}
  bookings/{bookingId}
  files/{fileId}
  polls/{pollId}
    votes/{uid}
  tasks/{taskId}
  activity/{activityId}
  comments/{commentId}
  meetPoints/{meetPointId}
  presence/{uid}
  expenses/{expenseId}
  settlements/{settlementId}
  journal/{entryId}
  media/{mediaId}
  passes/{passId}
  activity/{activityId}
```

Nesting is one level under `trips` (plus `votes` under a poll), which keeps rules short and each listener narrow, and keeps every table a flat `trip_id` child later.

## Roles and access

Roles are `owner`, `editor`, `viewer`, stored on the member document.

| Capability                                                                                                     | Owner  | Editor | Viewer |
| -------------------------------------------------------------------------------------------------------------- | :----: | :----: | :----: |
| Read everything in the trip (except other people's private journal entries and anything marked "server" below) |  yes   |  yes   |  yes   |
| Vote, comment, react, tick their own tasks, write their own journal, share their own location                  |  yes   |  yes   |  yes   |
| Edit plan, places, bookings, polls, tasks, expenses, meet points                                               |  yes   |  yes   |   no   |
| Change roles, remove people, create or revoke invites                                                          |  yes   |   no   |   no   |
| Close a poll, mark a settlement paid                                                                           | server | server | server |
| Delete the trip, change settlement currency                                                                    |  yes   |   no   |   no   |

A person removed from a trip loses access at once. Their queued offline writes are rejected on the next sync and undone on their phone, with a note saying why. Members can always leave a trip themselves. Joining a trip is always free (CLAUDE.md), so the join step never checks a plan.

Access to a trip's data checks that `trips/{tripId}/members/{uid}` exists and has `status == "active"`. Rules must never trust `memberUids` on the trip document, which only exists to list "my trips".

## Collections

Each section lists the path, fields, who can write, and what is worth knowing. "Offline" is covered in the [Offline sync](#offline-sync) table.

### `users/{uid}`

The person. Read and written by that person only (plus the server). Other people see the small copy held in each `members` document, never this one.

| Field                 | Type                                             | Notes                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `displayName`         | string                                           | Name the person chose. The app asks for it after sign-in when it is empty, and the person may put that off. A sign-in that brings a name (Google, once built) should set it here when it creates the account.                                    |
| `photoUrl`            | string?                                          |                                                                                                                                                                                                                                                  |
| `homeRegion`          | string                                           | ISO 3166-1 alpha-2, for example `IN`. Set at onboarding and editable. Moving changes display only, never past trips. Saved with `PATCH /v1/me` (`homeRegion`, `homeCurrency`, `units`, `regionSource`); `GET /v1/me` returns them.               |
| `homeCity`            | `{ name, placeRef? }?`                           | For weekend escapes and pre-filled searches.                                                                                                                                                                                                     |
| `homeCurrency`        | string                                           | ISO 4217. Set at onboarding and editable.                                                                                                                                                                                                        |
| `units`               | `{ distance, temperature, clock, firstWeekday }` | `distance` `km` or `mi`; `temperature` `c` or `f`; `clock` `12h` or `24h`; `firstWeekday` 0 to 6. Set at onboarding and editable.                                                                                                                |
| `language`            | string                                           | BCP 47. Drives translated copy.                                                                                                                                                                                                                  |
| `formatLocale`        | string                                           | BCP 47 locale for number and date formats (`en-IN`, `de-DE`). Defaults to the device's.                                                                                                                                                          |
| `regionSource`        | `"device"` / `"confirmed"`                       | How `homeRegion` was set. Device guesses are a hint until confirmed.                                                                                                                                                                             |
| `passportCountry`     | string?                                          | ISO 3166-1 alpha-2. Optional. Drives entry-rule to-dos.                                                                                                                                                                                          |
| `travelStyle`         | `{ interests: string[], pace, spend }`           | Chips from onboarding. `interests`: mountains, beaches, foodTrails, roadTrips, cultureHistory, nightlife, wildlife, slowCafes (max 8, unique). `pace`: slow, balanced, packed. `spend`: shoestring, comfort, splurge. Saved with `PATCH /v1/me`. |
| `paymentHandles`      | `{ type, value }[]`                              | Settle-up handles (`upi`, `venmo`, `paypal`, `wise`, `bank`). Copied to each `members` document by the API.                                                                                                                                      |
| `notifications`       | map of booleans                                  | Push preferences per kind.                                                                                                                                                                                                                       |
| `onboardedAt`         | instant?                                         |                                                                                                                                                                                                                                                  |
| `deletionRequestedAt` | instant?                                         | Set by the API. Deletion needs signal.                                                                                                                                                                                                           |

The phone number is not stored in Firestore. It lives only with the sign-in provider (see [Decisions to confirm](#decisions-to-confirm)). `homeRegion`, `homeCurrency` and `units` are the user-held half of the four locale sources; the trip holds settlement currency and time zone, the destination holds local currency and language, and the app store holds prices.

The first five stamps (VOY-202) are `firstStamps/{kind}` holding `{ earnedAt }`, with kind one of `createTrip`, `inviteCrew`, `addPlaces`, `logExpense`, `writeJournal`. The server creates one the first time the event happens (create a trip, create an invite, add the third place, add an expense, save a journal entry), so awarding twice changes nothing. `progress/places` holds `{ count }` for the third-place stamp; deleting a place does not lower it. `GET /v1/me/stamps` always returns all five in this order with `earned` and `earnedAt`. These are separate from the destination stamps below. Earning the fifth stamp (VOY-222) gives an extra week of Plus, once per account: a running trial is extended by 7 days, an ended or missing trial becomes 7 days from now, and a paid subscriber gets nothing. `entitlements/{uid}.rewards.stampWeekGrantedAt` records it, so a repeat changes nothing. VOY-203 is the Home stamp board screen.

Subcollections: `devices/{deviceId}` holds `{ platform, pushToken, lastSeenAt }`, owner-only. `stamps/{stampId}` holds `{ tripId, destinationCode, kind, earnedAt }`, written by the server when a trip ends.

### `phoneIndex/{phoneHash}` and `sessions/{sessionId}`

Server-only, written by phone sign-in (VOY-105). No client can read or write them.

`phoneIndex/{phoneHash}` is `{ uid }`. The ID is a keyed HMAC-SHA256 of the E.164 number, so the number itself is never stored and the hash cannot be reversed by trying every number without the server secret. It exists so a returning person finds their account.

`sessions/{sessionId}` is `{ userId, refreshHash, expiresAt, revokedAt? }`, one per signed-in device. `refreshHash` is the SHA-256 of the refresh secret; the secret is never stored. A refresh token is `{sessionId}.{secret}`. Each refresh swaps the hash. Presenting a token whose hash is no longer current revokes the session. Sessions last 60 days from the last refresh.

### `entitlements/{uid}`

Server-owned. The person can read their own. Never trust this document for enforcement in the app; the API asks the entitlements service (VOY-51) on every limited action.

| Field            | Type                                                 | Notes                                                    |
| ---------------- | ---------------------------------------------------- | -------------------------------------------------------- |
| `plus`           | `{ active, productId, store, expiresAt, willRenew }` | Mirrors RevenueCat (D4). In dev everything is unlimited. |
| `trial`          | `{ startedAt, endsAt }?`                             | The 7-day trial.                                         |
| `usage`          | `{ periodStart, askDrafts }`                         | Monthly counters (Ask drafts). Reset by the server.      |
| `limitOverrides` | map?                                                 | Support and dev overrides. Absent means plan defaults.   |

Billing (VOY-189): `POST /v1/billing/revenuecat` applies RevenueCat events. `plus` also holds `billingIssue`; `billing.lastEventAt` is the newest event applied, and older events change nothing. `billingEvents/{eventId}` records each event so a replay is skipped. A subscription whose `expiresAt` has passed does not count, even if the expiry event never arrived. A cancellation keeps Plus until `expiresAt`; a refund ends it at once. A paid renewal after a trial clears the trial.

`tripPasses/{transactionId}` is `{ tripId, purchasedBy, productId, purchasedAt, refundedAt? }`, written by the webhook. A trip has a pass while one of its passes has no `refundedAt`. A pass works until two days after the trip's last day (`Dates.End`, UTC); a trip with no end date keeps it. A pass covers one trip, so overlapping trips never share one. A product is a Trip Pass when its ID contains `trip_pass` (shortcut until the store products exist, VOY-190).

### `trips/{tripId}`

| Field                  | Type                                                                       | Notes                                                                                                                                                                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`                | string                                                                     |                                                                                                                                                                                                                                                                     |
| `ownerUid`             | string                                                                     | Mirrors the member with role `owner`.                                                                                                                                                                                                                               |
| `memberUids`           | string[]                                                                   | Server-kept mirror for "my trips". Not used for access.                                                                                                                                                                                                             |
| `destinations`         | `{ name, countryCode, placeRef?, timeZone, localCurrency?, lat?, lng? }[]` | Bounded (say 10). Local currency and language come from the destination, not the person.                                                                                                                                                                            |
| `destinationCountries` | string[]                                                                   | ISO alpha-2. Whether the trip is domestic or abroad is worked out per viewer from this and `homeRegion`; it is not stored.                                                                                                                                          |
| `dates`                | `{ start, end }` or `{ flexible: { days, month? }, planStart? }`           | Calendar dates. A flexible trip is saved as a draft. `planStart` is the first day the trip had when its stops got their days, so fixed dates later put the plan back on the same days. New dates move the stops in the same transaction (`model.TripDates.MoveTo`). |
| `timeZone`             | string                                                                     | IANA zone used to display the trip.                                                                                                                                                                                                                                 |
| `settlementCurrency`   | string                                                                     | ISO 4217. One per trip. Default is the organiser's `homeCurrency`; the owner can change it until the first expense, and then only with a server-run conversion.                                                                                                     |
| `budget`               | `{ scope: "perPerson" / "group", amount: Money }?`                         | Optional. Without it the screen shows spend only.                                                                                                                                                                                                                   |
| `status`               | `"draft"` / `"planned"` / `"active"` / `"past"`                            | `past` trips are the ones unlimited on the free plan.                                                                                                                                                                                                               |
| `plan`                 | `{ unlocked, source: "plus" / "pass" / null, byUid?, until? }`             | **Server.** Whole-trip features unlock for everyone if any member has Plus or the trip has an active pass. The app only reflects this.                                                                                                                              |
| `usage`                | `{ bestOrderRuns, forwardedBookings, files, photos }`                      | **Server.** Counters kept in the same transaction as the create that they count.                                                                                                                                                                                    |
| `endedAt`              | instant?                                                                   | Set by the server when the trip ends. Triggers stamps.                                                                                                                                                                                                              |

API (VOY-153): `budget` can be set at create and changed by the owner through `/v1/trips`. `GET /v1/trips/{id}/budget` sums the trip's expenses in the settlement currency, by category, against the budget (per-person budgets times active members). A budget in another currency gives spend only. Per-category targets are not stored yet.

Write: owner edits `title`, `dates`, `destinations`, `budget`; editors edit `title`, `dates`, `destinations`; `plan`, `usage`, `memberUids`, `ownerUid`, `settlementCurrency` (after the first expense), `status` transitions and `endedAt` are **server**. Creating a trip goes through the API because the upcoming-trips limit applies.

### `trips/{tripId}/members/{uid}`

| Field            | Type                                | Notes                                                                                                                                           |
| ---------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `uid`            | string                              | Same as the document ID.                                                                                                                        |
| `role`           | `"owner"` / `"editor"` / `"viewer"` |                                                                                                                                                 |
| `status`         | `"active"` / `"left"` / `"removed"` | Kept after leaving so old expenses still show a name.                                                                                           |
| `displayName`    | string                              | Snapshot copy, so crew never read another person's `users` document. Changing the name in the profile updates it on the trips the person is on. |
| `photoUrl`       | string?                             |                                                                                                                                                 |
| `paymentHandles` | `{ type, value }[]`                 | Snapshot so settle-up can open a payment app both people use.                                                                                   |
| `joinedAt`       | instant                             |                                                                                                                                                 |
| `invitedVia`     | `{ inviteId }?`                     |                                                                                                                                                 |

Write: **server only** (join, role change, removal, leave). Read: any active member.

### `invites/{inviteId}`

Server-owned. `inviteId` is a hash of the secret in the link, so the link can be looked up without a query and the secret is never stored. Read and written by the API only. Only the owner creates, lists or revokes invites. A link expires after 7 days unless the owner picks another time. Joining counts one use in a transaction and is always free. Someone already on the trip who opens the link gets the trip back and no use is counted. A missing, revoked, expired or used-up link looks the same to the caller (404).

| Field       | Type                    | Notes          |
| ----------- | ----------------------- | -------------- |
| `tripId`    | string                  |                |
| `role`      | `"editor"` / `"viewer"` | Never `owner`. |
| `createdBy` | string                  |                |
| `expiresAt` | instant                 |                |
| `maxUses`   | integer?                |                |
| `useCount`  | integer                 |                |
| `revokedAt` | instant?                |                |

### `places/{placeId}`

The shared catalogue (Hanoi and seven other places in Vietnam, until P1; the list is `services/api/internal/cities`). Read by any signed-in user. Written only by the places import (VOY-43, see [places-import.md](places-import.md)).

| Field                                     | Type                                                       | Notes                                                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                    | `{ [lang]: string }`                                       | Names by BCP 47 language.                                                                                                                                             |
| `location`                                | `{ lat, lng }`                                             |                                                                                                                                                                       |
| `address`                                 | map?                                                       |                                                                                                                                                                       |
| `categories`                              | string[]                                                   | Open taxonomy IDs from the source.                                                                                                                                    |
| `group`                                   | string                                                     | One of our six: `see`, `eat`, `stay`, `do`, `shop`, `nightlife`. "Top 5 per category" works on this.                                                                  |
| `geohash`                                 | string                                                     | 9-character geohash of `location`, written by the pipeline. The nearby query reads prefix ranges of it.                                                               |
| `rating`, `reviews`, `priceLevel`, `tags` | number, integer, integer, string[]                         | Optional ranking inputs (rating 0 to 5, price 1 to 4, interest tags such as `food`).                                                                                  |
| `countryCode`                             | string                                                     |                                                                                                                                                                       |
| `openingHours`                            | `{ day, open, close }[]`?                                  | `day` is `mon` to `sun`, times are 24-hour `HH:MM` in the place's `timeZone`; `close` before `open` runs past midnight.                                               |
| `timeZone`                                | string                                                     |                                                                                                                                                                       |
| `photos`                                  | `{ url, attribution, source, licence }[]`                  | Attribution is shown wherever the photo is.                                                                                                                           |
| `articles`                                | integer?                                                   | How many Wikipedias write about it. Stands in for fame.                                                                                                               |
| `story`                                   | `{ hook, text, unusual, source, url, licence, revision }`? | A short true story from one Wikipedia article, `unusual` 1 to 5. Show `source` and link `url` wherever it is shown. See [places-import.md](places-import.md#stories). |
| `provenance`                              | `{ [field]: Provenance }`                                  | Source and licence for **every** field above (Foursquare Open Source Places, OSM, Wikidata).                                                                          |
| `googlePlaceId`                           | string?                                                    | The only Google data kept. Details are fetched live for display and are not stored past the allowed cache window.                                                     |
| `wikidataId`, `osmId`                     | string?                                                    | For joining sources.                                                                                                                                                  |

Read API (VOY-180): `GET /v1/places/nearby?lat&lng&radiusMeters&group&limit&cursor&lang` returns catalogue places nearest first (default 2 km, at most 20 km; 20 per page, at most 50). `GET /v1/places/{placeId}` returns one place with `photos` (each with attribution, source and licence) and `sources` (the provenance per field). The nearby query covers the circle with up to nine geohash cells, keeps places inside it and pages by `(distance, id)`; the group is filtered after the read, so no composite index is needed. Any signed-in person can read. Names come back in `lang` when we have it, then English, then any.

The import also writes `cityId` (which city's run wrote it) and `nameTokens` (the starts of every word of every name, without accents, for search).

### `destinations/{cityId}`

The photo that stands for a city on Explore: `{ name, countryCode, photo }`, with `photo` shaped as in `places`. Written by the places import. `GET /v1/destinations` lists them.

Photos are resized copies in the media bucket, 960 px wide under `place-photos/` and 330 px under `place-photos-small/`. How the app asks for them is in [photos.md](photos.md). `GET /v1/photos/{name}` serves them without a token, because they are openly licensed; no other object in the bucket can be read that way.

### `cityLoads/{cityId}`

Which cities were loaded because a trip went there: `{ name, countryCode, lat, lng, timeZone, radius, status, startedAt, endedAt?, refreshAt? }`, with `status` one of `loading`, `ready` and `failed`. `refreshAt` is when the places are next imported; our own cities have a document with only that. The document `today` holds the day's counts for the caps: `{ day, total, people }`, where `people` is keyed by a hash of the day and the user ID, and is overwritten the next day. Server only. See `docs/places-import.md`.

### `noStories/{cityId}`

`{ revisions }`: the Wikipedia articles, by Wikidata item, that the places import read and turned down, each with the revision it read, so they are not paid for again until they change. Server only.

### `posts/{postId}`, `postReports/{postId}_{uid}` and `blocks/{byUid}_{uid}`

Travel logs shared with everyone. **Server** only. Behaviour is in [feed.md](feed.md).

| Field                      | Type                              | Notes                                                                                                |
| -------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `authorUid`                | string                            | Never returned by the feed.                                                                          |
| `authorName`               | string                            | Copy from when it was shared, because it was checked with the post.                                  |
| `text`, `place`            | string                            | Up to 2,000 and 80 characters.                                                                       |
| `photoIds`                 | string[]                          | Up to 4. Bytes at `posts/{postId}/{photoId}.jpg` in the media bucket.                                |
| `status`                   | `"draft"` / `"live"` / `"hidden"` |                                                                                                      |
| `rulesVersion`             | integer                           | The posting rules the author accepted.                                                               |
| `reports`                  | integer                           | Different people who reported it.                                                                    |
| `createdAt`, `publishedAt` | instant                           |                                                                                                      |
| `feedAt`                   | instant?                          | Equals `publishedAt` while live, absent otherwise. The feed sorts on it, so it needs no extra index. |

`postReports` is `{ postId, uid, reason, createdAt }`. `blocks` is `{ byUid, uid, name, createdAt }`, where `name` is what the person was called when they were blocked.

### `trips/{tripId}/days/{date}`

One per calendar date of the trip. Holds what is worked out per day, so the app can show it offline. Document ID is the date, `YYYY-MM-DD`.

| Field             | Type                                                                            | Notes                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`           | string?                                                                         | "Old Quarter day".                                                                                                                                                |
| `travel`          | `{ legs: { fromStopId, toStopId, minutes, approx }[], computedAt, inputHash }?` | Travel times from the directions service. `approx` marks a straight-line estimate. Recomputed (by the server) when `inputHash` no longer matches the day's stops. |
| `lastOptimisedAt` | instant?                                                                        | When "Best order" last ran.                                                                                                                                       |

Write: `title` by editors; `travel` and `lastOptimisedAt` **server**. "Best order" is a limit (once per trip on free), so it runs through the API.

### `trips/{tripId}/stops/{stopId}`

| Field         | Type     | Notes                                                                                     |
| ------------- | -------- | ----------------------------------------------------------------------------------------- |
| `date`        | string   | Calendar date of the day it sits on.                                                      |
| `order`       | string   | Fractional index. Two people inserting at once never clash. Sort by `(date, order)`.      |
| `place`       | PlaceRef |                                                                                           |
| `startLocal`  | string?  | `HH:mm`, local to `timeZone`.                                                             |
| `durationMin` | integer? |                                                                                           |
| `timeZone`    | string   | Defaults to the trip's.                                                                   |
| `note`        | string?  | Plain-text mirror of the collaborative note (Yjs, decided in D3, see [sync.md](sync.md)). |
| `bookingId`   | string?  | When the stop is a booking.                                                               |
| `deletedAt`   | instant? | Tombstone for Restore.                                                                    |

Write: editors and owners. Concurrent edits to different fields both survive.

The API (`/v1/trips/{tripId}/stops`) assigns `order` with `internal/fracindex`: a stop goes to the end of its day, or just before another stop, and moving a stop between days or within a day writes only that one document. "Best order" (`POST /v1/trips/{tripId}/days/{date}/best-order`) only suggests: it never writes. Stops with a start time, and stops with no map position, keep their place. Travel times are straight-line estimates at a fixed city speed (`approx`) until the directions service exists. Accepting a suggestion, and undoing it, both go through `PUT /v1/trips/{tripId}/days/{date}/order`, which gives the day fresh `order` keys in one transaction. A deleted stop gets `deletedAt` and is hidden from the list, not erased. A `place` is stored as `{kind: "catalog", placeId}` plus the server's own copy of the place's name, pin, address and category, or `{kind: "custom", name, lat, lng, address?, category?}`. A dropped pin can carry an address (up to 300 characters) and a category: food, sights, activity, shopping, stay, transport or other. The country of a place is not stored: the API works out `countryCode` from the pin each time it answers (`internal/countries`, Natural Earth borders in the binary). A trip has no main country; the app names the ones its destinations and stops are in.

### `trips/{tripId}/saved/{savedId}`

A place kept on the trip before it has a day (VOY-266). These will feed crew-ranked recommendations.

| Field     | Type     | Notes                                                                |
| --------- | -------- | -------------------------------------------------------------------- |
| `place`   | PlaceRef | A catalogue place keeps our copy of its name and position, as a stop |
| `note`    | string?  |                                                                      |
| `savedBy` | string   | Whoever saved it first.                                              |

The ID is made from the place, so a trip keeps a place once. `GET /v1/trips/{id}/saved` lists them newest first, `POST` saves one (up to 200 a trip) and `DELETE .../saved/{savedId}` takes one off. Putting one on a day is a new stop, after which the app deletes the saved copy.

Write: **server**, for any member. Owners and editors can take off any place, viewers only their own.

### `trips/{tripId}/bookings/{bookingId}`

| Field                          | Type                                                                   | Notes                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `kind`                         | `"flight"` / `"stay"` / `"train"` / `"bus"` / `"activity"` / `"other"` |                                                                                                       |
| `title`                        | string                                                                 |                                                                                                       |
| `provider`                     | string?                                                                | Airline, hotel, operator.                                                                             |
| `startsAt`, `endsAt`           | instant?                                                               | UTC.                                                                                                  |
| `startTimeZone`, `endTimeZone` | string?                                                                | IANA, so a flight shows local times at both ends.                                                     |
| `from`, `to`                   | `{ code?, name }?`                                                     | Airport, station or address labels. Home airport comes from the booking itself.                       |
| `reference`                    | `{ cipher: bytes, keyVersion }?`                                       | Booking reference encrypted with Cloud KMS. **Server** writes and decrypts. Never logged.             |
| `price`                        | Money?                                                                 |                                                                                                       |
| `source`                       | `"manual"` / `"forward"` / `"upload"` / `"gmail"`                      |                                                                                                       |
| `dedupeHash`                   | string?                                                                | Hash of (provider, booking reference, tripId). Two people forwarding the same email give one booking. |
| `fileIds`                      | string[]                                                               | Tickets and confirmations in `files`.                                                                 |
| `extraction`                   | `{ confidence: { [field]: number }, needsReview: boolean }?`           | From the import pipeline; low-confidence fields are flagged for the review screen.                    |

API (VOY-131, first part): `GET/POST /v1/trips/{id}/bookings`, `PATCH/DELETE .../{bookingId}` for hand-typed bookings (`source: "manual"`). Owners and editors write; every member reads. The encrypted `reference` is not built yet: it needs Cloud KMS. Times cannot be cleared by an update yet.

Bookings added from a forwarded email have `source: "forward"`. Every other booking is `"manual"` for now, the ones read from a PDF or pasted text too.

### `bookingMailAddresses/{name}` and `users/{uid}/bookingMail/{mailId}`

Forwarding confirmations by email ([booking-mail.md](booking-mail.md)). The first says whose address `name@domain` is (`uid`), and how many emails came to it (`day`, `count`). The second is an email that waits for its owner to check: `from` (what the email says, unproven), `receivedAt` and `found`, a list of `{ booking, confidence }`. The email itself is never stored. **Server** only.

### `trips/{tripId}/bookings/{bookingId}/files/{fileId}`

Tickets, vouchers and confirmations kept with a booking. The bytes are in the private media bucket at `trips/{tripId}/bookings/{bookingId}/files/{fileId}`; this document only says what they are. **Server** writes; nobody reads it directly.

| Field         | Type      | Notes                                                                                   |
| ------------- | --------- | --------------------------------------------------------------------------------------- |
| `name`        | string    | The file name the person picked, up to 200 characters, no slashes. Used when saving it. |
| `contentType` | string    | `application/pdf`, `image/jpeg`, `image/png`, `image/heic` or `image/webp`.             |
| `size`        | int       | Declared bytes, up to 20 MB. The upload may be smaller, never bigger.                   |
| `ready`       | bool      | True once the upload was checked. Only ready files are listed or downloadable.          |
| `createdBy`   | string    | uid.                                                                                    |
| `createdAt`   | timestamp | Server time.                                                                            |

API (VOY-131, second part): `POST .../bookings/{bookingId}/files` with `{name, contentType, size}` answers a signed PUT link that works for 15 minutes and the headers to send with it. The headers fix the content type and cap the size (`x-goog-content-length-range`), so the bucket refuses anything bigger. `POST .../files/{fileId}/done` checks the stored object's size and type and marks it ready; a mismatch removes it. `GET .../files` lists ready files to any member, `GET .../files/{fileId}/download` answers a 15-minute signed link that saves under the file's name, and `DELETE .../files/{fileId}` removes the bytes and the record. Deleting a booking removes its files. A booking holds up to 20 files, counting unfinished uploads. Owners and editors write; every member reads. The API signs links as its own service account through IAM (`api_sign_urls` in `infra/modules/app-stack`), and the routes are off until `MEDIA_BUCKET` is set. When an account purge deletes a whole trip, its files in the bucket go too. Free trips hold 3 files over all their bookings: `usage.files` goes up when an upload finishes and down when a finished file is deleted, and both starting and finishing an upload answer `limit_reached` over the limit. Not built yet: cleaning up uploads that were started and never finished.

Write: **server** for imported bookings and for any create past the free limit (5 forwarded bookings); editors may edit fields of an existing booking. Offline plan and tickets are never gated.

### `trips/{tripId}/files/{fileId}`

An attached document (ticket, confirmation).

| Field         | Type    | Notes                                                                  |
| ------------- | ------- | ---------------------------------------------------------------------- |
| `name`        | string  |                                                                        |
| `contentType` | string  |                                                                        |
| `sizeBytes`   | integer |                                                                        |
| `storagePath` | string  | Path in the private media bucket. Access is by short-lived signed URL. |
| `bookingId`   | string? |                                                                        |
| `uploadedBy`  | string  |                                                                        |

Write: **server** (it issues the upload URL, which is where the 3-file free limit is checked). Offline tickets are cached on the device.

### `trips/{tripId}/polls/{pollId}` and `votes/{uid}`

| Field      | Type                                                                          | Notes                                 |
| ---------- | ----------------------------------------------------------------------------- | ------------------------------------- |
| `question` | string                                                                        |                                       |
| `options`  | `{ id, label, place?: PlaceRef }[]`                                           | Bounded (say 10).                     |
| `status`   | `"open"` / `"closed"`                                                         |                                       |
| `closesAt` | instant?                                                                      |                                       |
| `closedAt` | instant?                                                                      |                                       |
| `result`   | `{ optionId, counts: { [optionId]: integer }, decidedBy: "vote" / "owner" }?` | **Server.** Set when the poll closes. |

Vote document (`votes/{uid}`, ID is the voter, so voting twice updates): `{ optionIds: string[], votedAt }`. Members write only their own vote while the poll is open.

API (VOY-142): `GET/POST /v1/trips/{id}/polls`, `POST .../polls/{pollId}/vote` and `.../close`. Any active member can vote (viewers too); owners and editors create and close. A vote after the poll is closed (by hand, or past `closesAt`) is refused with 409 rather than stored. Counts are live, and each option carries `voterUids` so the crew sees who picked it, as on the Poll board. The server alone closes a poll, counting the votes in one transaction: the most votes wins, and with no votes or a tie the closer must pick an option (recorded as `decidedBy: owner`). A poll past `closesAt` reads as closed with no stored result until someone closes it. `addToDate` on close puts a winning place on the itinerary as a stop, once.

Write poll: editors and owners. Close and `result`: **server**.

### `trips/{tripId}/tasks/{taskId}`

| Field              | Type                                                      | Notes                                                                                                                                  |
| ------------------ | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `title`            | string                                                    |                                                                                                                                        |
| `kind`             | `"custom"` / `"visa"` / `"forex"` / `"sim"` / `"adapter"` | Worked-out to-dos for international trips come from passport country, destination and home plug type. They are not stored on the user. |
| `assigneeUid`      | string?                                                   | An active member. Absent when nobody has it yet.                                                                                       |
| `dueOn`            | string?                                                   | The day to have it done by, `YYYY-MM-DD`.                                                                                              |
| `done`             | boolean                                                   | Last writer wins.                                                                                                                      |
| `doneBy`, `doneAt` | string?, instant?                                         |                                                                                                                                        |

Write: editors; any member may tick a task assigned to them. Until the rules open this collection to the app (D2), the API reads and writes tasks (`/v1/trips/{tripId}/tasks`): owners and editors add, tick, hand over and delete; a viewer ticks only their own; every member reads. The worked-out kinds come in D2.

### `trips/{tripId}/activity/{activityId}`

What the crew sees under "What changed": `{ kind, actorUid, subject?, targetId?, date?, at }`. The API writes one after a member joins, a stop is added or moved to another day, a comment, poll, expense, booking, meet point or to-do is added, and a to-do is ticked. `subject` is the thing's name as it was then. Nothing about a journal is ever written here. `GET /v1/trips/{tripId}/activity` gives any member the newest 50.

Write: **server**.

### `trips/{tripId}/comments/{commentId}`

| Field        | Type                | Notes                                                       |
| ------------ | ------------------- | ----------------------------------------------------------- |
| `targetType` | `"stop"` / `"trip"` | More kinds (booking, poll) when their screens need threads. |
| `targetId`   | string              | The stop's ID, or the trip's ID.                            |
| `authorUid`  | string              |                                                             |
| `body`       | string              | Free text, at most 2000 characters. Never logged.           |
| `mentions`   | string[]            | Active members the author tagged, at most 10.               |
| `createdAt`  | instant             |                                                             |
| `editedAt`   | instant?            | Set when the author edits.                                  |

API (VOY-138): `GET/POST /v1/trips/{id}/comments` (filter a thread with `targetType` and `targetId`), `PATCH/DELETE .../{commentId}`. Any member, viewers too, can comment; only the author edits; the author or the owner deletes. Edits happen in place because only the author ever writes a comment, so two people never conflict. Reactions and push for mentions come later (VOY-157).

### `trips/{tripId}/meetPoints/{meetPointId}`

Always free.

| Field   | Type     | Notes         |
| ------- | -------- | ------------- |
| `name`  | string   |               |
| `place` | PlaceRef |               |
| `at`    | instant? | When to meet. |

Write: editors and owners. Also `confirmedBy` (uid array): any member, for themselves only.

API (VOY-144): `GET/POST /v1/trips/{id}/meet-points`, `PATCH/DELETE .../{meetPointId}`, `PUT/DELETE .../{meetPointId}/confirmation` (say you are coming). A meet point is over 3 hours after its `at`, or 24 hours after it was made when it has no time; it stays in the list marked `ended`. `at` can be changed but not cleared yet.

### `trips/{tripId}/presence/{uid}`

Opt-in, timed, this trip only. Throwaway: stale is fine, wrong-but-old dots grey out.

| Field       | Type                      | Notes                                                                               |
| ----------- | ------------------------- | ----------------------------------------------------------------------------------- |
| `location`  | `{ lat, lng, accuracyM }` |                                                                                     |
| `updatedAt` | instant                   |                                                                                     |
| `endsAt`    | instant                   | Sharing ends automatically. A Firestore TTL policy deletes the document after this. |

Write: only that person, only while `endsAt` is in the future. Free plan limits sharing to one hour, so `endsAt` is set by the API when sharing starts; the Plus all-day cap is checked there too. Exact locations never go to logs or analytics.

API (VOY-144): `PUT /v1/trips/{id}/locations/me` starts or moves the caller's dot, `DELETE` stops it, `GET /v1/trips/{id}/locations` lists who is sharing. Any active member can share, viewers too. Updates keep the end time; only a new `durationMinutes` changes it, and more than 60 needs the live crew map (Plus or a Trip Pass). With `meetPointId` the share also ends when that meet ends. Ended entries are hidden at once and deleted the next time anyone lists, with the TTL policy as the backstop.

### `trips/{tripId}/expenses/{expenseId}`

The ID is a UUID made on the phone, so retries are safe. Balances are never stored; they are recomputed from the list.

| Field                 | Type                                                                                                                           | Notes                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`         | string                                                                                                                         | Free text. Never logged.                                                                                                                                                                  |
| `category`            | string?                                                                                                                        |                                                                                                                                                                                           |
| `paidByUid`           | string                                                                                                                         |                                                                                                                                                                                           |
| `date`                | string                                                                                                                         | Calendar date in the trip's zone.                                                                                                                                                         |
| `original`            | Money                                                                                                                          | What was paid, in the currency it was paid in.                                                                                                                                            |
| `rate`                | `{ numerator, denominator }`?                                                                                                  | Original to settlement currency. Absent when `original.currency` equals the settlement currency. Saved with the expense and not changed later by a rate refresh.                          |
| `settlement`          | Money                                                                                                                          | `original` converted at `rate`, always in the trip's `settlementCurrency`. This is what balances use.                                                                                     |
| `split`               | `{ method: "equal" / "custom" / "items", shares: { uid, amountMinor }[], items?: { label, amount: Money, uids: string[] }[] }` | Shares are in the settlement currency and sum **exactly** to `settlement.amountMinor`. Leftover minor units go to payers in a fixed, documented order (largest remainder, ties by `uid`). |
| `source`              | `"typed"` / `"receipt"` / `"booking"`                                                                                          |                                                                                                                                                                                           |
| `bookingId`, `fileId` | string?                                                                                                                        | Imported booking or receipt image.                                                                                                                                                        |
| `deletedAt`           | instant?                                                                                                                       | Tombstone. Deleted expenses leave balances at once.                                                                                                                                       |

API (VOY-147): `POST/GET /v1/trips/{id}/expenses`, `PATCH/DELETE .../{expenseId}`. A rate is a ratio of minor units, so `settlement = original x numerator / denominator`, rounded half away from zero; the server computes `settlement` and the shares (split logic, VOY-35) and stores `createdBy`. Everyone in an expense must be an active member. The owner can change any expense; an editor only ones they added or paid for; viewers read only. Deletes are tombstones.

Suggested rates (VOY-149): `GET /v1/rates?from=USD&to=VND` returns a rate already in minor units (it accounts for each currency's decimals, so USD to VND is 250/1: one cent is 250 dong), plus the day it is for (`asOf`) and when we read it (`fetchedAt`). The app shows it and lets the person change it; the rate saved on the expense is the one kept, so later changes never touch old expenses. Rates sit behind `rates.Provider` (VOY-242). The source is Frankfurter v2 (frankfurter.dev): mid-market rates blended from central banks, free, no key, commercial use and caching allowed. These are reference rates that change as each bank publishes, once or a few times a day, not second-by-second market prices. Each API instance reads one table for all currencies at most once an hour. If the source is down, the last table keeps being used and `fetchedAt` shows its age; with no table at all the route answers 503, never a made-up number. Unknown pairs answer 404 and the person types a rate.

Usual temperatures (VOY-270): `GET /v1/climate?lat=21&lng=105.9` returns the twelve monthly averages for the area, which the itinerary shows for the day's first stop with a pin. The source is NASA POWER (power.larc.nasa.gov): long-term averages, free, no key, CC BY 4.0, credited on the screen. It is not a forecast. Nothing is stored: each API instance reads a 0.5 degree cell once, and the phone keeps its own copy. The app sends a rounded point, never a stop's exact pin. If the source is down the line is left out.

CSV export (VOY-154): `GET /v1/trips/{id}/expenses/export` returns every live expense as CSV to any member, free on every plan. Amounts are decimals using the currency's own minor digits, the file starts with a byte order mark, and text that starts with `=`, `+`, `-` or `@` gets a leading quote so a spreadsheet cannot run it.

Receipts (VOY-278): `POST /v1/trips/{id}/expenses/receipt` reads one JPEG (up to 4 MB) with Gemini and answers the merchant, day, category, total and lines (`internal/receipt`). Nothing is saved, the photo included. The trip's local currencies go along as a hint, because many receipts print no currency. The model writes plain decimals and the server turns them into minor units, so dong never gains two zeros. Lines rarely add up to the total: tax, service, tips and discounts are not lines, and the app shares them out in proportion to what each person had. The saved expense is an ordinary `exact` split. A Plus feature (`receiptScans`), checked on the server.

Write: editors and owners create and edit. A second currency on a trip is a Plus feature (whole-trip), so an expense whose `original.currency` differs from the settlement currency is created through the API, which checks the entitlements service. Rates come from the rate feed through the API; the app never invents one. Free-plan trips use one currency, so those expenses can be written directly. Editing a settled period is blocked while a `paid` settlement exists for it.

### `trips/{tripId}/settlements/{settlementId}`

Server-owned (consistency over availability). The ID is the idempotency key, so "marked as paid" cannot be applied twice.

| Field              | Type                   | Notes                                                            |
| ------------------ | ---------------------- | ---------------------------------------------------------------- |
| `fromUid`, `toUid` | string                 |                                                                  |
| `amount`           | Money                  | Always in the settlement currency.                               |
| `status`           | `"pending"` / `"paid"` |                                                                  |
| `method`           | string?                | The payment app used, or `"manual"`. Voyagami never moves money. |
| `markedBy`         | string                 |                                                                  |
| `paidAt`           | instant?               |                                                                  |

API (VOY-151): `GET /v1/trips/{id}/balances` works out each member's net balance from the expenses and these payments, and suggests payments that clear everyone (at most one fewer than the number of people; greedy, largest debt to largest credit, ties by `uid`). `POST/GET /v1/trips/{id}/settlements` records and lists payments, already `paid`. The payer, the person paid or the owner can record one. Sending the same `id` again returns the stored payment.

Settle-up is always free and works from any plan.

### `trips/{tripId}/journal/{entryId}`

One entry per person per day. The ID is `{date}_{uid}`.

| Field        | Type                       | Notes                                                                                                         |
| ------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `date`       | string                     |                                                                                                               |
| `authorUid`  | string                     |                                                                                                               |
| `visibility` | `"crew"` / `"private"`     | Private entries are readable by the author only. Not even owners.                                             |
| `text`       | string                     | Plain-text mirror for search and export. The collaborative form (Yjs) is added in D3, see [sync.md](sync.md). |
| `mood`       | string?                    | One-tap enum from the journal screen.                                                                         |
| `title`      | string?                    | A name for the day, up to 80 characters.                                                                      |
| `photoIds`   | string[]                   | Up to 6. Bytes at `trips/{tripId}/journal/{uid}/{date}/{photoId}.jpg` in the media bucket.                    |
| `voice`      | `{ mediaId, transcript }?` | Voice notes are Plus.                                                                                         |

API (VOY-159): `GET /v1/trips/{id}/journal` lists crew entries plus the caller's own private ones (never anyone else's private entry, owner included). `PUT /v1/trips/{id}/journal/{date}` creates or replaces the caller's entry for the day, so saving a draft twice is safe; `DELETE` removes it. Owners and editors write; viewers read. Extra fields: `stopIds` (up to 20 stops the note is about). `mood` is one of `happy`, `excited`, `calm`, `grateful`, `tired`, `meh` until the journal screen settles the list. Voice notes are not built yet.

Photos (VOY-264): `POST /v1/trips/{id}/journal/{date}/photos` answers a signed upload link per photo. The phone uploads a shrunk JPEG and puts its ID in `photoIds` when it saves the entry; saving copies the photo without its camera data (where and when it was taken) and only that copy is ever shown, by a signed link that lasts two hours. Leaving an ID out deletes the photo. `usage.photos` on the trip counts them for the 30-photo limit of free trips, and goes down again when photos go. Photos are deleted with the entry, with the trip, and when the person deletes their account. They are not checked like feed photos, because only the crew sees them. The data export lists photo IDs, not the pictures.

Write: the author only.

### `trips/{tripId}/media/{mediaId}`

| Field             | Type                                | Notes                                                                                                          |
| ----------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `kind`            | `"photo"` / `"voice"` / `"receipt"` |                                                                                                                |
| `uploaderUid`     | string                              |                                                                                                                |
| `storagePath`     | string                              | Private bucket; short-lived signed URLs.                                                                       |
| `contentType`     | string                              |                                                                                                                |
| `sizeBytes`       | integer                             |                                                                                                                |
| `width`, `height` | integer?                            |                                                                                                                |
| `takenAt`         | instant?                            |                                                                                                                |
| `location`        | `{ lat, lng }?`                     | **Present only if the person chose to keep EXIF location.** Otherwise the file is stripped and this is absent. |
| `exifStripped`    | boolean                             |                                                                                                                |
| `thumbnail`       | `{ storagePath, status }`           | Made by a worker.                                                                                              |

Write: **server** creates it when it issues the upload URL (the 30-photo free limit is checked there). The uploader can delete their own.

### `trips/{tripId}/passes/{passId}`

A Trip Pass bought for this trip. **Server** only, from the RevenueCat webhook (D4).

| Field               | Type                              | Notes                                                |
| ------------------- | --------------------------------- | ---------------------------------------------------- |
| `buyerUid`          | string                            | One person can buy for the crew.                     |
| `tier`              | `"weekend"` / `"week"` / `"long"` |                                                      |
| `productId`         | string                            | Price and currency come from the store, not from us. |
| `startsAt`, `until` | instant                           | `until` is 30 days after the trip ends.              |

### `trips/{tripId}/activity/{activityId}`

Append-only feed. It records overwritten values so Restore is one tap.

| Field      | Type           | Notes                                                                         |
| ---------- | -------------- | ----------------------------------------------------------------------------- |
| `actorUid` | string         |                                                                               |
| `kind`     | string         | For example `stop.moved`, `expense.deleted`.                                  |
| `target`   | `{ type, id }` |                                                                               |
| `before`   | map?           | Previous values of the changed fields. Avoid free text where a label will do. |

Write: members append rows where `actorUid` is their own ID; nothing is updated or deleted by clients. Old rows may be pruned by the server.

## Indexes

Defined in code in `firestore.indexes.json` (VOY-97). Firestore builds single-field indexes by itself, so only queries that combine fields need an entry here.

| Collection                | Fields                                                 | Used for                                                                                                                             |
| ------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `trips`                   | `memberUids` (array-contains), `status`, `dates.start` | Trips list split into upcoming and past. Trips with flexible dates have no `dates.start` and do not appear in a query ordered by it. |
| `trips/{tripId}/stops`    | `date`, `order`                                        | Day view in order                                                                                                                    |
| `trips/{tripId}/expenses` | `date` (desc), `createdAt` (desc)                      | Expense list, newest first                                                                                                           |
| `trips/{tripId}/comments` | `target.id`, `createdAt`                               | Comments on one place                                                                                                                |
| `trips/{tripId}/journal`  | `date`, `authorUid`                                    | A day's entries                                                                                                                      |

Also in the file: collection-group indexes on `members.uid` and `members.status` (admin and deletion jobs look people up across trips), and a TTL policy on `trips/{tripId}/presence` field `endsAt`. Bookings (`startsAt`), media (`takenAt`) and the activity feed (`createdAt`) are ordered by one field, so they need nothing extra.

## Offline sync

Local-first: the phone's copy is read first and writes land on the phone first. Detail lives in [sync.md](sync.md) (VOY-62 to VOY-64). The table says only what is cached and what a write needs.

| Collection                                    | On the phone                                                   | Offline write                       | Conflict rule                                                                        |
| --------------------------------------------- | -------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------ |
| `users/{uid}`                                 | Yes                                                            | Yes                                 | Last writer wins per field                                                           |
| `entitlements/{uid}`                          | Read cache                                                     | No                                  | Server                                                                               |
| `trips`, `days`                               | Yes                                                            | Edit (`title`, dates, etc.)         | Last writer wins per field                                                           |
| `members`, `invites`, `passes`, `settlements` | `members`, `passes`, `settlements` read cache; never `invites` | No ("needs signal")                 | Server                                                                               |
| `stops`, `saved`                              | Yes                                                            | Yes                                 | Last writer wins per field; fractional index for order                               |
| `bookings`, `files`                           | Yes, and ticket files downloaded                               | Edit, not create past a limit       | Last writer wins per field. **Offline plan and tickets always work, on every plan.** |
| `polls`, `votes`                              | Yes                                                            | Vote ("pending"); not close         | One vote per person; the server closes                                               |
| `tasks`, `comments`                           | Yes                                                            | Yes                                 | Ticks last writer wins; comments are append-only                                     |
| `meetPoints`                                  | Yes                                                            | Yes                                 | Last writer wins per field                                                           |
| `presence`                                    | No                                                             | No                                  | Throwaway                                                                            |
| `expenses`                                    | Yes                                                            | Yes (same-currency, and edits)      | Last writer wins per field; UUID makes retries safe. Balances recomputed             |
| `journal`                                     | Yes                                                            | Yes                                 | Collaborative text merges (decided in D3)                                            |
| `media`                                       | Yes (thumbnails), originals on demand                          | Queue upload, then server registers | Server                                                                               |
| `activity`                                    | Recent rows                                                    | Append                              | Append-only                                                                          |
| `places`                                      | Only places the trip refers to                                 | No                                  | Server                                                                               |

## Moving to Cloud SQL

Chosen so the P3 move is a mapping, not a redesign:

- Every document under `trips` is a table with a `trip_id` column and a primary key of `(trip_id, id)`; subcollections become tables, and bounded arrays become child tables.
- IDs are strings (UUID v7), not Firestore auto-IDs, and are made on the client where offline matters.
- `Money` is two columns, `amount_minor bigint` and `currency char(3)`.
- No field depends on Firestore-only behaviour (no references, no document-ID ordering, no map keys used as data). The two maps keyed by user ID (`reactions`, vote documents) become child tables.
- Server-kept mirrors (`memberUids`, `usage`, `plan`) are read models. In SQL they are queries or views.
- Rules map to the sync rules per trip plus checks in the API, as the Tech Stack board describes.

## Decisions to confirm

These were not stated in the tickets or boards. The doc takes the first option; change it before VOY-96 and VOY-97 build on it.

1. **Phone number not stored in Firestore.** The Tech Stack board lists phone on `users`. The number is not on the user document, where crew could see it. VOY-105 stores only a keyed hash in the server-only `phoneIndex`, so a returning person finds their account. Invites still match by link or contact, not by number.
2. **Viewer can vote, comment, react, tick their own tasks and write their own journal.** The Plans Spec does not define viewer rights beyond "viewer".
3. **Members can write AP content directly to Firestore** (stops, notes, comments, tasks, expenses on a single currency), while limit-gated creates go through the API. The alternative is to route every write through the API, which is simpler to secure but breaks offline writes.
4. **Trip `memberUids` mirror** for the "my trips" query, kept by the API in the same transaction as the member change. The alternative is a collection-group query on `members`, which costs an extra read per trip.
5. **Presence in Firestore with a TTL** instead of Redis, per the Free-first table on the Tech Stack board.
