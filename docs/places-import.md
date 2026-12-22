# Places import

Fills `places` and `destinations` in Firestore, and the photos in the media bucket (VOY-177 to VOY-179).

## Run it

GitHub, Actions, **Import places (dev)**, Run workflow. Leave the box empty for every city, or type city IDs such as `hanoi hoi-an`. It is safe to run again: places keep their IDs and each photo is downloaded once.

It also runs by itself every night, see [Every month](#every-month).

The workflow runs `infra/scripts/import-places-dev.sh`: it builds the API image, points the `places-import` Cloud Run job at it, waits, and prints the job's log. **Import places log (dev)** prints it while the job is still running. The job runs as the API's own service account and is not in Terraform.

## Where the data comes from

| Data                                                                          | Source                                                                                                                                     | Licence                                                         |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Names, positions, addresses, opening hours, cuisines                          | OpenStreetMap, through Overpass                                                                                                            | ODbL 1.0                                                        |
| Which photo belongs to a place                                                | Wikidata, by the ID on the OpenStreetMap place, or by name within 300 m; for up to 40 sights and activities per city also Commons, by name | CC0                                                             |
| Photos                                                                        | Wikimedia Commons, 960 px copies                                                                                                           | per photo; only CC0, CC BY, CC BY-SA and public domain are kept |
| City photos                                                                   | The lead photo of a landmark's English Wikipedia article, else of the city's best known place                                              | same                                                            |
| Stories: a hook, two or three sentences and how unusual the place is (1 to 5) | English and local-language Wikipedia, put into words by Gemini                                                                             | CC BY-SA 4.0, with a link to the article                        |

No source needs a key or an account, and none charges, except Gemini, which writes the stories and costs a little each time it reads an article. Each field keeps its source and licence, each photo its author, licence and page.

## What it keeps

Up to 520 places per city, the best described first: 200 to eat, 120 to see, 60 to stay, 60 to shop, 40 to do, 40 for nightlife. The same name twice within 150 m counts once. Restaurants and cafes of a known chain are left out. Opening hours it cannot read in full are left out rather than guessed.

Places with a story are kept on top of that.

## Stories

What makes Ask more than a list. For up to 160 Wikipedia articles about places within 10 km of a city's centre, longest first, Gemini reads the start of the article once, at import time, with any later line that may say the place is gone, and says whether a traveller can visit, how surprising it is, and what the story is. An article with a photo whose place is not in OpenStreetMap becomes a place of its own (`wd-` and its Wikidata ID).

- The model may use only what the article says. A story with a number, a year or a century that is not in the article is refused, and so is one with a link in it. The import's log shows every story told and refused.
- One story has one source: the English article, or the local one when it says more than twice as much. The app must show the source and link to it.
- A place keeps its story until its article changes, so running the import again asks the model only about new and changed articles, and about stories that were refused. If no new story holds up, the old one stays. Articles it turned down, because nobody can visit the place, are kept in `noStories/{cityId}` with their revision. Delete that document after a change to the prompt that should bring some back.
- A place that was added for its story and turns out to be demolished or closed is hidden from Ask, Nearby and search. Trips that have it keep it. We only know what the article says. When a place is gone and its article is behind, add its title to `goneArticles` in `stories.go`. The log marks stories whose article has a word such as "demolished" in it with `mayBeGone`: check those by hand.
- The log's `stories told` line has the tokens.

## Every month

Each night at 20:40 UTC the workflow runs the import with `--due 4`: up to four cities whose places are 30 days old, the longest overdue first. That covers our own cities and the ones that loaded because a trip went there. `refreshAt` in `cityLoads/{cityId}` says when a city is next, and any import of it moves that on. A city that fails is tried again after 3 days, and the workflow run turns red.

A refresh brings in new places, photos and stories, and hides what should not be shown any more:

- a place that left OpenStreetMap, which is how a closed one usually looks, or that we no longer take, such as a chain restaurant from an early import;
- a double: the same place under a second ID.

Hidden means gone from picks, Ask, Nearby and search. Trips that have it keep it, and it comes back if the source does. When more than a fifth of a city's places (and more than five) seem gone, or Overpass says its answer is not complete, nothing is hidden for being gone and the log says `gone places left alone`: look at why, then run that city again.

The map servers are copies of OpenStreetMap, and one of them has been months behind. A refresh passes over a copy more than a week old, so a closed place does not come back. A new city takes one, because it beats showing nothing.

We only know what OpenStreetMap knows. A cafe that closed and that nobody took off the map stays.

shortcut: four a night is 120 cities a month. Raise the number in the workflow when there are more. GitHub stops schedules in a repository without activity for 60 days.

## Search by name

`GET /v1/places/search` looks in the imported places first. With fewer than five matches it also asks [Photon](https://github.com/komoot/photon), a free search on OpenStreetMap, at its public server or at `PHOTON_URL`. The public server is for reasonable use and promises nothing, so run our own before launch. Google is not used for search (VOY-238). The app credits OpenStreetMap under the results.

A city or region with the name that was typed comes first, then names that hold those words in that order, then names that hold them in any order, then the rest. Streets come after places, because Photon can answer a word like "eiffel" with nothing but streets.

Wikimedia slows down clients that ask a lot. The import groups its questions, logs `told to wait` when it is slowed down, and gives up the name search for a city rather than the city.

## Add a city

Nothing to do for places: they load when a trip goes there (see below). To pick its photo or refresh it with the workflow, add a row to `services/api/internal/cities/cities.go` and run the workflow with its ID. A row without a radius gets a photo and no places.

## Cities we do not know

When a trip is made or changed, or finds no places, the API looks at its destinations (`internal/cityload`). A city without places is loaded once, for everyone:

1. The person's own request finds the city: one of ours by name, else Photon. The name, position and size are Photon's and never the caller's, because everyone sees them. A whole country, or a region over 60 km wide, is left alone until the trip names a city.
2. It claims the city in `cityLoads/{cityId}` and calls the API's own `POST /v1/jobs/load-places`, with the jobs secret. Cloud Run only gives a container processor time while a request is open, so that request stays open until the load ends. It is the reason the service has a one hour timeout and 1 GiB of memory; every other route still stops after `REQUEST_TIMEOUT`.
3. The places arrive within a minute or so, straight from OpenStreetMap. Stories follow after some minutes, and photos last.

While that goes on, picks, things to do and Ask answer `loading: true` in place of an empty list.

**The cap:** 10 new cities a day for everyone together and 5 for one person (UTC days, `PerDay` and `PerPerson`). Gemini reads at most 160 articles a city, about USD 0.30 at January 2027 prices, so a day costs USD 3 at most. Raise it before launch. A load that fails rests for 6 hours, and one that dies can be claimed again after an hour. To load a city again, delete its `cityLoads` document.

## Places that go together

New trip and "Where the trip goes" suggest places to add, by how full the plan is (`POST /v1/destinations/suggestions`, `useNextPlaces` in the app):

- **Nothing picked:** the start list in the app, with what suits the person's travel style first (`knownFor` in `src/trips/destinations.ts`).
- **One place:** what people visit on the same trip.
- **Several:** those near them or on the way from one to the next move up. A leg over 1,500 km is a flight, so only its ends count. The countries of the trip take turns, and none is the main one.
- **Empty days in the plan:** up to six places near where the plan is before and after them come first. The app works out where that is (`src/trips/gaps.ts`).

The app keeps the answers on the phone. Without one, it shows our own places in the trip's countries.

The lists are worked out ahead of time from [Wikivoyage](https://en.wikivoyage.org), the free travel guide (`internal/together`, built by `cmd/together-build`):

- Two places belong together when the same articles speak of both. It counts double when one says to go to the other next, and double for a place its country's article names among the best known. Links about trains and roads do not count.
- A region or country gives its own places first, by how many articles name them.
- Only places in the same country are listed. Where that gives fewer than six, as for Singapore, places across the border fill up, near ones first.
- A place without an article gets the answer of the nearest one within 60 km, else its country's.

It costs nothing to run, and nothing is asked of Wikimedia while somebody waits, except the photo of a suggested place: the first person who sees it makes the API copy it into our bucket (`GET /v1/photos/{name}`). A place whose Wikidata item has no openly licensed JPEG shows a pin.

`internal/together/together.json.gz` is adapted from Wikivoyage and is under the same licence, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The app credits Wikivoyage under the suggestions. To refresh it, run the "Build visited-together lists" workflow, which takes about half an hour, download its file, put it in that place and open a pull request. The lists hardly change, so once or twice a year is enough.

## Not done

- Foursquare Open Source Places. It moved behind an account and an access token, so it needs one from Mihir.
- Most cafes and restaurants have no photo, because Wikimedia rarely has one.
