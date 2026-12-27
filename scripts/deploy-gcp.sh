#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${1:-minimal-bookmarks-app-4821}"
BILLING_ACCOUNT_ID="${2:-${BILLING_ACCOUNT_ID:-}}"
REGION="${REGION:-us-central1}"
SERVICE_NAME="${SERVICE_NAME:-minimal-bookmarks}"

if ! command -v gcloud >/dev/null 2>&1; then
  echo "Error: gcloud CLI is not installed. Install it via: brew install --cask gcloud-cli" >&2
  exit 1
fi

# Verify gcloud login
ACTIVE_ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null || true)"
if [[ -z "$ACTIVE_ACCOUNT" ]]; then
  echo "Error: No active gcloud account. Run: gcloud auth login" >&2
  exit 1
fi
echo "Using gcloud account: $ACTIVE_ACCOUNT"

# Resolve billing account automatically if not provided
if [[ -z "$BILLING_ACCOUNT_ID" ]]; then
  BILLING_LIST="$(gcloud billing accounts list --filter='open=true' --format='value(ACCOUNT_ID)' 2>/dev/null || true)"
  COUNT="$(echo "$BILLING_LIST" | sed '/^$/d' | wc -l | tr -d ' ')"
  if [[ "$COUNT" == "1" ]]; then
    BILLING_ACCOUNT_ID="$(echo "$BILLING_LIST" | sed '/^$/d' | head -n 1)"
    echo "Auto-selected open billing account: $BILLING_ACCOUNT_ID"
  else
    echo "Available billing accounts:"
    gcloud billing accounts list || true
    echo "Error: Please pass BILLING_ACCOUNT_ID as the 2nd argument: ./scripts/deploy-gcp.sh $PROJECT_ID <BILLING_ACCOUNT_ID>" >&2
    exit 1
  fi
fi

# 1. Create project if it doesn't exist
if ! gcloud projects describe "$PROJECT_ID" >/dev/null 2>&1; then
  echo "Creating project $PROJECT_ID..."
  gcloud projects create "$PROJECT_ID" --name="Minimal Bookmarks" --quiet
else
  echo "Project $PROJECT_ID already exists, reusing."
fi

# 2. Set active project & write .firebaserc
gcloud config set project "$PROJECT_ID" --quiet
cat > .firebaserc <<EOF
{
  "projects": {
    "default": "$PROJECT_ID"
  }
}
EOF

# 3. Link billing account
echo "Linking billing account $BILLING_ACCOUNT_ID to $PROJECT_ID..."
gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT_ID" --quiet

# 4. Enable required APIs
echo "Enabling Cloud Run, Firestore, Firebase, and Cloud Build APIs..."
gcloud services enable \
  run.googleapis.com \
  firestore.googleapis.com \
  firebase.googleapis.com \
  identitytoolkit.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  --project="$PROJECT_ID" --quiet

# 5. Create native Firestore database if needed
if ! gcloud firestore databases describe --database="(default)" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "Creating Cloud Firestore (Native) database in $REGION..."
  gcloud firestore databases create --database="(default)" --location="$REGION" --type=firestore-native --project="$PROJECT_ID" --quiet
fi

# 6. Build frontend
npm install
npm run build

# 7. Deploy to Cloud Run
echo "Deploying $SERVICE_NAME to Cloud Run ($REGION)..."
gcloud run deploy "$SERVICE_NAME" \
  --source . \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --allow-unauthenticated \
  --set-env-vars="GOOGLE_CLOUD_PROJECT=$PROJECT_ID" \
  --quiet

SERVICE_URL="$(gcloud run services describe "$SERVICE_NAME" --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)')"
echo ""
echo "Deployed! Live URL: $SERVICE_URL"
echo "Next: If using Firebase Auth Google Sign-In, ensure Firebase Web Config env vars (FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, FIREBASE_APP_ID) are set and $SERVICE_URL is added to Firebase Auth Authorized Domains."
