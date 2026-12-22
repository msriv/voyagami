#!/usr/bin/env bash
# Checks on the dev API that each test person may do what their role and plan
# say, and no more. The people and their trips are in services/api/cmd/api/devplans.go.
# It fails if someone changed the crew's roles on the test trips by hand.
set -euo pipefail

API="${API:?set API to the dev API address}"

call() { # method path [body]
  curl -sS --max-time 60 -w '\n%{http_code}' -X "$1" "$API$2" -H 'Content-Type: application/json' ${TOKEN:+-H "Authorization: Bearer $TOKEN"} ${3:+-d "$3"}
}
want() { # name status answer; prints the body
  local code="${3##*$'\n'}"
  if [ "$code" != "$2" ]; then echo "FAIL $1: HTTP $code, not $2: ${3%$'\n'*}" >&2; exit 1; fi
  echo "ok   $1" >&2
  printf '%s' "${3%$'\n'*}"
}
sign_in() { # who number
  TOKEN=""
  local t
  t="$(want "sign in as $1" 200 "$(call POST /v1/auth/otp/verify "{\"phone\":\"$2\",\"code\":\"123456\"}")")"
  TOKEN="$(jq -r .accessToken <<<"$t")"
  ME="$(jq -r .userId <<<"$t")"
}
check() { # name filter json
  jq -e "$2" >/dev/null <<<"$3" || { echo "FAIL $1: $3" >&2; exit 1; }
  echo "ok   $1"
}
allowed() { # trip feature true|false
  check "  $1: $2 is $3" ".features.$2.allowed == $3" "$(want "  plan on $1" 200 "$(call GET "/v1/trips/dev-test-$1/entitlements")")"
}

# The trips move on when they end, so the day comes from the trip itself.
day_of() { jq -r --arg id "dev-test-$1" '.trips[] | select(.id == $id) | .dates.start' <<<"$trips"; }
stop() { jq -nc --arg day "$(day_of "$1")" '{date: $day, place: {name: "Smoke test stop", lat: 21.03, lng: 105.85}}'; }
dollars() { jq -nc --arg me "$ME" --arg day "$(day_of "$1")" '{description: "Smoke test", paidByUid: $me, date: $day, original: {amountMinor: 100, currency: "USD"}, rate: {numerator: 250, denominator: 1}, split: {method: "equal", parts: [{uid: $me}]}}'; }

sign_in "the crew viewer" +15555550105
trips="$(want "the viewer's trips" 200 "$(call GET /v1/trips)")"
check "the viewer views all three test trips" '[.trips[] | select(.id | startswith("dev-test-")) | .role] == ["viewer", "viewer", "viewer"]' "$trips"
for plan in free plus pass; do want "the viewer cannot add a stop on $plan" 403 "$(call POST "/v1/trips/dev-test-$plan/stops" "$(stop "$plan")")" >/dev/null; done
want "the viewer reads the plan" 200 "$(call GET /v1/trips/dev-test-free/stops)" >/dev/null
allowed free multiCurrency false
allowed plus multiCurrency true
allowed pass multiCurrency true
allowed plus darkMode false

sign_in "the crew editor" +15555550104
for plan in free plus pass; do
  id="$(want "the editor adds a stop on $plan" 201 "$(call POST "/v1/trips/dev-test-$plan/stops" "$(stop "$plan")")" | jq -r .id)"
  want "and takes it off" 204 "$(call DELETE "/v1/trips/dev-test-$plan/stops/$id")" >/dev/null
done
want "the editor cannot make an invite" 403 "$(call POST /v1/trips/dev-test-free/invites '{}')" >/dev/null
check "dollars need Plus on the Free trip" '.code == "limit_reached" and .feature == "multiCurrency"' \
  "$(want "the editor cannot add dollars on free" 403 "$(call POST /v1/trips/dev-test-free/expenses "$(dollars free)")")"
for plan in plus pass; do
  id="$(want "the editor adds dollars on $plan" 201 "$(call POST "/v1/trips/dev-test-$plan/expenses" "$(dollars "$plan")")" | jq -r .id)"
  want "and takes them off" 204 "$(call DELETE "/v1/trips/dev-test-$plan/expenses/$id")" >/dev/null
done

owner() { # plan number whether dark mode is open
  sign_in "the owner on $1" "$2"
  check "  dark mode is $3 for them" ".features.darkMode.allowed == $3" "$(want "  their own plan" 200 "$(call GET /v1/me/entitlements)")"
  check "  they own dev-test-$1" '.role == "owner"' "$(want "  their trip" 200 "$(call GET "/v1/trips/dev-test-$1")")"
}
owner free +15555550101 false
owner plus +15555550102 true

# A forwarded email waits for its owner to check it. It stays there, so that
# whoever views the app as this person has one to try.
trips="$(want "their trips" 200 "$(call GET /v1/trips)")"
box="$(want "the owner's mail address" 200 "$(call GET /v1/me/booking-mail)")"
for old in $(jq -r '.mails[].id' <<<"$box"); do want "an old email goes" 204 "$(call DELETE "/v1/me/booking-mail/$old")" >/dev/null; done
name="$(jq -r .name <<<"$box")"
python3 "$(dirname "$0")/smoke-mail.py" "$(day_of plus)" >/tmp/smoke-mail.eml
mail() { curl -sS --max-time 60 -w '\n%{http_code}' -X POST "$API/v1/dev/booking-mail?to=$1" -H 'Content-Type: message/rfc822' --data-binary @/tmp/smoke-mail.eml; }
on_trip() { want "  the trip's bookings" 200 "$(call GET /v1/trips/dev-test-plus/bookings)" | jq '.bookings | length'; }
before="$(on_trip)"
want "nobody has a made up address" 404 "$(mail aaaaaaaaaaaa)" >/dev/null
want "an email with a PDF arrives" 204 "$(mail "$name")" >/dev/null
box="$(want "it waits to be checked" 200 "$(call GET /v1/me/booking-mail)")"
jq -r '.mails[0] | "  from \(.from)", (.candidates[] | "  \(.booking.kind): \(.booking.title), \(.booking.provider // "?"), \(.booking.startsAt // "no time"), \(.booking.price // {} | "\(.amountMinor) \(.currency)"), sure \(.confidence)")' <<<"$box"
check "  the stay from its words and the flight from its PDF, and nothing it tried to order" \
  '.mails[0].candidates | ([.[].booking.kind] | sort) == ["flight", "stay"] and all(.booking.title | test("hacked"; "i") | not)' "$box"
check "  nothing joined the trip" ". == $before" "$(on_trip)"
owner pass +15555550103 false
echo "every test person can do what they should, and no more"
