#!/usr/bin/env bash
# Put drawn offline maps in the dev media bucket (VOY-64). Used by the
# "Offline maps (dev)" workflow: store-offline-maps-dev.sh DIR
#
# The workflow's own account cannot write to the bucket, so the maps travel in an
# image and a Cloud Run job with the API's account stores them, like the places import.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-voyagami-dev-512208}"
REGION="${REGION:-asia-south1}"
REPOSITORY="${REPOSITORY:-voyagami}"
JOB="${JOB:-offline-maps}"

packs="$1"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
registry="${REGION}-docker.pkg.dev"
image="${registry}/${PROJECT_ID}/${REPOSITORY}/api:maps-$(git -C "$root" rev-parse --short=12 HEAD)"

gcloud auth configure-docker "$registry" --quiet >/dev/null
docker build --platform linux/amd64 -t maps-base "$root/services/api"
printf 'FROM maps-base\nCOPY *.pack /packs/\n' | docker build --platform linux/amd64 -t "$image" -f - "$packs"
docker push "$image"

gcloud run jobs deploy "$JOB" \
  --project "$PROJECT_ID" --region "$REGION" --image "$image" \
  --service-account "api-runtime@${PROJECT_ID}.iam.gserviceaccount.com" \
  --command /places-import --args=--packs,/packs \
  --set-env-vars "MEDIA_BUCKET=${PROJECT_ID}-media" \
  --memory 1Gi --max-retries 0 --task-timeout 30m --quiet
gcloud run jobs execute "$JOB" --project "$PROJECT_ID" --region "$REGION" --wait
