#!/usr/bin/env bash
# Run this on a Mac. It joins the Apple Silicon build and the Intel build into ONE app
# that runs on both kinds of Mac, then signs it for local use.
# Usage: desktop/make-universal.sh "<arm64>/Tax Return Desk.app" "<x64>/Tax Return Desk.app" "<output>/Tax Return Desk.app"
set -euo pipefail
[ $# -eq 3 ] || { echo "Usage: $0 <arm64 app> <x64 app> <output app>"; exit 1; }
abs() { echo "$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; }
ARM="$(abs "$1")"; X64="$(abs "$2")"; mkdir -p "$(dirname "$3")"; OUT="$(abs "$3")"
[ -d "$ARM" ] && [ -d "$X64" ] || { echo "Both input apps must exist."; exit 1; }

rm -rf "$OUT"
ditto "$ARM" "$OUT" # start from the Apple Silicon app, keeping its links and layout

# 1. Every program file gets both versions stitched together.
joined=0
while IFS= read -r -d '' f; do
  if file -b "$ARM/$f" | grep -q '^Mach-O'; then
    [ -f "$X64/$f" ] || { echo "Missing from the Intel build: $f"; exit 1; }
    lipo -create "$ARM/$f" "$X64/$f" -output "$OUT/$f"
    joined=$((joined + 1))
  fi
done < <(cd "$ARM" && find . -type f -print0)

# 2. Files that only the Intel build has (its start-up snapshot) are copied across.
added=0
while IFS= read -r -d '' f; do
  if [ ! -e "$ARM/$f" ]; then mkdir -p "$(dirname "$OUT/$f")"; ditto "$X64/$f" "$OUT/$f"; added=$((added + 1)); echo "Added Intel-only file: $f"; fi
done < <(cd "$X64" && find . -type f -print0)

# 3. Anything else that differs between the two builds is listed, so nothing is missed silently.
while IFS= read -r -d '' f; do
  if [ -f "$X64/$f" ] && ! file -b "$ARM/$f" | grep -q '^Mach-O' && ! cmp -s "$ARM/$f" "$X64/$f"; then echo "Note: differs between builds (Apple Silicon copy kept): $f"; fi
done < <(cd "$ARM" && find . -type f -print0)

# 4. Sign for local use. Joining the files breaks the old signatures.
xattr -cr "$OUT"
codesign --force --deep --sign - "$OUT" >/dev/null 2>&1
codesign --verify --deep --strict "$OUT"

MAIN="$OUT/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$OUT/Contents/Info.plist")"
echo "Joined $joined program files, added $added Intel-only files."
echo "Runs on: $(lipo -archs "$MAIN")"
echo "Built: $OUT"
