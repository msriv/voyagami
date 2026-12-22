#!/usr/bin/env bash
# Checks on the dev API that a Vietnam trip gets places, photos, a live exchange
# rate and an Ask draft. Signs in as a test person (a number reserved for
# fiction; dev sends no SMS and the code is fixed), makes a trip and deletes it
# again.
set -euo pipefail

API="${API:?set API to the dev API address}"
PHONE="+447700900123"

call() { # method path [body]
  curl -sS --max-time 60 -w '\n%{http_code}' -X "$1" "$API$2" -H 'Content-Type: application/json' ${TOKEN:+-H "Authorization: Bearer $TOKEN"} ${3:+-d "$3"}
}
want() { # name status answer; prints the body
  local code="${3##*$'\n'}"
  if [ "$code" != "$2" ]; then echo "FAIL $1: HTTP $code ${3%$'\n'*}" >&2; exit 1; fi
  printf '%s' "${3%$'\n'*}"
}

TOKEN=""
want "ask for a code" 204 "$(call POST /v1/auth/otp/request "{\"phone\":\"$PHONE\"}")" >/dev/null
TOKEN="$(want "sign in" 200 "$(call POST /v1/auth/otp/verify "{\"phone\":\"$PHONE\",\"code\":\"123456\"}")" | jq -r .accessToken)"

want "destinations" 200 "$(call GET /v1/destinations)" | jq -r '"cities with a photo: \(.destinations | length)", (.destinations[] | "  \(.name): \(.photo.url) (\(.photo.attribution))")'
want "search" 200 "$(call GET '/v1/places/search?q=pho')" | jq -r '"search pho: " + ([.results[] | "\(.name) (\(.countryCode // "?"))"] | join(", ")), if any(.results[]; .countryCode == "VN") then empty else error("no result says it is in Vietnam") end'
want "search" 200 "$(call GET '/v1/places/search?q=gateway%20of%20india')" | jq -r '"search outside our places: " + ([.results[] | "\(.name) (\(.address // ""))"] | join("; "))'

for q in reyk bali santorini goa indonesia "new york"; do
  want "destination search" 200 "$(call GET "/v1/destinations/search?q=${q// /%20}")" |
    jq -r --arg q "$q" '"trip to \($q): " + ([.destinations[:4][] | "\(.destination.name) (\(.area // "")), \(.destination.timeZone), \(.destination.localCurrency // "?")\(if .severalTimeZones then ", several zones" else "" end)"] | join("; "))'
done

dest() { printf '{"name":"%s","countryCode":"%s","timeZone":"Asia/Tokyo"%s}' "$1" "$2" "${3:+,\"lat\":$3,\"lng\":$4}"; }
next_places() { # what destinations [gaps]
  answer="$(want "next places" 200 "$(call POST /v1/destinations/suggestions "{\"destinations\":[$2],\"gaps\":[${3:-}]}")")"
  jq -r --arg q "$1" '"with \($q): " + ([.suggestions[] | "\(.destination.name)\(if .photo then "" else " (no photo here)" end)"] | join(", "))' <<<"$answer"
  photo="$(jq -r 'first(.suggestions[].photo | values | .smallUrl) // empty' <<<"$answer")"
  if [ -n "$photo" ]; then curl -sS --max-time 60 -o /dev/null -w '  first photo: HTTP %{http_code}, %{size_download} bytes, %{time_total} s\n' "$photo"; fi
}
tokyo="$(dest Tokyo JP)" hokkaido="$(dest Hokkaido JP 43.4 142.9)" hanoi="$(dest Hanoi VN)"
next_places Tokyo "$tokyo"
next_places Japan "$(dest Japan JP)"
next_places Lisbon "$(dest Lisbon PT)"
next_places Bengaluru "$(dest Bengaluru IN)"
next_places Singapore "$(dest Singapore SG 1.35 103.8)"
next_places "Tokyo and Hokkaido" "$tokyo,$hokkaido"
next_places "Tokyo, Hokkaido and Hanoi" "$tokyo,$hokkaido,$hanoi"
next_places "Tokyo and Hanoi, with days empty from Hanoi to Hue" "$tokyo,$hanoi" '{"from":{"lat":21.03,"lng":105.85},"to":{"lat":16.46,"lng":107.59}}'

want "rates" 200 "$(call GET '/v1/rates?from=INR&to=VND')" |
  jq -r '"one rupee: \(.rate.numerator / .rate.denominator * 100) dong, for \(.asOf), read \(.fetchedAt)"'

want "usual temperatures" 200 "$(call GET '/v1/climate?lat=21&lng=106')" |
  jq -r '"Hanoi is usually \(.averageC[0]) C in January and \(.averageC[6]) C in July"'

trip="$(want "make a trip" 201 "$(call POST /v1/trips '{"title":"Smoke test","destinations":[{"name":"Vietnam","countryCode":"VN","timeZone":"Asia/Ho_Chi_Minh"}],"dates":{"start":"2027-02-01","end":"2027-02-05"},"timeZone":"Asia/Ho_Chi_Minh","settlementCurrency":"VND"}')" | jq -r .id)"
trap 'call DELETE "/v1/trips/$trip" >/dev/null' EXIT

# The plan follows the trip's dates, and nothing is lost on the way.
plan="$(want "plan a day" 201 "$(call POST "/v1/trips/$trip/stops" '{"date":"2027-02-02","place":{"name":"Smoke test stop","lat":21.03,"lng":105.85}}')" | jq -r .id)"
dates() { # what, new dates, the day the stop should be on
  want "change the dates" 200 "$(call PATCH "/v1/trips/$trip" "{\"dates\":$2}")" >/dev/null
  want "the plan" 200 "$(call GET "/v1/trips/$trip/stops")" |
    jq -r --arg w "$1" --arg d "$3" 'if any(.stops[]; .place.countryCode != "VN") then error("a stop in Hanoi is not in Vietnam") else empty end, ([.stops[].date] | if . == [$d] then "trip \($w): the stop is on \($d)" else error("trip \($w): stops are on \(.), not \($d)") end)'
}
dates "a week later" '{"start":"2027-02-08","end":"2027-02-12"}' 2027-02-09
dates "shorter" '{"start":"2027-02-08","end":"2027-02-08"}' 2027-02-09
dates "without dates" '{"flexible":{"days":5}}' 2027-02-09
dates "with dates again" '{"start":"2027-02-01","end":"2027-02-05"}' 2027-02-02
want "offline maps" 200 "$(call GET "/v1/trips/$trip/offline-maps")" |
  jq -r '"offline maps: " + ([.maps[] | "\(.name) \(.size / 1e6 | round) MB"] | join(", ")), if (.maps | length) == 0 then error("no offline maps") else empty end'
map="$(want "offline maps" 200 "$(call GET "/v1/trips/$trip/offline-maps")" | jq -r '.maps[0].url')"
echo "  one of them begins: $(curl -fsS --max-time 60 -r 0-119 "$map" | tail -c +5)"

# The recap video, watched until it is done.
want "start a recap video" 202 "$(call POST "/v1/trips/$trip/recap/video")" >/dev/null
for _ in $(seq 60); do
  video="$(want "the recap video" 200 "$(call GET "/v1/trips/$trip/recap/video")")"
  case "$(jq -r .state <<<"$video")" in ready | failed) break ;; esac
  sleep 3
done
jq -r '"recap video: \(.state) after \(now - (.createdAt | sub("\\.[0-9]+"; "") | fromdate) | round) s", if .state == "ready" then empty else error("no video: \(.error)") end' <<<"$video"
curl -fsS --max-time 60 -o /tmp/recap.mp4 "$(jq -r .url <<<"$video")"
[ "$(head -c 8 /tmp/recap.mp4 | tail -c 4)" = ftyp ] || { echo "FAIL that is not a video" >&2; exit 1; }
echo "  $(wc -c </tmp/recap.mp4) bytes"

want "take the stop off" 204 "$(call DELETE "/v1/trips/$trip/stops/$plan")" >/dev/null

# A made-up receipt: 480,000 dong with a service charge, a discount and the cash handed over on it.
want "scan a receipt" 200 "$(jq -nc --rawfile p <(base64 -w0 "$(dirname "$0")/smoke-receipt.jpg") '{jpegBase64: $p}' | curl -sS --max-time 60 -w '\n%{http_code}' -X POST "$API/v1/trips/$trip/expenses/receipt" -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" -d @-)" |
  jq -r '.receipt | "receipt: \(.merchant), \(.date), \(.category), \(.total.amountMinor) \(.total.currency)", (.items[] | "  \(.name): \(.amountMinor)"), if .total == {amountMinor: 480000, currency: "VND"} and .date == "2027-02-02" and (.items | length) == 3 then empty else error("the receipt was read wrong") end'

for group in see eat do; do
  want "picks: $group" 200 "$(call GET "/v1/trips/$trip/recommendations?category=$group")" |
    jq -r --arg g "$group" '"picks, \($g): \(.items | length), \([.items[] | select(.place.photos | length > 0)] | length) with a photo"'
done
# A city we did not know is loaded when a trip goes there. Only the first run
# ever waits for it; later ones find it loaded.
new="$(want "find a new city" 200 "$(call GET '/v1/destinations/search?q=porto')" | jq -c 'first(.destinations[] | select(.destination.countryCode == "PT")) | .destination')"
echo "new city: $new"
far="$(want "make a trip there" 201 "$(call POST /v1/trips "$(jq -nc --argjson d "$new" '{title: "Smoke test, new city", destinations: [$d], dates: {start: "2027-02-01", end: "2027-02-03"}, timeZone: $d.timeZone, settlementCurrency: "EUR"}')")" | jq -r .id)"
trap 'call DELETE "/v1/trips/$trip" >/dev/null; call DELETE "/v1/trips/$far" >/dev/null' EXIT
began=$SECONDS
while :; do
  picks="$(want "picks in a new city" 200 "$(call GET "/v1/trips/$far/recommendations?category=eat")")"
  [ "$(jq '.items | length' <<<"$picks")" -eq 0 ] || break
  [ "$(jq .loading <<<"$picks")" = true ] && [ $((SECONDS - began)) -lt 300 ] || { echo "FAIL the new city was not loaded: $picks" >&2; exit 1; }
  sleep 10
done
echo "new city: picks after $((SECONDS - began)) s: $(jq -r '[.items[:5][].place.name] | join(", ")' <<<"$picks")"
want "ask in a new city" 200 "$(call POST "/v1/trips/$far/ask/drafts" '{"prompt":"A first evening with good food"}')" |
  jq -r '"ask in a new city:", (.days[] | "  day \(.day)", (.items[] | "    \(.name), \(.city // "?"), \(.group // "?")\(if .photo then ", photo" else "" end)\(if .story then ", story: \(.story.hook)" else "" end)")), if (.days | length) == 0 then error("empty draft") else empty end'

# Read these with a critical eye: would a traveller be delighted, or is it a list of famous sights?
seen='[]'
for prompt in "Surprise me with places most visitors walk straight past" "Food walk" "Two days in Hoi An, history and good coffee" "Rainy day in Hanoi, nothing outdoors" "Surprise me with places most visitors walk straight past"; do
  answer="$(want "ask: $prompt" 200 "$(call POST "/v1/trips/$trip/ask/drafts" "$(jq -nc --arg p "$prompt" --argjson x "$seen" '{prompt: $p, exclude: $x}')")")"
  jq -r --arg p "$prompt" '"ask: \($p)", (.days[] | "  day \(.day)", (.items[] | "    \(if .wildCard then "WILD " else "" end)\(.name), \(.city // "?"), \(.group // "?")\(if .photo then ", photo" else "" end)", (.story // empty | "      # \(.hook)", "      \(.text) [\(.url)]"), "      > \(.note // "")")), if (.days | length) == 0 then error("empty draft") else empty end' <<<"$answer"
  seen="$(jq -c --argjson x "$seen" '$x + [.days[].items[].placeId]' <<<"$answer")"
done

# A stop from our own places keeps its name, pin and photo when its day changes.
place="$(want "a place with a photo" 200 "$(call GET "/v1/trips/$trip/recommendations?category=see")" | jq -r 'first(.items[] | select(.place.photos | length > 0)) | .place.id')"
stop="$(want "add a stop" 201 "$(call POST "/v1/trips/$trip/stops" "{\"date\":\"2027-02-01\",\"place\":{\"placeId\":\"$place\"}}")" | jq -r .id)"
want "change its day" 200 "$(call PATCH "/v1/trips/$trip/stops/$stop" '{"date":"2027-02-02"}')" |
  jq -r 'if .date == "2027-02-02" and .place.name and .place.lat and .place.photo then "moved stop: \(.place.name), now on \(.date), with its photo" else error("the moved stop lost its place") end'
