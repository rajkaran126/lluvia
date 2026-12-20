#!/usr/bin/env bash
# Build the API/worker image, deploy the API with no traffic, smoke-test the new revision, then send traffic to it.
# If the smoke test fails, traffic stays on the previous revision.
#   bash infrastructure/gcp/deploy-api.sh <git-sha>   (PUBLIC_WEB_URL, PUBLIC_API_URL and CORS_ORIGINS in the environment)
set -euo pipefail
# shellcheck source=infrastructure/gcp/config.sh
source "$(dirname "$0")/config.sh"
SHA="${1:?usage: deploy-api.sh <git-sha>}"
: "${PUBLIC_WEB_URL:?}" "${PUBLIC_API_URL:?}" "${CORS_ORIGINS:?}"
IMAGE="${IMAGE_BASE}:${SHA}"
TAG="sha-${SHA:0:7}"

if ! gcloud artifacts docker images describe "$IMAGE" >/dev/null 2>&1; then
  gcloud builds submit apps/api --tag "$IMAGE" --project "$PROJECT" --region "$REGION"
fi

if [ "$ENV" = production ]; then MIN=1; MAX=20; else MIN=0; MAX=3; fi
SECRET_FLAGS="$(secret_flags)"
gcloud run deploy "$API_SERVICE" --image "$IMAGE" --region "$REGION" --project "$PROJECT" \
  --service-account "$SA_API" --allow-unauthenticated --no-traffic --tag "$TAG" \
  --cpu 1 --memory 1Gi --concurrency 40 --min-instances "$MIN" --max-instances "$MAX" --timeout 60 \
  --set-env-vars "$(common_env)" \
  ${SECRET_FLAGS:+--set-secrets "$SECRET_FLAGS"}

URL="$(gcloud run services describe "$API_SERVICE" --region "$REGION" --project "$PROJECT" \
  --format "value(status.traffic.filter(tag='${TAG}').url)" 2>/dev/null || true)"
if [ -z "$URL" ]; then
  URL="$(gcloud run services describe "$API_SERVICE" --region "$REGION" --project "$PROJECT" --format json \
    | python3 -c "import json,sys; t=[x for x in json.load(sys.stdin)['status']['traffic'] if x.get('tag')=='${TAG}']; print(t[0]['url'] if t else '')")"
fi
echo "Smoke-testing ${URL}…"
for _ in $(seq 1 20); do
  BODY="$(curl -fsS "${URL}/api/v1/health" 2>/dev/null || true)"
  if [[ "$BODY" == *'"database":"ok"'* ]]; then OK=1; break; fi
  sleep 3
done
if [ "${OK:-0}" != 1 ]; then
  echo "New revision failed its health check; traffic was NOT moved. Inspect: gcloud run services logs read ${API_SERVICE}" >&2
  exit 1
fi
gcloud run services update-traffic "$API_SERVICE" --to-tags "${TAG}=100" --region "$REGION" --project "$PROJECT"
echo "Deployed ${IMAGE} to ${API_SERVICE}."
