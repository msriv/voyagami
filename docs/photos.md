# Place and city photos in the app

Every photo is an openly licensed copy from Wikimedia Commons, served by our API without a token. How they get there is in [places-import.md](places-import.md).

A photo always has this shape (`CatalogPlacePhoto`):

| Field               | Use                                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `smallUrl`          | 330 px wide. Cards, rows and thumbnails.                                                                              |
| `url`               | 960 px wide. A full-width picture.                                                                                    |
| `attribution`       | Author, licence and source in one line. **It must be reachable wherever the photo is.** The components below do that. |
| `source`, `licence` | The photo's Commons page and licence, for a credits screen.                                                           |

## Where to get one

| You are showing       | Ask                                      | Photo                                                                               |
| --------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------- |
| A city or a trip      | `GET /v1/destinations`, once per screen  | `photo` of the entry whose `name` equals the trip's `destinations[].name`           |
| A stop in the plan    | `GET /v1/trips/{tripId}/stops`           | `place.photo`                                                                       |
| A place to visit next | `GET /v1/destinations/suggestions`       | `suggestions[].photo`, or for one of our own cities the one from `/v1/destinations` |
| A place Ask suggests  | `POST /v1/trips/{tripId}/ask/drafts`     | `items[].photo`                                                                     |
| Picks                 | `GET /v1/trips/{tripId}/recommendations` | `place.photos[0]`                                                                   |
| Things to do          | `GET /v1/trips/{tripId}/experiences`     | `items[].photo`                                                                     |
| One place             | `GET /v1/places/{placeId}`               | `photos`                                                                            |

## How to show one

| Component (`apps/mobile/src/photos`) | Use                                                                                                                                                                     |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PlacePhoto`                         | A big photo. It keeps its height while it loads, draws a `Scene` when there is none, runs into the page with a wave when given `ground`, and has an "i" for the credit. |
| `PhotoStamp`                         | A place in a list, as a postage stamp. It shows the place's icon when there is no photo. Put `PhotoCredits` on the same screen.                                         |
| `PhotoCredits`                       | One "Photo credits" line that opens the credits of all the stamps on a screen.                                                                                          |
| `useCityPhotos`                      | Finds a city's photo from `/v1/destinations`, kept on the phone.                                                                                                        |

Home, the trip page, new trip, Explore, the itinerary, the map, the journal, picks, places, things to do, Ask, the recap and the sample trip show place photos. The feed, bookings, stays, crew, polls, comments and money do not: they are about people and their own pictures, so they get drawings.

## When there is none

Most cafes, restaurants and hotels have no photo, and neither does a pin the person typed in. For those, fall back to the photo of the stop's city from `/v1/destinations`, or to no picture. Do not show one place's photo as another's.

A stop keeps its photo only when it was added with a `placeId`. The app does that for Ask, Picks, place pages and search results from our own places.
