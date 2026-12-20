#!/usr/bin/env bash
# Send all API traffic back to an earlier revision (instant; no rebuild). Lists revisions when none is given.
#   bash infrastructure/gcp/rollback.sh [revision-name]
# Worker jobs: redeploy an earlier image with deploy-worker.sh <older-sha>.
# Database: migrations are forward-only — see docs/deployment/README.md "Rolling back".
set -euo pipefail
# shellcheck source=infrastructure/gcp/config.sh
source "$(dirname "$0")/config.sh"
if [ $# -eq 0 ]; then
  gcloud run revisions list --service "$API_SERVICE" --region "$REGION" --project "$PROJECT" --limit 10
  echo "Run again with the revision name to roll back to."
  exit 0
fi
gcloud run services update-traffic "$API_SERVICE" --to-revisions "$1=100" --region "$REGION" --project "$PROJECT"
echo "All traffic now goes to $1."
