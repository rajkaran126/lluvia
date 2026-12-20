#!/usr/bin/env bash
# Uptime check and alerts for one environment:
#  * the API health endpoint answers (uptime check, alert after 2 failed minutes)
#  * server errors (5xx) from the API
#  * the worker has stopped finishing jobs (no "job finished" log lines for 30 minutes)
#   LLUVIA_ALERT_EMAIL=ops@example.com PUBLIC_API_URL=https://api.example.com bash infrastructure/gcp/monitoring.sh
set -euo pipefail
# shellcheck source=infrastructure/gcp/config.sh
source "$(dirname "$0")/config.sh"
: "${LLUVIA_ALERT_EMAIL:?}" "${PUBLIC_API_URL:?}"
HOST="$(echo "$PUBLIC_API_URL" | sed -E 's#^https?://##; s#/.*$##')"

CHANNEL="$(gcloud beta monitoring channels create --display-name "LLUVIA ${ENV} on-call" --type email \
  --channel-labels "email_address=${LLUVIA_ALERT_EMAIL}" --format 'value(name)' --project "$PROJECT")"

gcloud monitoring uptime create "lluvia-api-${ENV}" --resource-type uptime-url \
  --resource-labels "host=${HOST},project_id=${PROJECT}" --path /api/v1/health --protocol https \
  --period 1 --timeout 10 --project "$PROJECT" || echo "(uptime check exists)"

gcloud logging metrics create "lluvia_${ENV}_worker_job_finished" --project "$PROJECT" \
  --description "LLUVIA worker jobs that finished" \
  --log-filter "resource.type=\"cloud_run_job\" AND resource.labels.job_name=~\"^${WORKER_JOB_PREFIX}\" AND jsonPayload.message=\"job finished\"" \
  || echo "(metric exists)"
gcloud logging metrics create "lluvia_${ENV}_api_5xx" --project "$PROJECT" \
  --description "LLUVIA API responses with status 5xx" \
  --log-filter "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${API_SERVICE}\" AND jsonPayload.logger=\"lluvia.access\" AND jsonPayload.status>=500" \
  || echo "(metric exists)"

TMP="$(mktemp -d)"
cat >"$TMP/uptime.json" <<JSON
{"displayName": "LLUVIA ${ENV}: API down", "combiner": "OR", "notificationChannels": ["${CHANNEL}"],
 "conditions": [{"displayName": "Uptime check failing",
   "conditionThreshold": {"filter": "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND resource.label.host=\"${HOST}\"",
     "aggregations": [{"alignmentPeriod": "60s", "perSeriesAligner": "ALIGN_NEXT_OLDER", "crossSeriesReducer": "REDUCE_COUNT_FALSE", "groupByFields": ["resource.label.host"]}],
     "comparison": "COMPARISON_GT", "thresholdValue": 1, "duration": "120s"}}]}
JSON
cat >"$TMP/worker.json" <<JSON
{"displayName": "LLUVIA ${ENV}: worker stopped", "combiner": "OR", "notificationChannels": ["${CHANNEL}"],
 "documentation": {"content": "No worker job has finished for 30 minutes, so reminders and deliveries aren't going out. See docs/operations/runbook.md."},
 "conditions": [{"displayName": "No finished jobs",
   "conditionAbsent": {"filter": "metric.type=\"logging.googleapis.com/user/lluvia_${ENV}_worker_job_finished\" AND resource.type=\"cloud_run_job\"",
     "aggregations": [{"alignmentPeriod": "300s", "perSeriesAligner": "ALIGN_SUM", "crossSeriesReducer": "REDUCE_SUM"}],
     "duration": "1800s"}}]}
JSON
cat >"$TMP/errors.json" <<JSON
{"displayName": "LLUVIA ${ENV}: API errors", "combiner": "OR", "notificationChannels": ["${CHANNEL}"],
 "conditions": [{"displayName": "More than 20 server errors in 5 minutes",
   "conditionThreshold": {"filter": "metric.type=\"logging.googleapis.com/user/lluvia_${ENV}_api_5xx\" AND resource.type=\"cloud_run_revision\"",
     "aggregations": [{"alignmentPeriod": "300s", "perSeriesAligner": "ALIGN_SUM", "crossSeriesReducer": "REDUCE_SUM"}],
     "comparison": "COMPARISON_GT", "thresholdValue": 20, "duration": "0s"}}]}
JSON
for p in uptime worker errors; do
  gcloud alpha monitoring policies create --policy-from-file "$TMP/$p.json" --project "$PROJECT"
done
rm -rf "$TMP"
echo "Monitoring configured for ${ENV}."
