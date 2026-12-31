# Pixel City — the artwork

The plates behind the **Pixel city** timer theme, and the script that
draws them. (**Pixel city 2** is another theme, with its own artwork in
[art/pixel-city-2/](../pixel-city-2/).)

| Path         | What it is                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `skyline.py` | The design: sky ramps, the two planes of buildings, the cat, the window grid, the stars. Run it to redraw.              |
| `pixlib.py`  | A small strict toolkit: palette-indexed canvas, ordered dither, indexed-PNG output, the timeline preview.               |
| `plates/`    | The output the plugin ships — sixteen 128×128 indexed PNGs, about 6.7 KB — plus `preview.png`, a strip of the timeline. |

Everything is MIT with the rest of the plugin. The palette is
[Endesga 32](https://lospec.com/palette-list/endesga-32) by Endesga (palettes
are not copyrightable; the credit is a courtesy), plus six colours of our own
for the afternoon sky, `AFTERNOON` in `pixlib.py`.

## The plates

In stacking order, bottom first. All 128×128, every pixel an index into
`pixlib.PALETTE`. Only the plates that use one of our six colours carry them.

| File            | Layer                  | Moves on `--gp-progress` as                                   |
| --------------- | ---------------------- | ------------------------------------------------------------- |
| `sky-1.png`     | day                    | the base; always fully opaque                                 |
| `sky-2..8.png`  | late day → night       | plate _k_ rises over the (*k*−1)th seventh of the arc         |
| `stars.png`     | stars, transparent     | fades in from 65% to 100%                                     |
| `buildings.png` | both planes, the cat   | static — the one layer that never changes, so it never ghosts |
| `windows-1..6`  | lit panes, transparent | wave _j_ eases on at 40% + (*j*−1)·8%, over 1% of the arc     |

The same numbers live in `pixlib.py` (which previews them) and in the
Pixel City block of `styles.css` (which runs them). Change both.

## Redrawing

Needs Python 3.9+ and Pillow (`pip install pillow`).

```bash
cd art/pixel-city && python3 skyline.py
```

That rewrites `plates/` and prints the checks. `validate: []` is the only
acceptable output: the checks cover opacity of the sky plates, every lit pane
sitting on a building, the clock band (rows 24–70) holding only sky, the
centre dip, the edge margins, the corner clip, the star spacing, the height
ceilings and the cat's backdrop.

To try a different arrangement of buildings without touching the design file:

```bash
python3 skyline.py --layout my-layout.py --out /tmp/try
```

where `my-layout.py` defines `FAR`, `NEAR`, `CAT_X` and `CAT_ROOF` in the
shape `skyline.py` uses. The winning arrangement is copied back inline.

After a redraw, run the plugin's tests and build from the repo root:

```bash
npm test && npm run build
```

`tests/pixelCityArt.test.ts` holds every plate to 128×128, to **indexed** colour
(IHDR colour type 3 — an RGB or RGBA export is a different file type, and only
the type check can catch it) and the set under a byte budget (1 KB a plate,
10 KB together; the set is about 6.7 KB). Do not pad the palette to 256
entries — that alone was 60% of each plate's bytes in the first cut.

## Editing by hand

The PNGs are indexed, so they open in Aseprite with the palette intact. Rules
that keep an edit shippable:

- Keep the size (128×128) and the palette. A new colour goes in `AFTERNOON`,
  and only where Endesga has none that fits.
- Keep `buildings.png` identical across every other layer's intent: the sky
  plates cross-fade and the windows switch on **over** it, so a window pane
  must still sit on a building pixel, and the far (slate) plane must stay
  where the near (ink) plane leaves it visible.
- Sky plates: same dot pattern on all eight (same dither matrix, anchored to
  the canvas), or a half-faded pair shows two patterns instead of one blend.
  Nothing pale above row 92 — the clock text sits there.
- Keep lit pixels out of the corner arcs (24 px radius — the 35px clip is 22
  source pixels at the 200px desktop floor; the 150px compact square may cut
  a corner pane, accepted) and 4 px in from the left and right edges.
- Export as indexed PNG, 100% scale, one file per layer, same names.

Then `npm test && npm run build`, and reload the plugin.

## Where the design came from

Six candidate skylines were generated with this toolkit and ranked by a judge
panel; the user merged two of them (Soft Dusk's buildings and cat, Lofi Cozy's
window grid and sky colours), then asked for the light bands moved below the
clock, more in-between plates for gentler change, and finally two planes of
buildings a little shorter — the arrangement chosen from four generated
layouts. Every step is a number in `skyline.py`.

0.7.7 recoloured sky plates 2, 3 and 4 and nothing else. The first three shared
one flat blue, so the sky stood still for the first third of a session, and the
fourth was a grey-blue, so it turned grey before it turned pink. Now the blue
deepens from the first minute, through violet. `tests/pixelCityArt.test.ts`
holds the other thirteen plates to what 0.6.2 shipped.
