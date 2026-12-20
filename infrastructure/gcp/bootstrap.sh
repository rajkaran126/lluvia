#!/usr/bin/env bash
# One-time setup of a LLUVIA environment in Google Cloud (run by a project owner, once per environment).
# Creates: APIs, Artifact Registry, least-privilege service accounts, empty secrets (names only),
# and keyless GitHub Actions deploys (Workload Identity Federation) restricted to one repository.
#
#   export LLUVIA_PROJECT=… LLUVIA_ENV=staging LLUVIA_GITHUB_REPO=owner/name
#   bash infrastructure/gcp/bootstrap.sh
set -euo pipefail
# shellcheck source=infrastructure/gcp/config.sh
source "$(dirname "$0")/config.sh"
: "${LLUVIA_GITHUB_REPO:?Set LLUVIA_GITHUB_REPO=owner/name for keyless deploys}"

gcloud config set project "$PROJECT" >/dev/null
echo "Enabling APIs…"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com iamcredentials.googleapis.com \
  monitoring.googleapis.com logging.googleapis.com billingbudgets.googleapis.com sts.googleapis.com

gcloud artifacts repositories describe "$REPO" --location "$REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "$REPO" --repository-format docker --location "$REGION" \
    --description "LLUVIA container images"

make_sa() {
  local id="$1" display="$2"
  gcloud iam service-accounts describe "${id}@${PROJECT}.iam.gserviceaccount.com" >/dev/null 2>&1 || \
    gcloud iam service-accounts create "$id" --display-name "$display"
}
make_sa "lluvia-api-${ENV}" "LLUVIA API (${ENV})"
make_sa "lluvia-worker-${ENV}" "LLUVIA worker (${ENV})"
make_sa "lluvia-scheduler-${ENV}" "LLUVIA scheduler (${ENV})"
make_sa "lluvia-deployer" "LLUVIA GitHub deployer"

echo "Creating secret names (no values)…"
for s in "${SECRETS[@]}"; do
  name="$(secret_name "$s")"
  gcloud secrets describe "$name" >/dev/null 2>&1 || \
    gcloud secrets create "$name" --replication-policy automatic --labels "app=lluvia,env=${ENV}"
done
for f in "${SECRET_FILES[@]}"; do
  gcloud secrets describe "${ENV}-${f}" >/dev/null 2>&1 || \
    gcloud secrets create "${ENV}-${f}" --replication-policy automatic --labels "app=lluvia,env=${ENV}"
done

echo "Granting least privilege…"
# Runtime identities may read only this environment's secrets.
for s in "${SECRETS[@]}"; do
  for sa in "$SA_API" "$SA_WORKER"; do
    gcloud secrets add-iam-policy-binding "$(secret_name "$s")" --member "serviceAccount:${sa}" \
      --role roles/secretmanager.secretAccessor >/dev/null
  done
done
for f in "${SECRET_FILES[@]}"; do
  for sa in "$SA_API" "$SA_WORKER"; do
    gcloud secrets add-iam-policy-binding "${ENV}-${f}" --member "serviceAccount:${sa}" \
      --role roles/secretmanager.secretAccessor >/dev/null
  done
done
# Logs and metrics.
for sa in "$SA_API" "$SA_WORKER"; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:${sa}" --role roles/logging.logWriter --condition None >/dev/null
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:${sa}" --role roles/monitoring.metricWriter --condition None >/dev/null
done
# The scheduler may only start jobs.
gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:${SA_SCHEDULER}" \
  --role roles/run.invoker --condition None >/dev/null
# The deployer builds images and deploys services/jobs that run as the runtime identities.
for role in roles/run.admin roles/artifactregistry.writer roles/cloudbuild.builds.editor roles/secretmanager.viewer \
            roles/cloudscheduler.admin roles/storage.admin; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:${SA_DEPLOYER}" --role "$role" --condition None >/dev/null
done
for sa in "$SA_API" "$SA_WORKER" "$SA_SCHEDULER"; do
  gcloud iam service-accounts add-iam-policy-binding "$sa" --member "serviceAccount:${SA_DEPLOYER}" \
    --role roles/iam.serviceAccountUser >/dev/null
done

echo "Keyless GitHub deploys (no JSON keys)…"
POOL="github"
PROVIDER="lluvia-repo"
gcloud iam workload-identity-pools describe "$POOL" --location global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create "$POOL" --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool "$POOL" --location global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --workload-identity-pool "$POOL" --location global \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.environment=assertion.environment" \
    --attribute-condition "assertion.repository == '${LLUVIA_GITHUB_REPO}'"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format 'value(projectNumber)')"
gcloud iam service-accounts add-iam-policy-binding "$SA_DEPLOYER" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${LLUVIA_GITHUB_REPO}" >/dev/null

cat <<MSG

Done. Next:
 1. Add secret values (only the providers you use), e.g.
      printf '%s' "\$VALUE" | gcloud secrets versions add $(secret_name MEDIA_SIGNING_SECRET) --data-file=-
    Required: DATABASE_URL, SUPABASE_URL (or SUPABASE_JWT_SECRET), SUPABASE_SERVICE_ROLE_KEY,
              MEDIA_SIGNING_SECRET, LINK_SIGNING_SECRET (32+ random characters each).
 2. In GitHub → Settings → Environments → "${ENV}", add variables:
      GCP_PROJECT=${PROJECT}  GCP_REGION=${REGION}
      GCP_WIF_PROVIDER=projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}
      GCP_DEPLOYER_SA=${SA_DEPLOYER}
    and the secret SUPABASE_DB_URL (for migrations). Require reviewers on "production".
 3. Run budget.sh and monitoring.sh for this environment.
MSG
