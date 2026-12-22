#!/usr/bin/env python3
"""Gives the ten digits of a built GP-PixelifySans.woff2 one width, in place,
and writes metrics.json beside it. Called by subset.sh.

    tabular.py GP-PixelifySans.woff2

Pixelify Sans has no tabular figures: its 1 is narrower than the other digits,
and a 1 is also kerned closer to the digit before it. A ticking clock then
shifts sideways every second. Two edits put that right, at every weight:

1. Each digit takes the widest digit's advance, with its outline centred in it.
   In a variable font the advance has three homes, and all three are set: hmtx
   (at the default weight), HVAR (what browsers add to it) and the phantom
   points in gvar (what a renderer without HVAR adds).
2. No kerning after a digit.

metrics.json is what tests/moonPhasesFont.test.ts can read: a WOFF2 it cannot.
Every number in it is read back from the finished file, and its sha256 says
which file that was.
"""
import hashlib
import json
import sys
from pathlib import Path

from fontTools.ttLib import TTFont

DIGITS = [str(d) for d in range(10)]
WEIGHTS = [400, 500, 600, 700]


def digit_names(font):
    cmap = font.getBestCmap()
    return {d: cmap[ord(d)] for d in DIGITS}


def weight_delta(font, glyph):
    """The glyph's one set of weight deltas: Regular to Bold, in a straight line."""
    variations = font["gvar"].variations[glyph]
    if len(variations) != 1 or variations[0].axes != {"wght": (0.0, 1.0, 1.0)}:
        raise SystemExit(f"{glyph}: expected one Regular-to-Bold delta set")
    return variations[0].coordinates


def shifted(delta, dx):
    return None if delta is None else (delta[0] + dx, delta[1])


def advance_growth(font, glyph):
    """How much the advance grows from Regular to Bold: the right phantom point."""
    left, right = weight_delta(font, glyph)[-4:-2]
    return (right or (0, 0))[0] - (left or (0, 0))[0]


def equal_widths(font):
    names = list(digit_names(font).values())
    hmtx = font["hmtx"].metrics
    growth = {g: advance_growth(font, g) for g in names}
    widest = max(names, key=lambda g: hmtx[g][0])
    if growth[widest] + hmtx[widest][0] != max(growth[g] + hmtx[g][0] for g in names):
        raise SystemExit("another digit is the widest at Bold")
    hvar = font["HVAR"].table.AdvWidthMap.mapping
    for g in names:
        advance, bearing = hmtx[g]
        gain = hmtx[widest][0] - advance
        bold_gain = gain + growth[widest] - growth[g]
        if gain == bold_gain == 0:
            continue
        move = round(gain / 2)
        bold_move = round(bold_gain / 2)

        glyph = font["glyf"][g]
        if glyph.isComposite():
            raise SystemExit(f"{g}: expected an outline of its own")
        glyph.coordinates.translate((move, 0))
        glyph.recalcBounds(font["glyf"])
        hmtx[g] = (hmtx[widest][0], bearing + move)

        deltas = weight_delta(font, g)
        # A contour with no delta at all would stay behind; these have one each.
        start = 0
        for end in glyph.endPtsOfContours:
            if all(d is None for d in deltas[start : end + 1]):
                raise SystemExit(f"{g}: a contour without deltas")
            start = end + 1
        deltas[:-4] = [shifted(d, bold_move - move) for d in deltas[:-4]]
        deltas[-4:-2] = weight_delta(font, widest)[-4:-2]
        hvar[g] = hvar[widest]


def pair_tables(font):
    for lookup in font["GPOS"].table.LookupList.Lookup:
        for table in lookup.SubTable:
            table = getattr(table, "ExtSubTable", table)
            if type(table).__name__ == "PairPos":
                yield table


def no_kerning_after_digits(font):
    digits = set(digit_names(font).values())
    for table in pair_tables(font):
        glyphs = table.Coverage.glyphs
        if table.Format == 1:
            kept = [(g, p) for g, p in zip(glyphs, table.PairSet) if g not in digits]
            table.PairSet = [p for _, p in kept]
            table.PairSetCount = len(kept)
        else:
            for g in digits:
                table.ClassDef1.classDefs.pop(g, None)
        table.Coverage.glyphs = [g for g in glyphs if g not in digits]


def outline(font, char):
    """A glyph's point count and box at Regular: the witness of redraw.py's 5."""
    glyph = font["glyf"][font.getBestCmap()[ord(char)]]
    return {
        "points": len(glyph.coordinates),
        "box": {
            "xMin": glyph.xMin,
            "yMin": glyph.yMin,
            "xMax": glyph.xMax,
            "yMax": glyph.yMax,
        },
    }


def metrics(font):
    names = digit_names(font)
    kerned = {g for table in pair_tables(font) for g in table.Coverage.glyphs}
    advances = {}
    for weight in WEIGHTS:
        glyphs = font.getGlyphSet(location={"wght": weight})  # reads HVAR
        advances[str(weight)] = {d: round(glyphs[g].width, 3) for d, g in names.items()}
        share = (weight - 400) / 300
        for d, g in names.items():  # gvar must say the same
            width = font["hmtx"][g][0] + share * advance_growth(font, g)
            if abs(width - glyphs[g].width) > 0.01:
                raise SystemExit(f"{g}: HVAR and gvar disagree at {weight}")
    name = font["name"]
    return {
        "unitsPerEm": font["head"].unitsPerEm,
        "digitAdvance": advances,
        "digitsKernedWithWhatFollows": [d for d, g in names.items() if g in kerned],
        "five": outline(font, "5"),
        "characters": "".join(chr(c) for c in sorted(font.getBestCmap())),
        "copyright": name.getDebugName(0),
        "licence": name.getDebugName(13),
        "licenceUrl": name.getDebugName(14),
    }


def main(path):
    font = TTFont(path, recalcTimestamp=False)
    equal_widths(font)
    no_kerning_after_digits(font)
    font.save(path)
    data = metrics(TTFont(path))
    data["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    text = json.dumps(data, indent=2, ensure_ascii=False)
    path.with_name("metrics.json").write_bytes((text + "\n").encode("utf-8"))


main(Path(sys.argv[1]))
