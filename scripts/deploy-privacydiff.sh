#!/bin/sh
# Deploys PrivacyDiff to the Vercel project "privacydiff". packages/privacydiff/vercel.json
# is ready for git deploys, but Vercel's GitHub app can't see this repo yet, so for now
# this script is how it ships: build locally, upload only the built files, same headers.
# Production deploy: run only with Joel's approval in the current conversation.
set -eu
cd "$(dirname "$0")/.."
npm run build -w privacydiff
STAGE=.vercel-stage/privacydiff
mkdir -p "$STAGE"
find "$STAGE" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
cp -R packages/privacydiff/dist/. "$STAGE"/
node -e 'const c=require("./packages/privacydiff/vercel.json");require("fs").writeFileSync(process.argv[1],JSON.stringify({framework:null,installCommand:"",buildCommand:"",outputDirectory:".",headers:c.headers},null,2))' "$STAGE"/vercel.json
cd "$STAGE"
[ -d .vercel ] || vercel link --yes --project privacydiff
vercel deploy --prod --yes
