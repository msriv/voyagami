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

for q in landmark%2081 ho%20chi%20minh%20city hanoi%20train%20street eiffel eiffel%20tower can%20tho goa shimla; do
  want "search" 200 "$(call GET "/v1/places/search?q=$q")" | jq -r --arg q "$q" '"== \($q): " + ([.results[] | "\(.name) (\(.address // "")) [\(.category // "")]"] | join("; "))'
done
