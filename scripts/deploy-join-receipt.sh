#!/bin/sh
# Builds Join Receipt and deploys only the built static files to the Vercel project
# "join-receipt", with the headers from the root vercel.json. Same pattern as
# deploy-privacydiff.sh: uploading built files keeps local-only folders off Vercel.
# Production deploy: run only with Joel's approval in the current conversation.
set -eu
cd "$(dirname "$0")/.."
npm run build -w join-receipt
STAGE=.vercel-stage/join-receipt
mkdir -p "$STAGE"
find "$STAGE" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
cp -R packages/join-receipt/dist/. "$STAGE"/
node -e 'const c=require("./vercel.json");require("fs").writeFileSync(process.argv[1],JSON.stringify({framework:null,installCommand:"",buildCommand:"",outputDirectory:".",headers:c.headers},null,2))' "$STAGE"/vercel.json
cd "$STAGE"
[ -d .vercel ] || vercel link --yes --project join-receipt
vercel deploy --prod --yes
