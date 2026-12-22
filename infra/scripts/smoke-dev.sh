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
want "search" 200 "$(call GET '/v1/places/search?q=pho')" | jq -r '"search pho: " + ([.results[].name] | join(", "))'
want "search" 200 "$(call GET '/v1/places/search?q=gateway%20of%20india')" | jq -r '"search outside our places: " + ([.results[] | "\(.name) (\(.address // ""))"] | join("; "))'

want "rates" 200 "$(call GET '/v1/rates?from=INR&to=VND')" |
  jq -r '"one rupee: \(.rate.numerator / .rate.denominator * 100) dong, for \(.asOf), read \(.fetchedAt)"'

trip="$(want "make a trip" 201 "$(call POST /v1/trips '{"title":"Smoke test","destinations":[{"name":"Vietnam","countryCode":"VN","timeZone":"Asia/Ho_Chi_Minh"}],"dates":{"start":"2027-02-01","end":"2027-02-05"},"timeZone":"Asia/Ho_Chi_Minh","settlementCurrency":"VND"}')" | jq -r .id)"
trap 'call DELETE "/v1/trips/$trip" >/dev/null' EXIT

for group in see eat do; do
  want "picks: $group" 200 "$(call GET "/v1/trips/$trip/recommendations?category=$group")" |
    jq -r --arg g "$group" '"picks, \($g): \(.items | length), \([.items[] | select(.place.photos | length > 0)] | length) with a photo"'
done
for prompt in "Food walk" "Two days in Hoi An, history and good coffee"; do
  want "ask: $prompt" 200 "$(call POST "/v1/trips/$trip/ask/drafts" "{\"prompt\":\"$prompt\"}")" |
    jq -r --arg p "$prompt" '"ask: \($p)", (.days[] | "  day \(.day): " + ([.items[].name] | join(", "))), if (.days | length) == 0 then error("empty draft") else empty end'
done

# A stop from our own places keeps its name, pin and photo when its day changes.
place="$(want "a place with a photo" 200 "$(call GET "/v1/trips/$trip/recommendations?category=see")" | jq -r 'first(.items[] | select(.place.photos | length > 0)) | .place.id')"
stop="$(want "add a stop" 201 "$(call POST "/v1/trips/$trip/stops" "{\"date\":\"2027-02-01\",\"place\":{\"placeId\":\"$place\"}}")" | jq -r .id)"
want "change its day" 200 "$(call PATCH "/v1/trips/$trip/stops/$stop" '{"date":"2027-02-02"}')" |
  jq -r 'if .date == "2027-02-02" and .place.name and .place.lat and .place.photo then "moved stop: \(.place.name), now on \(.date), with its photo" else error("the moved stop lost its place") end'
