# Pixel City 2 — the artwork

The pictures behind the **Pixel city 2** timer theme, and the script that cuts
them. Rooftops from first light to midnight: the sun climbs and sets behind the
city, the sky turns from pink to blue to orange to navy, windows and string
lights come on, and the moon rises. A break runs the same day backwards.

| Path         | What it is                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `journey.js` | The colours of the day: sixteen skies, and how the light falls on the city at each hour.                               |
| `scene.js`   | The drawing: every building, window, cloud, bird, cat and piece of washing, and when each one shows or where it moves. |
| `render.mjs` | Runs the two and cuts the picture into plates, with the CSS rules that put them back together.                         |
| `plates/`    | The output: 112 plates the plugin ships (about 58 KB), and two files it does not ship (see below).                     |

Everything is MIT with the rest of the plugin. `scene.js` and `journey.js` are
the drawing the maintainer approved, in a dense style of their own; prettier is
told to leave them alone.

## The plates

114 pictures in 112 files (two pairs are the same picture), all 128×128 and
indexed. In stacking order, bottom first:

- the sky (16), the stars, the sun, the moon, the birds;
- two clouds, recoloured with the sky (12 and 11);
- the city (13), the sun's glint on glass, the lit windows;
- chimney smoke, the washing, the string lights, the pigeons, the cat.

A picture that changes colour is a series: each fades in over the one before,
which goes out only once it is covered. A picture that moves is drawn by the
top left of its plate, two pixels in, and CSS carries the whole plate: a small
image placed by percentages is snapped to whole screen pixels and leaves the
art grid, and with no margin the browser softens the picture's own first row.

Also in `plates/`, for development only:

- `rules.css`: every opacity and position rule, pasted whole into the Pixel
  City 2 block of `styles.css`.
- `manifest.json`: the layer list and the slope of the switches. The tests read
  it.

[pixelCity2Art.ts](../../pixelCity2Art.ts) in the repo root is written by the
same run. Do not edit it.

## Rendering

Needs Node and the repo's own packages (`npm install`). From the repo root:

```bash
node art/pixel-city-2/render.mjs
```

Then paste `plates/rules.css` over the generated rules at the end of the Pixel
City 2 block in `styles.css`, and run `npm test && npm run build`. To try
something without touching the committed plates, give it another folder:

```bash
node art/pixel-city-2/render.mjs /tmp/city
```

A re-render on another machine can write different bytes for the same pixels
(the compression differs between versions of Node), so the tests compare
pixels.

`tests/pixelCity2Art.test.ts` puts the panel together from `styles.css` and the
plates at 101 moments and compares every pixel with what the drawing draws. It
also checks the size of the set, that white text stays readable all session,
that the sky changes in every tenth of it, and that nothing shows half-switched.

## Rules for a change

- The clock sits over the middle of the square. Nothing pale may stand still
  there; the contrast test says where.
- Whatever would look wrong running backwards (birds, smoke) is hidden on a
  break: `FOCUS_ONLY` in `render.mjs`.
- Keep the set under the test's budget: every byte is shipped to every device.

## The other Pixel City

[art/pixel-city/](../pixel-city/) is the first drawing of this idea (0.6.2), a
skyline from two Python scripts. It ships beside this one as its own theme,
**Pixel city**, and the two share no file.
