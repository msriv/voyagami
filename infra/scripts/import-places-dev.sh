#!/usr/bin/env bash
# Fill the dev places catalogue and the Explore photos (VOY-177 to VOY-179).
# Used by the "Import places (dev)" workflow. Pass city IDs from
# services/api/internal/cities, nothing for every city, or "--due 4" for up to 4
# cities that were not imported for a month.
#
# Needs: docker, gcloud signed in with access to the dev project. It pushes an
# image, points the places-import Cloud Run job at it and waits for one run.
# Safe to run again: places keep their IDs and photos are downloaded once.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-voyagami-dev-512208}"
REGION="${REGION:-asia-south1}"
REPOSITORY="${REPOSITORY:-voyagami}"
SERVICE="${SERVICE:-voyagami-api}"
JOB="${JOB:-places-import}"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
registry="${REGION}-docker.pkg.dev"
image="${registry}/${PROJECT_ID}/${REPOSITORY}/api:import-$(git -C "$root" rev-parse --short=12 HEAD)"
url="$(gcloud run services describe "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --format 'value(status.url)')"

gcloud auth configure-docker "$registry" --quiet >/dev/null
docker build --platform linux/amd64 -t "$image" "$root/services/api"
docker push "$image"

# A run whose workflow was cancelled keeps going on its own; two at once would
# only slow each other down.
gcloud run jobs executions list --job "$JOB" --project "$PROJECT_ID" --region "$REGION" \
  --filter 'status.runningCount>0' --format 'value(metadata.name)' 2>/dev/null |
  while read -r running; do
    gcloud run jobs executions cancel "$running" --project "$PROJECT_ID" --region "$REGION" --quiet
  done

args="$(IFS=,; echo "$*")"
gcloud run jobs deploy "$JOB" \
  --project "$PROJECT_ID" --region "$REGION" --image "$image" \
  --service-account "api-runtime@${PROJECT_ID}.iam.gserviceaccount.com" \
  --command /places-import --args="$args" \
  --set-env-vars "GCP_PROJECT=${PROJECT_ID},MEDIA_BUCKET=${PROJECT_ID}-media,PHOTO_BASE_URL=${url},VERTEX_LOCATION=${VERTEX_LOCATION:-global}" \
  --memory 1Gi --max-retries 0 --task-timeout 120m --quiet

status=0
execution="$(gcloud run jobs execute "$JOB" --project "$PROJECT_ID" --region "$REGION" --wait --format 'value(metadata.name)')" || status=$?
if [ -z "$execution" ]; then # a failed run prints no name
  execution="$(gcloud run jobs executions list --job "$JOB" --project "$PROJECT_ID" --region "$REGION" --limit 1 --format 'value(metadata.name)')"
fi
sleep 10 # logs arrive a little after the run ends
echo "== ${execution}"
gcloud logging read "resource.type=cloud_run_job AND labels.\"run.googleapis.com/execution_name\"=\"${execution}\"" \
  --project "$PROJECT_ID" --order asc --limit 2000 --format 'value(jsonPayload,textPayload)'
exit "$status"
