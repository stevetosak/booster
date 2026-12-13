#!/bin/bash
# Makes booster.icns from packaging/booster.svg, after a change of the drawing:
# the same drawing with the margin that Apple's grid gives an icon (824 of 1024).
# The result is in the repository, since not every macOS that builds booster can
# draw an SVG. It needs Chrome and Python's Pillow, and runs on Linux too.
set -euo pipefail
cd "$(dirname "$0")"
chrome=${CHROME:-google-chrome}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The drawing is 116 wide from 6 on, its border included: 116/824*1024 = 144.16.
sed 's|viewBox="0 0 128 128"|viewBox="-8.08 -8.08 144.16 144.16" width="1024" height="1024"|' ../booster.svg > "$work/icon.svg"
grep -q 'viewBox="-8.08' "$work/icon.svg"
printf '<style>body{margin:0}svg{display:block}</style>%s' "$(cat "$work/icon.svg")" > "$work/icon.html"
"$chrome" --headless --disable-gpu --user-data-dir="$work/profile" --hide-scrollbars --window-size=1024,1024 --force-device-scale-factor=1 \
	--default-background-color=00000000 --screenshot="$work/icon.png" "file://$work/icon.html" 2>/dev/null
python3 -I - "$work/icon.png" booster.icns <<'PY'
import sys
from PIL import Image
icon = Image.open(sys.argv[1])
assert icon.size == (1024, 1024) and icon.mode == "RGBA" and icon.getpixel((0, 0))[3] == 0, "the drawing has no transparent margin"
icon.save(sys.argv[2])
PY
