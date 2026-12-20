#!/usr/bin/env bash
# shellcheck disable=SC2034  # variables here are used by the scripts that source this file
# Shared settings for the LLUVIA Google Cloud scripts. Source it; don't run it.
#   export LLUVIA_PROJECT=my-gcp-project LLUVIA_ENV=staging   # or production
# Optional: LLUVIA_REGION (default asia-south1, Mumbai), LLUVIA_GITHUB_REPO (owner/name, for keyless deploys).
set -euo pipefail

: "${LLUVIA_PROJECT:?Set LLUVIA_PROJECT to the Google Cloud project id}"
: "${LLUVIA_ENV:?Set LLUVIA_ENV to staging or production}"
case "$LLUVIA_ENV" in staging|production) ;; *) echo "LLUVIA_ENV must be staging or production" >&2; exit 1 ;; esac

REGION="${LLUVIA_REGION:-asia-south1}"
PROJECT="$LLUVIA_PROJECT"
ENV="$LLUVIA_ENV"
REPO="lluvia"                                   # Artifact Registry repository
IMAGE_BASE="${REGION}-docker.pkg.dev/${PROJECT}/${REPO}/api"
API_SERVICE="lluvia-api-${ENV}"
WORKER_JOB_PREFIX="lluvia-worker-${ENV}"
SA_API="lluvia-api-${ENV}@${PROJECT}.iam.gserviceaccount.com"
SA_WORKER="lluvia-worker-${ENV}@${PROJECT}.iam.gserviceaccount.com"
SA_SCHEDULER="lluvia-scheduler-${ENV}@${PROJECT}.iam.gserviceaccount.com"
SA_DEPLOYER="lluvia-deployer@${PROJECT}.iam.gserviceaccount.com"

# Secrets live in Secret Manager as "<env>-<name>" and are mounted as environment variables of the same name
# (upper case). Only names are listed here — values are added by a person with `gcloud secrets versions add`.
SECRETS=(
  DATABASE_URL SUPABASE_URL SUPABASE_JWT_SECRET SUPABASE_SERVICE_ROLE_KEY
  MEDIA_SIGNING_SECRET LINK_SIGNING_SECRET FLOW_TICK_SECRET METRICS_TOKEN
  GEMINI_API_KEY GROQ_API_KEY GOOGLE_TTS_API_KEY
  RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET
  GOOGLE_PLAY_RTDN_TOKEN
  RESEND_API_KEY RESEND_WEBHOOK_SECRET
  WHATSAPP_ACCESS_TOKEN WHATSAPP_APP_SECRET WHATSAPP_VERIFY_TOKEN
  EXPO_ACCESS_TOKEN
)
# Files (mounted read-only into the container).
SECRET_FILES=(google-play-service-account apple-root-ca-g3)

secret_name() { echo "${ENV}-$(echo "$1" | tr '[:upper:]_' '[:lower:]-')"; }

# True when the secret has an enabled version (output captured, not piped, so pipefail can't misreport it).
has_value() {
  local out
  out="$(gcloud secrets versions list "$1" --project "$PROJECT" --filter="state=ENABLED" --limit=1 \
           --format="value(name)" 2>/dev/null || true)"
  [ -n "$out" ]
}

# Only secrets that have at least one version are mounted, so an unconfigured provider stays "not configured".
secret_flags() {
  local flags="" name
  for s in "${SECRETS[@]}"; do
    name="$(secret_name "$s")"
    if has_value "$name"; then
      flags+="${s}=${name}:latest,"
    fi
  done
  for f in "${SECRET_FILES[@]}"; do
    name="${ENV}-${f}"
    if has_value "$name"; then
      flags+="/secrets/${f}/value=${name}:latest,"
    fi
  done
  echo "${flags%,}"
}

# Environment variables shared by the API and the worker. Uses "@" as the list delimiter (gcloud's ^@^ syntax)
# because values such as CORS_ORIGINS contain commas.
common_env() {
  # Cloud Run's front end appends the caller's address to X-Forwarded-For: trust exactly that one hop.
  local vars="APP_ENV=${ENV}@PUBLIC_WEB_URL=${PUBLIC_WEB_URL}@PUBLIC_API_URL=${PUBLIC_API_URL}@LOG_FORMAT=json@FORWARDED_HOPS=${FORWARDED_HOPS:-1}"
  vars+="@PUSH_ENABLED=${PUSH_ENABLED:-false}@GOOGLE_PLAY_PACKAGE_NAME=${GOOGLE_PLAY_PACKAGE_NAME:-}@APPLE_BUNDLE_ID=${APPLE_BUNDLE_ID:-}"
  vars+="@EMAIL_FROM=${EMAIL_FROM:-LLUVIA <greetings@lluvia.example>}"
  [ -n "${CORS_ORIGINS:-}" ] && vars+="@CORS_ORIGINS=${CORS_ORIGINS}"
  # File-based credentials are pointed to only when their secret exists (otherwise the provider stays "not configured").
  local f
  for f in "${SECRET_FILES[@]}"; do
    if has_value "${ENV}-${f}"; then
      case "$f" in
        google-play-service-account) vars+="@GOOGLE_PLAY_SERVICE_ACCOUNT_FILE=/secrets/${f}/value" ;;
        apple-root-ca-g3) vars+="@APPLE_ROOT_CA_FILE=/secrets/${f}/value" ;;
      esac
    fi
  done
  echo "^@^${vars}"
}
