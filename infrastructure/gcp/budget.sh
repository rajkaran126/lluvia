#!/usr/bin/env bash
# Monthly budget with e-mail alerts to the billing account's admins at 50%, 90% and 100% (actual) and 100% (forecast).
#   LLUVIA_BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX LLUVIA_BUDGET_INR=5000 bash infrastructure/gcp/budget.sh
# A budget alerts; it does not cap spending. Provider quotas (AI, TTS, WhatsApp) are capped separately in each
# provider's console and by LLUVIA's own per-plan monthly meters.
set -euo pipefail
# shellcheck source=infrastructure/gcp/config.sh
source "$(dirname "$0")/config.sh"
: "${LLUVIA_BILLING_ACCOUNT:?}" "${LLUVIA_BUDGET_INR:?}"
gcloud billing budgets create --billing-account "$LLUVIA_BILLING_ACCOUNT" \
  --display-name "LLUVIA ${ENV} monthly" --budget-amount "${LLUVIA_BUDGET_INR}INR" \
  --filter-projects "projects/${PROJECT}" \
  --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0 \
  --threshold-rule percent=1.0,basis=forecasted-spend
