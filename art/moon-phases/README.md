# Moon Phases — the artwork

The plates behind the **Moon phases** timer theme, and the script that cuts
them. A silver moon waxes over a focus and wanes over a break; stars come out
as it fills.

| Path           | What it is                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------- |
| `factory.js`   | The drawing itself, exactly as the maintainer approved it. **Do not tidy, format or edit it.**      |
| `render.mjs`   | Runs the factory and cuts its picture into plates. Holds the step count and the star thresholds.    |
| `png.mjs`      | The indexed-PNG writer `render.mjs` uses.                                                           |
| `plates/`      | The output: 55 plates the plugin ships (about 20 KB), and three files it does not ship (see below). |
| `preview.html` | A page for looking at the theme in a browser. Not shipped.                                          |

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
  is. It is left out of prettier and ESLint, and a test pins its SHA-256. To
  change the moon on purpose, show the maintainer a before and after, then
  update the hash in the test.
- **The plates, by hand.** The next render would undo the edit, and the tests
  compare the two. Change the script instead.
- **The text zone** (x 24–104, y 34–96). The timer text inverts against what
  is under it, so everything there is clearly light or clearly dark. The zone
  is set in `factory.js`; `ZONE` in `render.mjs` only repeats it for the tests.

## Checking a plate by hand

Open it in any image viewer or in Aseprite (the palette is intact) and zoom in
without smoothing. A shadow slice is a thin dark crescent on a clear
background; `shadow-01.png` sits on the right, beside the first lit crescent,
and `shadow-48.png` at the moon's left edge. `file plates/shadow-01.png` should
say `128 x 128` and `colormap`.
