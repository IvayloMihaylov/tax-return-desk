#!/usr/bin/env bash
# Builds the version of Tax Return Desk that runs from a plain web folder with PHP (a NAS).
# Run from anywhere: nas/build.sh. The result is nas/out/taxdesk: copy that folder into the web share.
# When updating a copy that is already in use, replace everything except data/ and config.php.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
OUT="$ROOT/nas/out/taxdesk"

rm -rf "$ROOT/nas/out"
(cd "$ROOT" && VITE_BACKEND=php npx vite build --outDir "$OUT" --emptyOutDir)

# The blank HMRC forms: the browser fills them in itself.
mkdir -p "$OUT/forms"
cp "$ROOT"/server/forms/*.pdf "$ROOT/server/forms/pdfmap.json" "$OUT/forms/"

# Fonts are stored with the app, so it looks right with no internet.
node "$ROOT/desktop/fonts.mjs" "$OUT"

# Home-screen icons for phones and tablets.
python3 - "$ROOT/desktop/icon.png" "$OUT" <<'PY'
import sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
for size in (180, 192, 512):
    bg = Image.new("RGBA", (size, size), (247, 245, 239, 255))
    icon = im.resize((size, size), Image.LANCZOS)
    bg.alpha_composite(icon)
    bg.convert("RGB").save(f"{out}/icon-{size}.png")
PY
cat > "$OUT/manifest.webmanifest" <<'JSON'
{ "name": "Tax Return Desk", "short_name": "Tax Desk", "start_url": "./", "display": "browser",
  "background_color": "#f7f5ef", "theme_color": "#f7f5ef",
  "icons": [ { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" }, { "src": "icon-512.png", "sizes": "512x512", "type": "image/png" } ] }
JSON
python3 - "$OUT/index.html" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
tags = '<link rel="apple-touch-icon" href="icon-180.png" />\n    <link rel="icon" type="image/png" href="icon-192.png" />\n    <link rel="manifest" href="manifest.webmanifest" />\n    <meta name="apple-mobile-web-app-title" content="Tax Desk" />\n  </head>'
assert "</head>" in s
open(p, "w").write(s.replace("</head>", tags, 1))
PY

cp "$ROOT/nas/api.php" "$ROOT/nas/config.php" "$ROOT/nas/README.txt" "$OUT/"
cp "$ROOT/nas/htaccess" "$OUT/.htaccess"
mkdir -p "$OUT/data" "$OUT/_source"
printf 'Require all denied\n' > "$OUT/data/.htaccess"
printf 'Require all denied\n' > "$OUT/_source/.htaccess"
printf '<?php http_response_code(403); exit; ?>\n' > "$OUT/data/index.php"
printf '<?php http_response_code(403); exit; ?>\n' > "$OUT/_source/index.php"

if grep -rIl "fonts.googleapis.com\|api.fontshare.com\|__PORT_" "$OUT" --include=*.html --include=*.css >/dev/null; then echo "A page still points at an outside font or server."; exit 1; fi
echo "Built: $OUT"
