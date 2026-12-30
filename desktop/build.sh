#!/usr/bin/env bash
# Builds "Tax Return Desk.app" twice: once for Apple Silicon Macs (arm64) and once for Intel Macs (x64).
# Run from anywhere: desktop/build.sh. To join the two into one app for both, see make-universal.sh.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
VERSION="${VERSION:-1.0.0}"

(cd "$ROOT" && npm run build)
[ -d node_modules ] || npm install --no-audit --no-fund

rm -rf stage out
mkdir -p stage/server
cp -R "$ROOT/dist" stage/dist
cp -R "$ROOT/server/forms" stage/server/forms
cp main.cjs stage/main.cjs
cat > stage/package.json <<JSON
{ "name": "tax-return-desk", "productName": "Tax Return Desk", "version": "$VERSION", "main": "main.cjs", "private": true }
JSON
node fonts.mjs stage/dist/public

npx electron-packager stage "Tax Return Desk" --platform=darwin --arch=arm64,x64 \
  --icon=icon.icns --app-bundle-id=app.taxreturndesk.mac --app-category-type=public.app-category.finance \
  --app-version="$VERSION" --no-asar --out=out --overwrite \
  --app-copyright="Estimates only. HMRC's own calculation is the final figure."
echo "Built: $(pwd)/out/Tax Return Desk-darwin-arm64/Tax Return Desk.app (Apple Silicon)"
echo "Built: $(pwd)/out/Tax Return Desk-darwin-x64/Tax Return Desk.app (Intel)"
echo "On a Mac, join them: desktop/make-universal.sh <arm64 app> <x64 app> <output app>"
