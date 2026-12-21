#!/bin/sh
# Rebuilds GP-PixelifySans.woff2, the font moonPhasesFont.ts bundles into
# main.js: the variable font (400 to 700) cut to Basic Latin, with its name
# table whole, so the copyright and licence records travel in the file.
#
# Needs fonttools and brotli. pyftsubset is taken from PATH, or name it:
#   PYFTSUBSET=/path/to/pyftsubset ./subset.sh
set -e
dir=$(cd "$(dirname "$0")" && pwd)
"${PYFTSUBSET:-pyftsubset}" "$dir/PixelifySans[wght].ttf" \
  --unicodes=U+0020-007E \
  --flavor=woff2 \
  --name-IDs='*' \
  --layout-features='*' \
  --output-file="$dir/GP-PixelifySans.woff2"
