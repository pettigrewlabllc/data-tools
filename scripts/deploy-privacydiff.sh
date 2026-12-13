#!/bin/sh
# Builds PrivacyDiff and deploys only the built static files to the Vercel
# project "privacydiff". Uploading built files (not the repo) keeps local-only
# folders such as .jev/ (model weights) off Vercel. Production deploy: run only
# with Joel's approval in the current conversation.
set -eu
cd "$(dirname "$0")/.."
npm run build -w privacydiff
STAGE=.vercel-stage/privacydiff
mkdir -p "$STAGE"
find "$STAGE" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
cp -R packages/privacydiff/dist/. "$STAGE"/
cp packages/privacydiff/deploy/vercel.json "$STAGE"/vercel.json
cd "$STAGE"
[ -d .vercel ] || vercel link --yes --project privacydiff
vercel deploy --prod --yes
