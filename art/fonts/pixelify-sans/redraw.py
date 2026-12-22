#!/usr/bin/env python3
"""Redraws the 5 of a built GP-PixelifySans.woff2, in place. Called by
subset.sh, before tabular.py.

    redraw.py GP-PixelifySans.woff2

Pixelify Sans draws its 5 as its S with the upper bowl closed on the right. At
the size of the "Ends 15:30" line that reads as an 8 or an S, and that line is
the only time on the square while a session runs, so a misread is a wrong time.
This 5 has what tells a 5 apart at 12px: a flat top bar that runs to the right
edge, a square top left corner, a short stem, and an open left side under it.
It keeps the font's grid, stroke widths, advance and side bearings.

Each point is (x, y, bold dx, bold dy): the outline at Regular and how far the
point moves by Bold, on the pattern of the font's own S (outer edges stay,
inner edges close in, the right side moves out with the advance).
"""
import sys

from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables.TupleVariation import TupleVariation

FIVE = [
    (151, -12, -2, 1),
    (151, 78, -2, -4),
    (60, 78, 0, -4),
    (60, 179, 0, 32),
    (161, 179, 27, 32),
    (161, 88, 27, 37),
    (423, 88, -9, 37),
    (423, 350, -9, -14),
    (60, 350, 0, -14),
    (60, 631, 0, 7),
    (525, 631, 17, 7),
    (525, 540, 17, -20),
    (161, 540, 27, -20),
    (161, 450, 27, 15),
    (433, 450, 20, 15),
    (433, 359, 20, 10),
    (525, 359, 17, 10),
    (525, 78, 17, -4),
    (433, 78, 20, -4),
    (433, -12, 20, 1),
]


def redraw_five(font):
    name = font.getBestCmap()[ord("5")]
    glyf, gvar = font["glyf"], font["gvar"]
    old = glyf[name]
    variations = gvar.variations[name]
    if old.isComposite() or len(variations) != 1:
        raise SystemExit("5: expected a simple glyph with one delta set")
    if (old.xMin, old.xMax, old.yMin, old.yMax) != (60, 525, -12, 631):
        raise SystemExit("5: the source outline is not the one this was drawn over")
    phantoms = variations[0].coordinates[-4:]

    pen = TTGlyphPen(None)
    pen.moveTo(FIVE[0][:2])
    for point in FIVE[1:]:
        pen.lineTo(point[:2])
    pen.closePath()
    new = pen.glyph()
    new.recalcBounds(glyf)
    if (new.xMin, new.xMax, new.yMin, new.yMax) != (60, 525, -12, 631):
        raise SystemExit("5: the new outline left the old one's box")
    glyf[name] = new
    deltas = [(dx, dy) for _, _, dx, dy in FIVE] + list(phantoms)
    gvar.variations[name] = [TupleVariation(variations[0].axes, deltas)]


def main(path):
    font = TTFont(path, recalcTimestamp=False)  # the same bytes on every run
    redraw_five(font)
    font.flavor = "woff2"
    font.save(path)


if __name__ == "__main__":
    main(sys.argv[1])
