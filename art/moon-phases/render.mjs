/**
 * Cuts the approved moon (factory.js) into the plates the plugin ships.
 *
 *   node art/moon-phases/render.mjs [outDir]     default: art/moon-phases/plates
 *
 * The factory is run as it is, never edited and never re-implemented: every
 * pixel below is one it drew. See README.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeIndexed } from "./png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(process.argv[2] ?? resolve(here, "plates"));

const N = 128;
/** Shadow steps over a session. */
const M = 48;
/** Wave w >= 1 appears at STAR_THRESHOLDS[w]; stars-0 is always there, so entry 0 is unused. */
const STAR_THRESHOLDS = [0, 0.1, 0.28, 0.46, 0.64, 0.82];
/** The text zone in factory.js (`zx`, `zy`), edges inclusive. */
const ZONE = { x0: 20, y0: 32, x1: 108, y1: 96 };
/**
 * A slice is part-transparent for 1 / SLOPE of a session: a step, not a fade.
 * The clock moves progress once a second, about 1 / 1500 of a 25-minute focus
 * a time, and then rests: at 10000 one crossing in seven rested inside the
 * fade for a whole second, a sliver of grey pixels on the edge that came and
 * went. At this slope a rest inside it is one crossing in several thousand.
 */
const SLOPE = 10000000;
/** Stars may fade: nothing in the dark sky is under the text. */
const STAR_SLOPE = 100;

const source = readFileSync(resolve(here, "factory.js"), "utf8");
const starLiteral = /var ST = (\[[\s\S]*?\]);/g;
const found = [...source.matchAll(starLiteral)];
if (found.length !== 1)
  throw new Error(`expected one star list in factory.js, got ${found.length}`);
/** The factory's stars: [x, y, size, threshold]. */
const STARS = new Function(`return ${found[0][1]};`)();

/**
 * The factory with its star list handed in, so it can draw any of the stars.
 * One run serves every picture: working out the moon is the slow part.
 */
const shown = [];
const draw = new Function("shown", source.replace(starLiteral, "var ST = shown;"))(shown);
function picture(p, stars) {
  shown.splice(0, shown.length, ...stars);
  const image = { data: new Uint8ClampedArray(N * N * 4) };
  draw({ createImageData: () => image, putImageData: () => {} }, p);
  return image.data;
}

const same = (a, b, i) => [0, 1, 2, 3].every((c) => a[i * 4 + c] === b[i * 4 + c]);
const copyPixel = (to, from, i) => to.set(from.subarray(i * 4, i * 4 + 4), i * 4);

const lit = picture(1, []);
const dark = picture(0, []);

/** Plate name -> RGBA, bottom to top. */
const plates = new Map([["base", lit]]);

// Stars. Each is found by drawing it alone, so its pixels need no knowledge of
// how the factory draws a star.
const waveOf = (t) =>
  t === 0 ? 0 : Math.max(1, STAR_THRESHOLDS.slice(1).filter((s) => s <= t).length);
const waves = STAR_THRESHOLDS.map(() => ({ rgba: new Uint8ClampedArray(N * N * 4), stars: 0 }));
const starAt = new Map();
STARS.forEach((star, s) => {
  const alone = picture(1, [star]);
  const wave = waves[waveOf(star[3])];
  wave.stars++;
  for (let i = 0; i < N * N; i++) {
    if (same(alone, lit, i)) continue;
    if (starAt.has(i)) throw new Error(`stars ${starAt.get(i)} and ${s} overlap at pixel ${i}`);
    starAt.set(i, s);
    copyPixel(wave.rgba, alone, i);
  }
});
waves.forEach((wave, w) => plates.set(`stars-${w}`, wave.rgba));

// Shadow. With no stars, a pixel that differs between p = 0 and p = 1 is one
// the light reaches during the session; slice k gets those it reaches at step
// k, in their unlit colour. The factory says when: a pixel is lit once it has
// its p = 1 colour. (A pixel whose lit and unlit colours were equal would look
// the same either way and need no slice. The two ramps share no colour, so
// there is none.)
const pending = new Set();
for (let i = 0; i < N * N; i++) if (!same(dark, lit, i)) pending.add(i);
for (let k = 1; k <= M; k++) {
  const now = picture(k / M, []);
  const slice = new Uint8ClampedArray(N * N * 4);
  for (const i of pending) {
    if (same(now, lit, i)) {
      copyPixel(slice, dark, i);
      pending.delete(i);
    } else if (!same(now, dark, i)) {
      throw new Error(`pixel ${i} is neither lit nor unlit at step ${k}`);
    }
  }
  plates.set(`shadow-${String(k).padStart(2, "0")}`, slice);
}
if (pending.size) throw new Error(`${pending.size} pixels never lit`);

// The rules for styles.css. `k / 48` stays a fraction so the threshold is exact.
const rule = (name, opacity) =>
  `.gp-theme-moon-phases .gp-moon-phases-${name} {\n  opacity: clamp(0, ${opacity}, 1);\n}\n`;
const rules = [...plates.keys()].flatMap((name) => {
  const [kind, n] = name.split("-");
  if (kind === "shadow") {
    return [rule(name, `(${Number(n)} / ${M} - var(--gp-progress)) * ${SLOPE}`)];
  }
  if (kind === "stars" && n !== "0") {
    return [rule(name, `(var(--gp-progress) - ${STAR_THRESHOLDS[n]}) * ${STAR_SLOPE}`)];
  }
  return []; // the base and stars-0 never change
});

const manifest = `{
  "M": ${M},
  "starThresholds": [${STAR_THRESHOLDS.join(", ")}],
  "zone": { "x0": ${ZONE.x0}, "y0": ${ZONE.y0}, "x1": ${ZONE.x1}, "y1": ${ZONE.y1} },
  "slope": ${SLOPE}
}
`;

/** The plates stacked as the panel stacks them at p = 0, 0.25, 0.5, 0.75 and 1, at 2x. */
function previewStrip() {
  const scale = 2;
  const gap = 8;
  const steps = [0, 0.25, 0.5, 0.75, 1];
  const width = steps.length * N * scale + (steps.length - 1) * gap;
  const height = N * scale;
  const strip = new Uint8ClampedArray(width * height * 4);
  steps.forEach((p, s) => {
    const stack = [...plates].filter(([name]) => {
      const [kind, n] = name.split("-");
      if (kind === "shadow") return p < Number(n) / M;
      return kind === "base" || p >= STAR_THRESHOLDS[n];
    });
    const picture = new Uint8ClampedArray(N * N * 4);
    for (const [, rgba] of stack) {
      for (let i = 0; i < N * N; i++) if (rgba[i * 4 + 3]) copyPixel(picture, rgba, i);
    }
    const left = s * (N * scale + gap);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < N * scale; x++) {
        const i = (Math.floor(y / scale) * N + Math.floor(x / scale)) * 4;
        strip.set(picture.subarray(i, i + 4), (y * width + left + x) * 4);
      }
    }
  });
  return encodeIndexed(width, height, strip);
}

mkdirSync(outDir, { recursive: true });
const sizes = [...plates].map(([name, rgba]) => {
  const png = encodeIndexed(N, N, rgba);
  writeFileSync(resolve(outDir, `${name}.png`), png);
  return { name, bytes: png.length };
});
writeFileSync(resolve(outDir, "manifest.json"), manifest);
writeFileSync(resolve(outDir, "rules.css"), rules.join("\n"));
writeFileSync(resolve(outDir, "preview.png"), previewStrip());

const total = sizes.reduce((sum, s) => sum + s.bytes, 0);
const largest = sizes.reduce((a, b) => (b.bytes > a.bytes ? b : a));
process.stdout.write(
  `${sizes.length} plates, ${total} bytes; largest ${largest.name}.png, ${largest.bytes} bytes\n` +
    `stars per wave: ${waves.map((w) => w.stars).join(", ")}\n`
);
