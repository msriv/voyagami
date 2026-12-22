# Ask

`POST /v1/trips/{tripId}/ask/drafts` answers a request like "surprise me" or "slow food trip, two days" with 6 to 10 places, spread over the trip's days. The app shows them as a deck of cards to keep or skip. It is a preview: nothing is added to the trip until the person adds what they kept as stops.

Anyone can search a list of sights. What Ask adds is places most people miss, and the reason each one is worth the trip.

## How it works

1. The server picks the places the model may use. If the text names a city we cover, it looks there. Otherwise it looks within 15 km of each area the trip goes to: where its stops are, and its destinations (a destination such as "Vietnam" stands for every city we cover there). Stops are never averaged.
   - Up to 90 places with a **story** (see [places-import.md](places-import.md#stories)), the most unusual first, then those with a photo. How many Wikipedias write about a place counts against it, because that is what famous means.
   - Up to 40 places without one, half of them food, the rest a mix of shops, bars, activities and sights. We know little more than their names, so they are for requests about food, drink and shopping.
   - Stays, places already in the trip and the IDs in `exclude` (the cards the person has seen) are left out.
2. It sends those places, how long the trip is, which city it is in on the days that have stops, and the person's text to Gemini on Vertex, through the API's own service account.
3. The reply is cleaned (`ask.Clean`): only places we offered are kept, each at most once, 10 in all, on days the trip has. One place is the **wild card**, the one the person would least expect.

When we hold no places where the trip goes, the answer is an empty draft with `covered: false`, and the model is not called.

## In the app

`apps/mobile/src/ask`. `AskBanner` puts Ask on Home (for the next trip) and at the top of the trip page, for people who can edit. Its ideas open `/trips/{id}/ask?idea=surprise`, which deals the cards at once.

- **Ideas** (`ideas.ts`, words in `en.ts` under `ask.ideas`): six to tap, or the person's own words.
- **Deck**: one card at a time, swiped right to keep or left to skip. The buttons below do the same, for a screen reader and for anyone who can't swipe. One step back is always possible. The wild card comes last, face down.
- **Card**: the photo, the story's hook as the title, the story with its source, and why it suits the person. A place without a story shows its name as the title and what kind of place it is. A place without a photo gets a drawing, never another place's photo.
- **Finds**: what was kept, each with its day, and one button that adds it all. "Deal me more" asks again and leaves out every card seen since the screen was opened.

## What is true and what is written

| Field   | Where it comes from                                                                                                                                                                            |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`  | The catalogue, never the model                                                                                                                                                                 |
| `story` | Told from one Wikipedia article at import time, and checked against it. It comes with the article's link and licence, which the app must show                                                  |
| `note`  | Written by the model for this request: why it suits you. It is cut to 160 characters, and dropped when it holds a number that is in neither the story nor the request. It is not a fact source |

A place without a story shows no story. We say less instead of inventing one.

## Safety

- The person's text goes inside a `<request>` block and the system prompt says it is untrusted data. Even if it gets through, the output filter above bounds what comes back.
- Logs hold request ID, latency and token counts only. No prompt, no draft, no places.

## Limits

- Editor or owner role. Counted per person per month through the entitlements service (feature `askDrafts`): Free 3, Plus fair use. A refused call answers 403 `limit_reached` with the feature before the model is called. Asking for more cards is another draft.
- Gemini sometimes gives no answer in time. We can't see whether the call hangs or the answer runs on, so an answer also stops at 2,048 tokens (real ones have 700 at most). After 9 seconds, or at once after a refusal, the same question goes out again on a new connection, up to three in all, and the first answer counts. After 26 seconds the API gives up. A second try costs a second Ask's tokens.
- A draft is counted only when it returns at least one item. A model failure answers 503 and costs nothing.
- `remaining` in the answer is drafts left this month, or -1 for no cap.

## Setup

Uses the same `VERTEX_LOCATION`, `GCP_PROJECT` and `VERTEX_MODEL` as booking import (see `infra/README.md`). Without them the route answers 503.

## Try it

GitHub, Actions, **Smoke test (dev)** asks dev five things and prints every card. Read them: would a traveller be delighted, or is it a list of famous sights again?

## Not done

- Only the cities in `services/api/internal/cities` are covered.
- Limit check and count are two steps, so two calls at once can slip one extra draft through.
