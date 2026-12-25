#!/bin/bash
# Makes booster.icns from the icon's two drawings, after a change of them
# (design/logo/make.mjs), with the margin that Apple's grid gives an icon: its
# plate is 824 of 1024 wide. The small drawing is the picture of 32 px, the
# smallest one in the file. The result is in the repository, since not every
# macOS that builds booster can draw an SVG. It needs Chrome and Python's
# Pillow, and runs on Linux too.
set -euo pipefail
cd "$(dirname "$0")"
chrome=${CHROME:-google-chrome}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# picture NAME: a drawing at 1024 px. Its plate is 112 wide from 8 on: 112/824*1024 = 139.18.
picture() {
	sed 's|viewBox="0 0 128 128"|viewBox="-5.59 -5.59 139.18 139.18" width="1024" height="1024"|' "../$1.svg" >"$work/$1.svg"
	grep -q 'viewBox="-5.59' "$work/$1.svg"
	printf '<style>body{margin:0}svg{display:block}</style>%s' "$(cat "$work/$1.svg")" >"$work/$1.html"
	"$chrome" --headless --disable-gpu --user-data-dir="$work/profile" --hide-scrollbars --window-size=1024,1024 --force-device-scale-factor=1 \
		--default-background-color=00000000 --screenshot="$work/$1.png" "file://$work/$1.html" 2>/dev/null
}
picture booster
picture booster-small
python3 -I - "$work" booster.icns <<'PY'
import sys
from PIL import Image
work, out = sys.argv[1:]
icon, small = (Image.open(f"{work}/{name}.png") for name in ("booster", "booster-small"))
for drawing in (icon, small):
    assert drawing.size == (1024, 1024) and drawing.mode == "RGBA" and drawing.getpixel((0, 0))[3] == 0, "the drawing has no transparent margin"
icon.save(out, append_images=[small.reduce(32)])
PY
