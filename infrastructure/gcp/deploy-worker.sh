#!/usr/bin/env bash
# Deploy the worker as Cloud Run jobs (same image as the API) and schedule them with Cloud Scheduler.
# Each schedule runs a group of jobs once (`python -m app.worker --job a,b,c`); the work is idempotent, so a
# retried or overlapping run can't send anything twice (deliveries are deduplicated in the database).
#   bash infrastructure/gcp/deploy-worker.sh <git-sha>
set -euo pipefail
# shellcheck source=infrastructure/gcp/config.sh
source "$(dirname "$0")/config.sh"
SHA="${1:?usage: deploy-worker.sh <git-sha>}"
: "${PUBLIC_WEB_URL:?}" "${PUBLIC_API_URL:?}"
IMAGE="${IMAGE_BASE}:${SHA}"
SECRET_FLAGS="$(secret_flags)"

# name | cron | jobs | timeout
SCHEDULES=(
  "frequent|*/2 * * * *|flow_dispatch,notify_unlocks,render_videos|540s"
  "quarter-hourly|*/15 * * * *|reconcile_occasion_reminders,index_for_search,billing_lifecycle,expire_muse_proposals|840s"
  "hourly|7 * * * *|prune_rate_limits|300s"
  "daily|23 3 * * *|prune_flow_records,purge_orphan_card_images,purge_deleted_circle_records,purge_deleted_journal_records,purge_orphan_celebration_images,prune_operations|1800s"
)

for g in "${SCHEDULES[@]}"; do
  IFS='|' read -r name cron jobs timeout <<<"$g"
  job="${WORKER_JOB_PREFIX}-${name}"
  gcloud run jobs deploy "$job" --image "$IMAGE" --region "$REGION" --project "$PROJECT" \
    --service-account "$SA_WORKER" --command python --args="^|^-m|app.worker|--job|${jobs}" \
    --cpu 1 --memory 1Gi --task-timeout "$timeout" --max-retries 0 --parallelism 1 --tasks 1 \
    --set-env-vars "$(common_env)" \
    ${SECRET_FLAGS:+--set-secrets "$SECRET_FLAGS"}
  uri="https://run.googleapis.com/v2/projects/${PROJECT}/locations/${REGION}/jobs/${job}:run"
  if gcloud scheduler jobs describe "$job" --location "$REGION" --project "$PROJECT" >/dev/null 2>&1; then
    verb=update
  else
    verb=create
  fi
  gcloud scheduler jobs "$verb" http "$job" --location "$REGION" --project "$PROJECT" --schedule "$cron" \
    --time-zone "Etc/UTC" --uri "$uri" --http-method POST --oauth-service-account-email "$SA_SCHEDULER" \
    --attempt-deadline 60s
done
echo "Worker jobs deployed and scheduled."
