#!/usr/bin/env bash
# Builds an installable copy of the extension:
#   dist/writing-assistant/          -> folder for chrome://extensions "Load unpacked"
#   dist/writing-assistant-<ver>.zip -> zip for sharing or Chrome Web Store upload
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")
OUT=dist/writing-assistant
rm -rf dist && mkdir -p "$OUT"
cp manifest.json background.js shortcut.js content.js panel.js popup.html popup.js rephrase.html rephrase.js "$OUT"/
cp -R icons "$OUT"/
for f in "$OUT"/*.js; do node --check "$f"; done
find "$OUT" -name '.DS_Store' -delete
# -X: no Mac extra attributes, -D: no empty folder entries; never pack Finder/editor junk
(cd "$OUT" && zip -qr -X -D "../writing-assistant-$VERSION.zip" . -x '*.DS_Store' '__MACOSX/*' '*~' '*.swp')
# every file the manifest and pages point to must be in the zip
python3 - "dist/writing-assistant-$VERSION.zip" <<'PY'
import json, re, sys, zipfile
z = zipfile.ZipFile(sys.argv[1]); names = set(z.namelist())
m = json.loads(z.read('manifest.json'))
need = {'manifest.json', m['background']['service_worker'], *m['icons'].values(), *m['action']['default_icon'].values()}
for cs in m['content_scripts']: need |= set(cs['js'])
for w in m['web_accessible_resources']: need |= set(w['resources'])
for n in names:
    if n.endswith('.html'): need |= set(re.findall(r'src="([^"?#]+)"', z.read(n).decode()))
missing = sorted(need - names); extra = sorted(names - need)
if missing: sys.exit('Missing from zip: ' + ', '.join(missing))
if extra: sys.exit('Unused files in zip: ' + ', '.join(extra))
print('Zip check OK: %d files, all used' % len(names))
PY
echo "Built $VERSION: $OUT and dist/writing-assistant-$VERSION.zip"
