#!/bin/sh
# Rebuilds GP-PixelifySans.woff2, the font moonPhasesFont.ts bundles into
# main.js, and metrics.json, which the tests read. The variable font (400 to
# 700) is cut to Basic Latin, with its name table whole, so the copyright and
# licence records travel in the file; redraw.py then draws a 5 that does not
# read as an 8 at small sizes, and tabular.py gives the digits one width, so
# the clock does not shift as it ticks.
#
# Needs a Python with fonttools and brotli. python3 is taken from PATH, or name it:
#   PYTHON=/path/to/python3 ./subset.sh
set -e
dir=$(cd "$(dirname "$0")" && pwd)
python=${PYTHON:-python3}
"$python" -m fontTools.subset "$dir/PixelifySans[wght].ttf" \
  --unicodes=U+0020-007E \
  --flavor=woff2 \
  --name-IDs='*' \
  --layout-features='*' \
  --output-file="$dir/GP-PixelifySans.woff2"
"$python" "$dir/redraw.py" "$dir/GP-PixelifySans.woff2"
"$python" "$dir/tabular.py" "$dir/GP-PixelifySans.woff2"
