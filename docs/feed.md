# Feed

The Feed tab shows travel logs that people chose to share with everyone who uses the app (VOY-235, VOY-236).

## What a post is

`posts/{postId}` holds the words, a place name, up to 4 photos, and a copy of the author's name. It has **no link to a trip**: no trip ID, title, dates, crew, stops, bookings, money or location. The app can fill the form from a journal entry, but the author sees and edits everything before sharing. The feed never returns the author's user ID, only whether the post is the caller's own. It does return `avatarSeed`, a short one-way code made from that ID, so the author's avatar looks the same here as in their crews. Two posts with the same avatar are therefore by the same person, also when they have no name. The name on a post is the one the author had when sharing, because the check covered that name; a later change does not reach it.

The place comes from a location search (`app/share-place.tsx`): the cities the app suggests, then `GET /v1/places/search`, the same search as Add a place. Only the name and its city or country go on the post. The street is shown to tell results apart and is not sent, and neither is the pin. What the person typed can always be used as it is.

## How sharing works

1. `POST /v1/posts` stores a draft and answers one signed upload link per photo. The author must have accepted the current posting rules (`rulesVersion`). A new draft drops the person's unfinished one.
2. The phone turns, shrinks and uploads each photo as a JPEG.
3. `POST /v1/posts/{id}/publish` reads the uploads, removes camera data (EXIF location and time, captions, comments, a motion photo's video) without touching the pixels, and asks the vision model about the photos, words, place and name together.
4. If it passes, the cleaned copies are stored, the originals are deleted and the post goes live. The bytes that were checked are the bytes that are shown.

| What happens               | Post                                            | Answer                                 |
| -------------------------- | ----------------------------------------------- | -------------------------------------- |
| Passes                     | Live                                            | `published: true`                      |
| Does not pass              | Draft and photos deleted                        | `published: false`, `reason`, `photo?` |
| The check fails or is slow | Stays an unseen draft; can be retried as is     | 503                                    |
| Model gives an odd reply   | Same as a failed check. Never treated as a pass | 503                                    |

Nobody but the author can reach a photo before it passed: no link to read an upload is ever made.

## The check

`internal/moderation` calls Gemini on Vertex with the same setup as Ask (`VERTEX_LOCATION`, `VERTEX_MODEL`, default `gemini-3.8-flash`, low thinking). The rules are in the system prompt: nudity, violence, hate, profanity (in words or readable in a photo), dangerous, private (passports, boarding passes, booking codes, phone numbers), spam, other. Swimwear, food, alcohol, temple art and war museums are named as fine. The post is passed as untrusted data, and Gemini's own safety filter refusing it counts as not passing.

- **Why this model:** it reads photos and words together, follows our own rules rather than a fixed list, and needs no new vendor or key.
- **Cost:** a photo is about 1,120 input tokens. With one or two photos a post costs well under one US cent. Set `VERTEX_MODEL=gemini-3.5-flash-lite` to cut that to about a quarter, after trying it on real posts; it also changes Ask and booking import.
- **Watching it:** each check logs photo count, tokens, time and the reason. Never the words, photos or author.

**To try it for real:** run the "Smoke test (dev)" workflow. Its feed job (`infra/scripts/smoke-feed-dev.sh`) shares good and bad sample posts through the dev API and the real model, checks the answers and deletes them.

## Reporting and blocking

- Reporting hides the post from the reporter at once. When 3 different people reported it, it is hidden from everyone (`status: hidden`) until someone decides. `postReports/{postId}_{uid}` holds each report.
- Blocking works both ways: neither person sees the other's posts. The blocked person is not told. `blocks/{byUid}_{uid}`.
- Limits: 20 post actions per person at once, then one every 5 minutes, per server instance.

**To review a reported post on dev:** look for `post reported` in Cloud Logging and open the post in Firestore. To bring it back, set `status` to `live`, `reports` to 0 and `feedAt` to the value of `publishedAt`. To remove it, delete the document and the bucket folder `posts/{postId}/`.

## What the stores still need before launch

Apple (App Review Guideline 1.2) wants a filter, a way to report with timely answers, blocking of abusive people and published contact details. Google Play (User Generated Content policy) also wants terms accepted before posting, and reporting and blocking of both content and people. The filter, reporting, blocking and rules-before-posting are built. Still open for P1/P2:

- Real terms of use and community rules, reviewed, with a published contact address.
- A review queue with someone answering reports, and a way to ban an account. Today it is by hand in Firestore.
- The age rating questionnaires must say the app has content from users.
- A legal check on what must be reported to authorities, such as child abuse material.

## Not done

- Likes, comments, follows and profiles.
- Videos.
- An update made on 22 Dec 2026 needs `expo-image-picker` and `expo-image-manipulator`. Expo Go has both; a standalone build made before then shows a message instead of the picker.
- Photos in journal entries themselves (VOY-161, VOY-162).
