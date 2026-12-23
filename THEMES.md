# Theme Ideas

Visual themes for the Gentle Pomodoro timer view. Each theme should preserve the **gentle** aesthetic: slow transitions (≥0.8s), gradient blends, indirect time cues, no progress rings or hard countdown bars, and respect for `prefers-reduced-motion`.

## Shipped

- **Classic** — the original (formerly "Sunset / Aurora"). Three stacked gradient layers (day → dusk → night) whose opacities blend as progress advances. Squircle shape, gentle 8s scale pulse, day/night SVG badge.
- **Frosted Glass** — three soft color orbs drifting behind a frosted-glass pane. Orb hues interpolate through the sunrise→sunset palette via `--gp-progress` + `color-mix(in oklab, ...)`. Backdrop-filter blur gives the depth-of-field look. The 0.6.5 glass redesign shipped **beside** it as a theme of its own rather than over it, so its look is exactly 0.6.4's; the only two rules that changed that release are bug fixes — the reduced-motion orb rule, and `:not(.gp-state-overtime)` on the mobile pulse swap (see [DESIGN.md](DESIGN.md) register entry 11).
- **Frosted Glass 2** (0.6.5) — the same idea taken the rest of the way to glass, as a separate theme so the original keeps shipping as it is. Three drifting colour orbs and a still fourth lobe (smaller, bottom-right) behind a frosted-glass pane with a **lit glass rim**. Orb hues interpolate through the sunrise→sunset palette via `--gp-progress` + `color-mix(in oklab, ...)` — dark mode swaps BOTH ends, fireplace oranges for the day and a deeper lavender / rose / periwinkle for the night, so a break is no paler than a focus session against a dark ground, and dark-mode saturation eases from 190% to 135% across a session so the night end — the start of every break — is calmer than the day — and the rim is mixed from the same endpoints so it turns with them: deep on the faces turned away from the light, lit under two specular glints (a long one at the top-left corner, a short one bottom-right), with colour pooling about 14px in from the edges and the bottom-right corner left in shadow so the glints read as lights. The rim is three masked pseudo-element rings on the glass nodes it shares with Frosted Glass — no new DOM, still one `backdrop-filter`, no SVG filter, no animation; engines without `mask-composite` fall back to a plain 1px border. Its sixteen `--gp-lg-*` knobs (the three session mixes, the deep/lift/pool values, the face blur, the orb blur, `--gp-lg-rim-light`, which scales the rim's own whites — 1 in light mode, 0.35 in dark — `--gp-lg-rim-dark`, an alpha knob on its darks, now 1 in both modes, and the environment set: `--gp-lg-env` (the theme's one read of Obsidian's `--background-primary`, registered as a `<color>`), `--gp-lg-shade` (how far the ground is pushed toward black to make the rim's shade, 40% light / 65% dark — the 65 here is the shade, not the rim light) and `--gp-lg-deep-2/3` (the local palette deepened, for the lips, the shadow pool and the inner lip). The rim's dark side is therefore the room darkened: grey on white, warm grey on cream, slate on a blue-grey theme, near-black on Obsidian dark) are declared on `.gp-theme-frosted-glass-2 .gp-timer-shape` — see [Scoped theme tokens](#scoped-theme-tokens). The two frosted themes are a **family**: same DOM, no cross-references, duplicated drift keyframes — see [A theme family](#a-theme-family).
- **Pixel City** (0.6.2) — pixel art. A two-plane city silhouette along the bottom of the square, a dithered sky above, and windows that light up as night falls. Sixteen 128×128 plates (about 7 KB) drawn by [art/pixel-city/skyline.py](art/pixel-city/skyline.py), cross-faded on `--gp-progress`. On a break the windows go dark as dawn comes up. The simplest of the [raster themes](#raster-themes), and the one with a scrim (0.10). 0.7.7 recoloured three afternoon skies, which had been one flat blue and then a grey, and gave the end time a soft dark glow; the rest is as people chose it.
- **Pixel City 2** (0.7.7) — the same idea drawn again, as a theme of its own so the first one keeps shipping. Rooftops from first light to midnight. The sun climbs and sets behind the city, the sky passes through sixteen colours, clouds drift, washing comes in, windows and string lights come on, and the moon rises; a break runs the day backwards, without the birds and the smoke. 114 pictures, about 58 KB, cut by [art/pixel-city-2/render.mjs](art/pixel-city-2/render.mjs) from the drawing the maintainer approved ([art/pixel-city-2/README.md](art/pixel-city-2/README.md)). It is the worked example of [moving pictures](#moving-pictures). The sky is the progress, so it changes in every tenth of a session and a test says by how much. The text is opaque white in Pixelify Sans with no scrim, and the day/night badge is hidden, because the sun and the moon are in the picture.

- **Moon phases** (0.7.6) — pixel art. A silver moon in a night sky inside the usual rounded square. Over a focus it waxes from a crescent about 7 source pixels wide to full, and the stars come out in waves (9 at the start, 34 at the end); over a break it wanes back. The timer text sits **on** the moon in Pixelify Sans and is blended with it, so it reads on both sides of the shadow edge — see [Blended text](#blended-text). 55 indexed 128×128 plates, about 20 KB, cut by [art/moon-phases/render.mjs](art/moon-phases/render.mjs) from the drawing the maintainer approved ([art/moon-phases/README.md](art/moon-phases/README.md)); the dark side moves in 48 [stepped slices](#stepped-slices). It is the exception to [the one appearance rule](#the-one-appearance-rule), and it hides the day/night badge: the badge sits in the blended container, so its pill and glyph would be inverted with the text, and it sits where the art is boldest and would show a sun over a night sky at the start of a focus. The moon is the indicator. The decisions behind the look (cool silver, a detailed 128px grid, pre-drawn plates) are in [HISTORY.md](HISTORY.md), 0.7.6.

## Future ideas

Not yet implemented. See [The theme API](#the-theme-api) for what a theme is required to provide and the two steps to register one.

### 1. Tide — Rising Water

A water level rises smoothly from bottom to top over the focus session, falls during break. Two slow sine-wave silhouettes overlap and cross-fade. Color deepens as it fills.

```
      ╭───────────────╮
      │               │
      │               │
      │   ～～～～～    │     ← waterline rises slowly
      │  ░░░░░░░░░░░   │       (sine wave undulates)
      │  ▒▒▒▒▒▒▒▒▒▒▒   │
      │  ▓▓▓▓▓▓▓▓▓▓▓   │     ← gradient deepens
      │  ███████████   │       seafoam → ocean
      ╰───────────────╯
```

- **Palette:** pale seafoam `#a8e6cf` → soft teal `#6fb1a3` → deep ocean `#1a3a52`.
- **Motion:** waterline height tied to `--gp-progress` via `clip-path: polygon(...)` or `height: calc(var(--gp-progress) * 100%)`. Sine-wave silhouette undulates over 12s (translateX of an SVG path).
- **Shape:** keep current rounded-square (35px border-radius).
- **Vibe:** tactile fill cue, gentle horizon — the only theme with a literal "fill" mechanic, but slow enough to stay gentle.
- **Implementation notes:** two `<svg>` wave paths stacked with slight horizontal offset, each animated with different durations so they never line up.

### 2. Zen Ripple — Pond

A perfect circle with a soft solid center color and 2-3 concentric rings that pulse outward very slowly — like a stone dropped in a still pond. Lots of negative space, minimal motion.

```
           ╭───╮
         ╭┄┄┄┄┄╮             ← outermost ring (fades out)
        ┌─────────┐
       │ ╭───────╮ │
       │ │  ◯◯◯  │ │         ← rings emanate from center
       │ │ ◯ ● ◯ │ │            every ~10s, very softly
       │ │  ◯◯◯  │ │
       │ ╰───────╯ │
        └─────────┘
         ╰┄┄┄┄┄╯
           ╰───╯
```

- **Palette:** sand `#f4e4c1` → moss-green `#7a9b76` → twilight-purple `#5c4f7c`.
- **Motion:** ripple every ~10s via `@keyframes` (scale 0.6 → 1.4, opacity 0.6 → 0). Center color shifts on `--gp-progress`.
- **Shape:** perfect circle.
- **Vibe:** meditative, lots of breathing room — least visually busy of all themes.
- **Implementation notes:** three pseudo-elements (`::before`, `::after`, plus one extra div) with staggered animation-delay produce the ripple cascade. Could also work as three real div children for cleaner control.

### 3. Lantern — Soft Globe

A perfect circle with a glowing "ember" core built from layered radial gradients. As time progresses, the core hue shifts warm → cool. Soft halo breathes very slowly. Paper-lantern feel.

```
           ╭───────╮
          ╱ ░░░░░░░ ╲
         │ ░ ▒▒▒▒▒ ░ │       ← halo (soft outer glow)
         │ ░ ▓▓●▓▓ ░ │
         │ ░ ▒▒▒▒▒ ░ │       ← ember core (hue shifts)
          ╲ ░░░░░░░ ╱
           ╰───────╯

     amber → gold → rose → indigo
```

- **Palette:** warm amber `#ffb347` → white-gold `#fce8b2` → rose-gold `#e89c8e` → indigo `#2e3a59`.
- **Motion:** halo breathes (6s box-shadow loop, similar to overtime); core hue shifts on `--gp-progress` via `color-mix()`. The current overtime breathing-glow already proves this pattern works.
- **Shape:** perfect circle with radial-gradient depth.
- **Vibe:** warm, cozy, candle-like — the warmest theme of the set.
- **Implementation notes:** single div with three stacked `background-image: radial-gradient(...)` (core, mid, halo) using progress-driven `color-mix()` for each stop. No extra DOM needed beyond the existing `.gp-timer-shape`.

## The theme API

These names are a **public contract**: they will not change without a changelog
entry. Everything else in [styles.css](styles.css) — the layout, component and
spacing classes, and the `--gp-space-*` / `--gp-text-*` / `--gp-dur-*` scales —
is internal and may change in any release.

### What the plugin gives you

| Name                                      | What it is                                                                                                                                                                                                                                                           |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--gp-progress`                           | **The contract.** A number, 0 → 1. 0 is the start of the arc, 1 is the end. Already mode-flipped, so it counts up during focus and back down during a break — a theme never needs to know which it is in. The view eases a jump over 0.8s and writes a tick at once. |
| `--gp-dusk-opacity`, `--gp-night-opacity` | The same journey pre-split for a three-layer cross-fade: `dusk = 2p` capped at 1, `night = 2p − 1` clamped. Use these if you stack layers; use `--gp-progress` if you interpolate colour.                                                                            |
| `.gp-theme-<id>`                          | Your class, put on the view container. Scope everything you write to it.                                                                                                                                                                                             |
| `.gp-timer-shape`                         | The clipped square your artwork lives in. Structure is shared; paint is yours.                                                                                                                                                                                       |
| `.gp-art`                                 | Put this on every artwork node you add. It is hidden by default; your block shows your own.                                                                                                                                                                          |

### What you declare

Each is read by a shared rule with today's value as a fallback, so a theme that
declares nothing still renders — but `tests/designTokens.test.ts` requires every
registered theme's block to declare all fourteen, so a new theme must.

| Token                                                                                                                                                                   | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--gp-font-display`                                                                                                                                                     | The face the four pieces of on-artwork text set in. The three gradient themes and Pixel City point it at `--gp-font-rounded`; Pixel City 2 and Moon phases put `"GP Pixelify Sans"` in front of it.                                                                                                                                                                                                                                                                                                                                                                                                |
| `--gp-ink`, `--gp-ink-dim`, `--gp-ink-soft`, `--gp-ink-faint`, `--gp-ink-badge`, `--gp-ink-shadow-lg`, `--gp-ink-shadow`, `--gp-ink-overtime`, `--gp-ink-overtime-glow` | The nine ink slots: text colour, its dim / soft / faint tiers, the badge, two text shadows, the overtime colour and its glow. Every shipped theme declares its own. Classic, Frosted Glass and Pixel City chose the same white-on-dark values; Pixel City 2 uses opaque white for every ink, and white overtime ink after a break, whose overtime stands on the dawn; Frosted Glass 2's light mode uses full-white label and end time with plum shadows for legibility on its pale faces; Moon phases uses opaque white for every ink and no shadow, because its text is [blended](#blended-text). |
| `--gp-scrim-alpha`                                                                                                                                                      | A dark veil between the artwork and the text, 0 to 1. 0 in every shipped theme but Pixel City, which sets 0.1. The lever that makes an arbitrary picture safe for white text.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `--gp-shape-base`                                                                                                                                                       | The flat colour behind your artwork.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `--gp-shape-radius`                                                                                                                                                     | The square's corner rounding. You may change it. You may **not** remove `overflow: hidden` — the frosted pane's `backdrop-filter` and its iOS pulse workaround are both written against that clipped surface.                                                                                                                                                                                                                                                                                                                                                                                      |
| `--gp-shadow-rgb`                                                                                                                                                       | Three comma-separated RGB **channels** for the drop shadow — `0, 0, 0`, not a hex. A colour here makes all six shadow declarations invalid at computed-value time and the timer's depth silently disappears.                                                                                                                                                                                                                                                                                                                                                                                       |

### Scoped theme tokens

A theme may mint custom properties of its own for its knobs, beyond the
fourteen contract tokens. Two rules, both learned on Frosted Glass 2's rim:

- **Declare them on `.gp-theme-<id> .gp-timer-shape` (or lower) whenever their
  value reads `--gp-progress`.** A custom property's `var()` references resolve
  on the element it is declared on, and `--gp-progress` is set inline on
  `.gp-timer-visual` — declared on the theme root, a `color-mix(..., calc(var(--gp-progress) * 100%))`
  silently freezes at progress 0 and the rim never reaches twilight.
- **List them in the scoped-exception list in `tests/designTokens.test.ts`**,
  which otherwise fails the build on any `--gp-*` declared outside `:root` —
  and add a check that they stay where they are declared, because the list
  only permits the names. Frosted Glass 2's
  `describe("Frosted glass 2's lit rim")` is the
  worked example: it asserts the sixteen tokens sit inside the
  `.gp-theme-frosted-glass-2 .gp-timer-shape` block and none inside that theme's
  root.

**Reading the ground is the one sanctioned read of a chrome colour inside the square.** The
Frosted Glass 2 rim's shade reads `--background-primary` exactly twice (once per mode) into
`--gp-lg-env`, registered with `@property` as a `<color>` so a theme that sets a non-colour value
falls back instead of invalidating the rim; a test pins the count and the registration. A future
theme that needs the room's colour should do the same — one registered read, into one token,
consumed only by the parts that are physically a reflection of the surroundings — and never read
`--text-*` or let the palette or the face follow the ground.

If a token duplicates a literal that also lives elsewhere (Frosted Glass 2's three
session mixes repeat its own `.gp-orb-N` endpoint hexes, because the orbs declare
theirs on descendants where the rim cannot read them), say so at both sites:
retune one without the other and the rim drifts from what is behind it.

### Masked rings

Frosted Glass 2's rim, glints and inner-wall arcs are all the same primitive,
written three times on `.gp-theme-frosted-glass-2 .gp-glass-pane::after` and its
`.gp-glass-highlight::before` / `::after`: a
pseudo-element with `inset`, `border-radius`, a `padding` equal to the band
width, a gradient `background`, and a two-layer mask that keeps the border box
minus the content box. Write each `mask` shorthand **before** its own
`mask-composite` longhand, and the `-webkit-` pair before the standard pair —
both `-webkit-mask` and `mask` are shorthands that reset `mask-composite`, so
in an engine where the prefixed name aliases the standard one a shorthand
written after the composite silently resets it and the ring paints as a
filled rounded rectangle over the clock. Wrap the rings in `@supports (mask-composite: exclude) or (-webkit-mask-composite: xor)`
and give the `@supports not` branch a plain border so an engine with no
composite at all gets an edge rather than nothing.

### Raster themes

Pixel City is the smallest worked example, and Pixel City 2 the one that
moves. Each has its own plates, list and class (`gp-pixel-city`,
`gp-pixel-city-2`); the first class name is a prefix of the second, so search
for either with a token boundary (see [A theme family](#a-theme-family)).

- **Delivery.** Obsidian installs three files — `manifest.json`, `main.js`,
  `styles.css` — and `manifest.json` has no field to declare more. A loose
  image in the plugin folder works on the machine that put it there and is
  silently missing for every user who installs from the catalog; no local test
  can find that. So plates are `import`ed as modules ([pixelCityArt.ts](pixelCityArt.ts))
  and `@rollup/plugin-url` inlines them as data URLs, the route the audio cues
  already take; `rollup.config.mjs` includes `**/*.png`, `audio-modules.d.ts`
  declares the module type. Keep them small: indexed PNG at source resolution.
  [tests/pixelCityArt.test.ts](tests/pixelCityArt.test.ts) and
  [tests/pixelCity2Art.test.ts](tests/pixelCity2Art.test.ts) hold every plate to
  128×128, to IHDR colour type 3 (indexed — an RGB export is a different file
  type, not a bigger one, so only the type check can catch it) and the set
  under a byte budget, because every byte is base64-expanded and shipped to
  every device. Do not pad the palette to 256 entries: that was 60% of each
  plate's bytes in the first cut.
- **Nodes.** One `<img class="gp-art gp-pixel-city …">` per plate, built in
  `GentlePomoView.onOpen` beside the other artwork, `alt=""` and
  `aria-hidden`. Real images rather than `background-image`, so no style is
  written from TypeScript and the stylesheet carries no base64. Your block sets
  `display: block; position: absolute; inset: 0; object-fit: cover;
image-rendering: pixelated` on them.
- **Motion, one route only.** Every plate's opacity is a `clamp()` of
  `--gp-progress`, and **no plate carries a `transition`**. `--gp-progress` is
  already eased by the view; a second ease doubles every skip and
  reset. A step is not available to a computed value, so a "switch" is a ramp
  too steep to rest inside: `* 10000000` (see
  [Stepped slices](#stepped-slices)). A test enforces both halves.
- **The pulse.** The running-state pulse scales the shape 1.03× and resamples a
  bitmap every frame, which shimmers on a pixel grid. Swap it for the
  shadow-only breath with `animation-name: gp-gentle-pulse-glow` — and scope
  the swap to `.gp-state-running:not(.gp-state-overtime)`, inside a
  `prefers-reduced-motion: no-preference` block. Both guards are for bugs that
  shipped in-branch: overtime is still "running", and a theme-scoped selector
  out-ranks both the shared overtime glow and the reduced-motion `animation:
none`.
- **What the plates must respect.** The clock text sits over the middle of the
  square, roughly rows 24 to 92 of 128, so nothing pale may stand still there.
  Either keep it out (Pixel City 2, whose test measures white text against every
  moment of the day) or keep the pale bands low and add a scrim (Pixel City). The 35px corner clips 35 × 128 ÷ size
  source pixels at each corner: 16 on a 280px phone square, 20 at 220px, 22 at
  the 200px desktop floor, 30 in the 150px compact square. A break runs
  `--gp-progress` backwards, so what reads wrong in reverse must go: Pixel City 2
  hides its birds and smoke there. A sun may cross the sky (it rises where it
  set, and nobody minds); a bird flying tail first does not pass.

#### Moving pictures

Pixel City 2's pattern (0.7.7). Three rules make 114 plates stack to exactly the
drawing at every moment:

- **A change of colour is a series.** Plate _k_ fades in over plate *k*−1,
  which is switched off only once _k_ is fully opaque. Two half-faded plates
  would let the background through.
- **A move is the whole plate.** `transform: translate(calc(var(--gp-city-x) *
100% / 128 + nudge), …)` on a full 128×128 plate, with `--gp-city-x`
  registered by `@property` as an `<integer>`, so the browser rounds it to
  whole art pixels. A small image placed by percentages is snapped to whole
  _screen_ pixels and leaves the art grid. Keep the picture two pixels in from
  the plate's edge: the browser softens the outer row of what it moves by part
  of a pixel, and the moon's rim came out grey.
- **A tick is not eased**, in any theme. Easing one meant that for 48 of every
  60 frames the browser worked out every rule that reads `--gp-progress`. With
  114 plates that was more than half of the timer's processor use.
  `ProgressEase` ([progressPace.ts](progressPace.ts)) writes a tick at once and
  sweeps a Skip or a Reset.

#### Stepped slices

Moon phases moves one hard edge, so its dark side is cut into 48 disjoint slices stacked
over a fully lit moon. Slice _k_ holds the pixels that light between step
*k*−1 and step _k_, and switches off at _k_/48:

```css
opacity: clamp(0, (12 / 48 - var(--gp-progress)) * 10000000, 1);
```

The plates are also drawn **1/256 of a device pixel off the pixel grid** (`transform: translate(calc(1px / 256), calc(1px / 256))` on the shared plate rule, and `1px / 512` from `1.5dppx` and `1px / 768` from `2.5dppx`, because 1/256 of a CSS pixel lands on an edge again at 2x on odd device sizes). 128 art pixels on a 220px square is 1.72 screen pixels each, which puts the centres of four screen columns and four rows exactly on the edge between two art pixels; there `image-rendering: pixelated` picks a side by the last bit of the browser's arithmetic, and in Obsidian whole columns of the moon flipped between repaints. The shift moves every centre off every edge at any size and nothing visible. Pixel City 2 adds the same shift to its moves. Pixel City has none and was measured steady without it (0 changed pixels in 160 frames, where Moon phases with its shift taken off changed), so its plates were left alone. Give a new pixel-art theme the shift (DESIGN.md entry 25).

The threshold is written as a fraction, which is exact at a step, where a
rounded decimal can leave a sliver. The slope is **10000000, not
100**: a slice that fades over 1% of a session is half there for about 15 s of
every 31 s of a 25-minute focus, which would leave a mid-tone band under the
text about half the time. Nor is 10000 enough, which is what 0.7.6 first had:
the clock moves progress once a second, about 1/1500 of a 25-minute focus,
and then rests, so a fade 1/10000 of a session wide is a seventh of a tick, and
one step in seven rested inside it, part-switched, for a whole second. At ×10000000 a rest inside the fade is
one step in several thousand, and a browser's own arithmetic is no finer. The star waves keep the soft ×100 ramp: they lie in the dark
sky, where a half-faded star cannot hurt the text.

To re-render (Node only, from the repo root): `node art/moon-phases/render.mjs`.
With nothing changed, `git status` stays clean. It also writes `rules.css`, the
53 opacity rules, which is pasted whole into the theme block; a test compares
the two, and another stacks the plates at all 49 steps and compares every pixel
with what the drawing code draws.

### Blended text

Moon phases is the one theme whose text crosses a hard light/dark edge, so no
single ink reads on both sides. The text is white and drawn with
`mix-blend-mode: difference`: light on the dark side and the sky, dark on the
lit side, split at the edge, pixel by pixel.

- **The blend goes on `.gp-timer-content` itself.** That element is a stacking
  context, so it isolates its children: on the clock or the label the same
  declaration does nothing. Everything inside the container is blended as one
  group.
- **Inks are opaque `#ffffff`, both ink shadows `none`, the scrim 0.** Alpha
  costs contrast on both sides of the edge, a shadow is blended too and smears
  the inverted text, and a veil pulls the art toward the mid-tones. No ink may
  read `--text-*`. The total line's shared reveal stops at 0.8 opacity, so this
  theme raises it to 1.
- **The text zone.** Under the text every pixel is clearly light (relative
  luminance ≥ 0.50) or clearly dark (≤ 0.07). The zone is source pixels
  **x 20–108, y 32–96** (inclusive), measured from the real text in the pixel
  face; [art/moon-phases/README.md](art/moon-phases/README.md) has the table.
  It is set in the drawing code, and the plate tests hold it at every step.
- **Digits.** The face has no tabular figures, so our subset gives the ten
  digits one width and removes the kerning after them; a ticking clock would
  otherwise shift sideways.

**Overtime turns the blend off** and writes in plain inks, because it always
sits at one end of the session, on a single tone, and a red put through
`difference` comes out cyan on the lit side. After a focus (full moon): text
`#131a2b`, clock `#960018`, at least 5:1 on every lit tone under the text.
After a break (dark moon): the theme's white and the usual `#ff6b6b`. The
overtime clock is also smaller, `clamp(1.6rem, 21cqi, 2.8rem)` against the
shared `clamp(2rem, 26cqi, 3.5rem)`, so that `+99:59` stays inside the zone.

**Known limits.** The zone is not guaranteed for:

- the 150px compact square, where the small lines shrink less than the square
  does (the end time from 16px to 12.8px and the total from 17.6px to 15px,
  while the square loses a quarter) and the text reaches past the zone;
- a clock of 100 minutes or more (`120:00`, or overtime past `+99:59`), which
  reaches the limb and the sky;
- the `(+1 day)` suffix on the end time, which reaches past the zone on both
  sides at the 200px square (see the small lines, below).

Text past the zone lands on the sky or on the bolder detail near the limb.
While it is blended it reads on the sky, and contrast drops on the detail. In
overtime after a focus the blend is off and the inks are dark, so it does not:
`#960018` is about 2.2:1 on the sky and about 1.7:1 on the darkest limb tone,
and at `+100:00` or more the clock's outer edges lose contrast.

And after a break, `#ff6b6b` on the lightest dark tone (`#333f59`) is 3.79:1:
under 4.5, over the 3:1 that large text needs. It is the maintainer's choice of red.

The two small lines, the end time and the overtime total, are a step larger in
this theme than the shared sizes: a pixel face's digits at 12px are three or
four pixels wide. The cost is the `(+1 day)` suffix, which at the 200px square
reaches from source x 16 to 112, past the zone on both sides.

**The clock's reveal.** In this theme the running clock comes in as scan
lines: eight rows from the top in `0.4s steps(8, end)`, on hover or on the
touch peek, and back up when the pointer leaves. What is stepped is the height
of a mask over the clock (`mask-size`, with its `-webkit-` twin), so nothing
around it moves. It is not `clip-path`, which Obsidian's review flags. A fade would
pass through half-transparent text, which `difference` turns into a mid-tone,
so opacity only switches: on at once when the clock is shown, off after the
last row when it is hidden, and 0 at rest, so a change of theme mid-session
finds the clock already hidden. These are transitions, so nothing plays when
the panel opens. The mask's size is in percent: a length in `em` changes with
the font size and would be stepped then too, cutting a visible clock. And it is
not a registered number, which would crash older Obsidian installs on a zoom
(DESIGN.md, entry 27).
All of it sits inside `prefers-reduced-motion: no-preference`; under reduced
motion the shared opacity reveal stands. The overtime total keeps the shared
reveal.

**The font.** Pixelify Sans, SIL Open Font License 1.1, no Reserved Font Name
([OFL.txt](art/fonts/pixelify-sans/OFL.txt)). Cut to U+0020–007E by
[subset.sh](art/fonts/pixelify-sans/subset.sh), which keeps the variable weight
(400–700) and the copyright and licence records. Two edits follow the cut:
[redraw.py](art/fonts/pixelify-sans/redraw.py) draws a new `5`, because the
face's own is its `S` with the upper bowl closed and `Ends 15:30` read as
`18:30`, and [tabular.py](art/fonts/pixelify-sans/tabular.py) gives the digits
one width. The file is inlined in `main.js` and
registered per document with the `FontFace` API under the private family name
**"GP Pixelify Sans"**, so it cannot collide with an installed copy.
[moonPhasesFont.ts](moonPhasesFont.ts) is called when the view opens and again
when the panel changes window, since a pop-out is its own document. Characters
outside the subset, and a face that fails to load, fall back to the rounded
stack.

### The one appearance rule

**At `--gp-progress: 0` it must look like day. At `1` it must look like night.**
That is the whole shared metaphor, and it is deliberately a sentence rather than
a mechanism — Classic fades gradients, Frosted Glass mixes colours in `oklab`, Pixel City lights windows and Pixel City 2 runs a whole day of bitmaps. How you get there is yours.

**Moon phases is a deliberate exception.** It is night from start to end,
darkest at progress 0 and brightest at 1: the phase of the moon carries the
progress, not the time of day. It is not a licence for the next theme.

### Adding a theme

Two steps.

1. An entry in `THEMES` in [themes.ts](themes.ts) — `id: "Label"`. The id type,
   the default, the settings dropdown, the CSS class and the resolver all derive
   from it, so a missing entry is a compile error and the view needs no change.
2. A `.gp-theme-<id>` block in [styles.css](styles.css): declare the contract
   tokens above, and show your own `.gp-art` nodes. If your artwork needs new
   DOM, build it in `GentlePomoView.onOpen` beside the existing nodes and give
   it `gp-art`; if it is bitmaps, follow [Raster themes](#raster-themes).

**Never name another theme's classes.** Before 0.6.0, Frosted Glass hid
Classic's three layers by name, which is why "classic" was not really a theme at
all — it was whatever was left over. That pattern needs N × (N−1) rules; this
one needs one block per theme.

### A theme family

0.6.5 is the first release where a **redesign shipped beside the original rather
than over it** — Frosted Glass 2 is the glass rework of Frosted Glass, and both
are in the picker, because the maintainer wanted the shipped look to stay
available. It cost one registry entry and one CSS block, no migration and no
change to the view, which is the API working as advertised. Four things it
taught:

- **Two themes may share artwork nodes.** Frosted Glass 2 paints the same
  `.gp-glass-orbs` / `.gp-orb-1..3` / `.gp-glass-pane` / `.gp-glass-highlight`
  the view already builds, so neither needed new DOM. This is not a breach of
  "never name another theme's classes": those are **shared structure**, like
  `.gp-timer-shape`, and neither block mentions the other's `.gp-theme-*` class.
  Independence is about the theme classes, not about owning a node.
- **An id that is a prefix of another is legal, and every _text_ search about it
  is not.** `gp-theme-frosted-glass` is a prefix of `gp-theme-frosted-glass-2`.
  CSS matches class selectors as whole tokens, so the stylesheet is safe — but
  a test, script or grep that looks a theme class up as a substring silently
  matches the other theme's rules too. Use a boundary:
  `/gp-theme-frosted-glass(?![\w-])/`.
- **Keyframe names are global, so a theme carries its own copies.** Frosted
  Glass 2's orb drift is `gp-glass2-drift-1..3`, byte-identical to
  `gp-orb-drift-1..3` and duplicated on purpose: sharing them would mean
  deleting either theme's block breaks the other, which is the coupling a
  self-contained block exists to avoid. (`gp-gentle-pulse-glow` is the
  exception that proves the shape — it is a _shared_ animation several themes
  opt into by name, declared once outside every theme block.)
- **Not every rule for a theme lives in its block.** The mobile pulse swap and
  the overtime text-colour and orb-desaturation rules sit in shared sections,
  keyed by theme class; the reduced-motion rule sits beside its own block. Each
  of those exists **once per theme id** and had to be written twice — grouping
  the two frosted ids into one selector list would read as tidier and would
  couple the blocks again.

An old plugin version reading a theme id it does not know resolves it to
Classic (`resolveTheme`), so a user who downgrades sees the default rather than
an empty square.

### Two rules that are easy to get wrong

- **Pick exactly one smoothing route.** Either read the eased `--gp-progress`,
  or put your own `transition` on the thing you animate. The view
  already eases `--gp-progress` over 0.8s, so doing both doubles every skip and
  reset to roughly 1.6s. **Never put a `transition` on `--gp-progress` itself**,
  or on any property registered with `@property`: zooming while one runs
  crashes older Obsidian installs (DESIGN.md, entry 27).
- **Gate any animation you add on `prefers-reduced-motion`.** A theme-scoped
  selector out-specifies the shared `animation: none` block, so an ungated
  animation re-enables motion for exactly the people who turned it off — with no
  error and nothing visible on your own machine. This has already shipped here
  once; see the wrapper on the mobile frosted pulse. The same selector
  out-ranks the shared overtime glow, so a theme that swaps the pulse must also
  exclude `.gp-state-overtime` — and if you write your rule by copying another
  theme's, read the original first: Frosted Glass 2's swap was a copy, and it
  inherited a missing exclusion that had been live since 0.3.2. Both traps are
  [DESIGN.md](DESIGN.md) register entry 11.

See [DESIGN.md](DESIGN.md) for the rules governing the rest of the stylesheet.
