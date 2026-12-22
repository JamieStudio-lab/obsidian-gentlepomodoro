# Moon Phases — the artwork

The plates behind the **Moon phases** timer theme, and the script that cuts
them. A silver moon waxes over a focus and wanes over a break; stars come out
as it fills.

| Path           | What it is                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `factory.js`   | The drawing the maintainer approved, with its text zone widened (below). **Do not tidy, format or edit it.** |
| `render.mjs`   | Runs the factory and cuts its picture into plates. Holds the step count and the star thresholds.             |
| `png.mjs`      | The indexed-PNG writer `render.mjs` uses.                                                                    |
| `plates/`      | The output: 55 plates the plugin ships (about 20 KB), and three files it does not ship (see below).          |
| `preview.html` | A page for looking at the theme in a browser. Not shipped.                                                   |

Everything is MIT with the rest of the plugin.

## The plates

In stacking order, bottom first. All 128×128, every pixel one of the
factory's fourteen colours or fully clear.

| File                | Holds                                                        | Moves on `--gp-progress` as       |
| ------------------- | ------------------------------------------------------------ | --------------------------------- |
| `base.png`          | the sky without stars, and the full moon                     | never changes                     |
| `stars-0.png`       | the nine stars that are there from the start                 | never changes                     |
| `stars-1..5.png`    | the other stars, in five waves                               | wave _w_ appears at its threshold |
| `shadow-01..48.png` | the dark side in 48 slices, cut along the edge of the shadow | slice _k_ disappears at _k_/48    |

So at step _j_ (progress _j_/48) slices _j_+1 to 48 are showing, and together
they cover exactly the part of the moon that is still dark.

A star appears with its wave, which can be earlier than the threshold the
factory gives it. At the start and at the end the stars are the factory's.

Also in `plates/`, for development only:

- `manifest.json`: the step count, the star thresholds, the text zone (edges
  inclusive) and the slope of the shadow rules. The tests read it.
- `rules.css`: the 53 opacity rules, ready to paste into the Moon Phases block
  of `styles.css`. Paste them again after changing a threshold.
- `preview.png`: the plates stacked at progress 0, 0.25, 0.5, 0.75 and 1.

## Rendering

Needs Node, nothing else. From the repo root:

```bash
node art/moon-phases/render.mjs
```

That rewrites `plates/`. With no change to the scripts, `git status` stays
clean. To try something without touching the committed plates, give it another
folder:

```bash
node art/moon-phases/render.mjs /tmp/moon
```

Then run `npm test`. `tests/moonPhasesArt.test.ts` stacks the plates at all 49
steps and compares every pixel with what the factory draws. It also checks the
palette, the size budget, that the text zone has no mid-tones, and that a fresh
render gives the same bytes.

## What must not change

- **`factory.js`.** The shipped pixels are the approved ones because this file
  is. One line differs from the drawing first approved: its text zone was
  widened to the real text (below). It is left out of prettier and ESLint, and
  a test pins its SHA-256. To change the moon on purpose, show the maintainer a
  before and after, then update the hash in the test.
- **The plates, by hand.** The next render would undo the edit, and the tests
  compare the two. Change the script instead.
- **The text zone** (x 20–108, y 32–96). The timer text inverts against what
  is under it, so everything there is clearly light or clearly dark. The zone
  is set in `factory.js` (the `zx` / `zy` line); `ZONE` in `render.mjs` only
  repeats it, and a test holds the two together.

## Where the zone comes from

The text measured on `preview.html` in the pixel face, in source pixels (screen
pixels × 128 ÷ square), as `left top right bottom`. The zone is the union of
the running rows, rounded outward.

| Square | Running, `99:59`     | `Focus`             | `Ends 11:30 PM`     |
| ------ | -------------------- | ------------------- | ------------------- |
| 200    | 20.2 32.4 107.8 65.7 | 50.1 72.3 77.9 82.6 | 38.1 86.7 89.9 95.6 |
| 220    | 21.2 34.1 106.8 66.7 | 51.4 72.7 76.6 82.0 | 40.4 85.8 87.6 93.9 |
| 280    | 30.3 40.5 97.7 66.1  | 54.1 70.9 73.9 78.2 | 45.5 81.1 82.5 87.5 |

The overtime clock has a `+` in front, which at the shared size would reach
from x 10 to x 118. The theme sets it smaller instead: a zone that wide would
take the bold tones out of most of the moon.

| Square | Overtime, `+99:59`   | `Total: 127:10`     | `Focus`             |
| ------ | -------------------- | ------------------- | ------------------- |
| 200    | 20.6 32.6 107.4 59.5 | 32.0 66.2 95.9 78.5 | 50.1 85.1 77.9 95.4 |
| 220    | 21.9 34.7 106.1 60.7 | 35.0 66.8 93.0 78.0 | 51.4 84.0 76.6 93.3 |
| 280    | 30.9 41.0 97.1 61.4  | 41.2 66.2 86.8 75.0 | 54.1 79.7 73.9 87.0 |

Two cases reach past it: a running clock of 100 minutes or more (`120:00` is as
wide as the old overtime clock), and the 150px compact square, where the lines
under the clock shrink less than the square does.

The two tables were measured with the lines under the clock at the shared
sizes. The theme has since made the end time and the total line a step larger
(the zone did not move). Measured again, a third case reaches past it:
`Ends 00:15 (+1 day)` spans x 16.1–111.9 at 200px. And the end line's box, its
descender space included, now ends at y 97.2 there.

| Square | `Ends 11:30 PM`     | `Total: 127:10`     |
| ------ | ------------------- | ------------------- |
| 200    | 29.4 85.0 98.6 97.2 | 28.9 60.1 99.1 73.6 |
| 220    | 32.6 84.3 95.4 95.4 | 32.1 61.6 95.9 73.9 |
| 280    | 39.3 80.0 88.7 88.6 | 38.9 62.1 89.1 71.7 |

## Checking a plate by hand

Open it in any image viewer or in Aseprite (the palette is intact) and zoom in
without smoothing. A shadow slice is a thin dark crescent on a clear
background; `shadow-01.png` sits on the right, beside the first lit crescent,
and `shadow-48.png` at the moon's left edge. `file plates/shadow-01.png` should
say `128 x 128` and `colormap`.
