#!/bin/sh
# Fallback only: the Vercel project "privacydiff" deploys itself from main
# (root directory packages/privacydiff, config in packages/privacydiff/vercel.json).
# This builds locally and uploads only the built files, with the same headers.
# Production deploy: run only with Joel's approval in the current conversation.
set -eu
cd "$(dirname "$0")/.."
npm run build -w privacydiff
STAGE=.vercel-stage/privacydiff
mkdir -p "$STAGE"
find "$STAGE" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
cp -R packages/privacydiff/dist/. "$STAGE"/
node -e 'const c=require("./packages/privacydiff/vercel.json");require("fs").writeFileSync(process.argv[1],JSON.stringify({framework:null,headers:c.headers},null,2))' "$STAGE"/vercel.json
cd "$STAGE"
[ -d .vercel ] || vercel link --yes --project privacydiff
vercel deploy --prod --yes
