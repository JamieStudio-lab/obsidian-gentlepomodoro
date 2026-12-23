/**
 * Turns the approved scene (scene.js + journey.js) into what the plugin ships.
 *
 *   node art/pixel-city-2/render.mjs [outDir]     default: art/pixel-city-2/plates
 *
 * It writes one plate per picture, `rules.css` (pasted whole into the Pixel
 * City 2 block of styles.css), `manifest.json`, and `layers.ts`: with the
 * default folder that last one goes to pixelCity2Art.ts in the repo root. The
 * scene is run as it is and never re-implemented. See README.md.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { constants } from "node:zlib";
import prettier from "prettier";
import { encodeIndexed } from "../moon-phases/png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const defaultDir = resolve(here, "plates");
const outDir = resolve(process.argv[2] ?? defaultDir);
const layersFile =
  outDir === defaultDir ? resolve(root, "pixelCity2Art.ts") : resolve(outDir, "layers.ts");

const N = 128;
/**
 * A switch is part-way for 1 / SLOPE of a session. Progress moves once a
 * second and then RESTS, so a gentle ramp would leave a half-switched picture
 * on screen for a whole second (art/moon-phases/render.mjs has the arithmetic).
 */
const SLOPE = 10000000;
/**
 * Clear art pixels between a moving picture and its plate's top left. A plate
 * moved by part of a screen pixel has its outer edge softened by the browser,
 * and with no margin that edge is the picture's own first row and column: the
 * moon's rim came out grey.
 */
const MARGIN = 2;
/** Things that would run backwards on a break, so the theme hides them there. */
const FOCUS_ONLY = /^(birds|smoke)-/;
/** Pictures that replace each other: each switches off once the next is fully in. */
const SERIES = /^(sky|city|cloud-a|cloud-b|sun)-\d+$/;

const run = (file, ...names) => new Function(...names, readFileSync(resolve(here, file), "utf8"));
const journey = run("journey.js")();
const { layers } = run("scene.js", "JOURNEY")(journey);

// ===== plates =====

/**
 * Each picture on a full 128 x 128 plate. A small image placed by percentages
 * is snapped to whole screen pixels by the browser and leaves the art grid; a
 * full plate moved by a share of itself cannot. A picture that moves sits by
 * the plate's top left and CSS carries it; the rest is drawn where it belongs.
 */
function plateOf(layer) {
  const [dx, dy] = isMoving(layer)
    ? [MARGIN, fixedY(layer) ?? MARGIN]
    : [layer.x ?? 0, layer.y ?? 0];
  const rgba = new Uint8ClampedArray(N * N * 4);
  layer.px.forEach((colour, i) => {
    const x = (i % layer.w) + dx;
    const y = Math.floor(i / layer.w) + dy;
    if (colour < 0 || x < 0 || y < 0 || x >= N || y >= N) return;
    rgba.set([colour >> 16, (colour >> 8) & 255, colour & 255, 255], (y * N + x) * 4);
  });
  // The dithered skies repeat every few pixels, which only a real search for
  // repeats can use: half the size of the moon's setting. The price is that the
  // bytes may differ between machines (the pixels cannot), so the test compares
  // pixels.
  return encodeIndexed(N, N, rgba, constants.Z_DEFAULT_STRATEGY);
}

function isMoving(layer) {
  return typeof layer.pos === "function";
}

/** The row of something that only travels sideways, or null. */
function fixedY(layer) {
  const rows = new Set(samples(...span(layer)).map((p) => layer.pos(p)[1]));
  return rows.size === 1 ? [...rows][0] : null;
}

/** The part of the session a layer can be seen in. */
function span(layer) {
  return [layer.in ? layer.in[0] : 0, layer.out ? layer.out[1] : 1];
}

function samples(from, to, count = 1200) {
  // The far end of a hard switch is already gone, so it is not sampled.
  return Array.from({ length: count }, (_, i) => from + ((to - from) * (i + 0.5)) / count);
}

const files = new Map(); // layer id -> plate file name, shared by equal pictures
const plates = new Map(); // plate file name -> bytes
for (const layer of layers) {
  const png = plateOf(layer);
  const twin = [...plates].find(([, bytes]) => bytes.equals(png));
  const file = twin ? twin[0] : `${layer.id}.png`;
  if (!twin) plates.set(file, png);
  files.set(layer.id, file);
}

// ===== rules =====

const P = "var(--gp-progress)";
const num = (v) => String(Number(v.toFixed(6)));
const clamp01 = (inner) => `clamp(0, ${inner}, 1)`;
const minus = (a) => (a === 0 ? P : `(${P} - ${num(a)})`);
const over = (width) => (num(width) === "1" ? "" : ` / ${num(width)}`);
const times = (step) => (num(step) === "1" ? "" : ` * ${num(step)}`);

const fadeIn = ([a, b]) =>
  b - a < 1e-9 ? clamp01(`${minus(a)} * ${SLOPE} + 1`) : clamp01(`${minus(a)}${over(b - a)}`);
const fadeOut = ([a, b]) =>
  b - a < 1e-9
    ? clamp01(`(${num(a)} - ${P}) * ${SLOPE}`)
    : clamp01(`(${num(b)} - ${P})${over(b - a)}`);

function opacityOf(layer, index) {
  let out = layer.out;
  const series = SERIES.exec(layer.id)?.[1];
  const next =
    series && layers.slice(index + 1).find((other) => SERIES.exec(other.id)?.[1] === series);
  if (next && !(out && out[0] <= next.in[1])) out = [next.in[1], next.in[1]];
  const parts = [layer.in && fadeIn(layer.in), out && fadeOut(out)].filter(Boolean);
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0] : `calc(${parts.join(" * ")})`;
}

/** Straight pieces, [[p, value], ...], as one sum the browser rounds to a whole pixel. */
function pathRule(points) {
  let out = num(points[0][1] - MARGIN);
  for (let i = 1; i < points.length; i++) {
    const [a, from] = points[i - 1];
    const [b, to] = points[i];
    const step = Number((to - from).toFixed(6));
    if (step === 0) continue;
    out += ` ${step < 0 ? "-" : "+"} ${clamp01(`${minus(a)}${over(b - a)}`)}${times(Math.abs(step))}`;
  }
  return `calc(${out})`;
}

const at = (points, p) => {
  let value = points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [a, from] = points[i - 1];
    const [b, to] = points[i];
    value += Math.max(0, Math.min(1, (p - a) / (b - a))) * (to - from);
  }
  return value;
};

/** Half a pixel, with room for the last bit of the arithmetic: a tie may fall either way. */
const TIE = 0.5 + 1e-6;

const furthestOff = (points, layer, axis) =>
  Math.max(...samples(...span(layer)).map((p) => Math.abs(at(points, p) - layer.pos(p)[axis])));

/** Throws unless the pieces round to the drawing's own positions. */
function checked(points, layer, axis) {
  const off = furthestOff(points, layer, axis);
  if (off > TIE) throw new Error(`${layer.id} is ${off} px off its path`);
  return points;
}

/**
 * The fewest straight pieces that round to the drawing's positions. Each round
 * lengthens every line found so far by one piece, at a few slopes and lengths,
 * and keeps the ones that got furthest.
 */
function fit(layer, axis) {
  const [from, to] = span(layer);
  const straight = [from, to].map((p) => [p, layer.pos(p)[axis]]);
  if (furthestOff(straight, layer, axis) <= TIE) return straight;
  const want = samples(from, to).map((p) => [p, layer.pos(p)[axis]]);
  const slack = 0.4999;
  let lines = [-0.4999, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.4999].map((d) => ({
    next: 0,
    points: [[from, want[0][1] + d]],
  }));
  for (let pieces = 1; pieces <= 12; pieces++) {
    const grown = new Map(); // one line per place it got to
    for (const { next, points } of lines) {
      const [a, start] = points[points.length - 1];
      let low = -Infinity;
      let high = Infinity;
      for (let i = next; i < want.length; i++) {
        const run = want[i][0] - a;
        low = Math.max(low, (want[i][1] - slack - start) / run);
        high = Math.min(high, (want[i][1] + slack - start) / run);
        if (low > high) break;
        const end = i === want.length - 1 ? to : want[i][0];
        for (const share of [0, 0.25, 0.5, 0.75, 1]) {
          const value = start + (low + (high - low) * share) * (end - a);
          if (!Number.isFinite(value)) continue;
          const place = `${i} ${value.toFixed(2)}`;
          if (!grown.has(place))
            grown.set(place, { next: i + 1, points: [...points, [end, value]] });
        }
      }
    }
    const done = [...grown.values()].find((line) => line.next === want.length);
    if (done) return checked(done.points, layer, axis);
    lines = [...grown.values()].sort((x, y) => y.next - x.next).slice(0, 1500);
  }
  throw new Error(`${layer.id}: no short path found`);
}

const find = (id) => layers.find((layer) => layer.id === id);
const sunPath = (axis) => {
  const shift = find("sun-0").pos(0)[axis] - journey.sun.path[0][axis + 1];
  return checked(
    journey.sun.path.map((point) => [point[0], point[axis + 1] + shift]),
    find("sun-0"),
    axis
  );
};
const drift = (id) => {
  const [first, last] = [0, 1].map((p) => find(id).pos(p)[0]);
  return checked(
    [
      [0, first],
      [1, last],
    ],
    find(id),
    0
  );
};
const moonPath = (axis) => {
  const shift = find("moon").pos(1)[axis] - journey.moon.path.at(-1)[axis + 1];
  return checked(
    journey.moon.path.map((point) => [point[0], point[axis + 1] + shift]),
    find("moon"),
    axis
  );
};

/** Worked out once for the pictures that share them. */
const shared = {
  "--gp-city-sun-x": pathRule(sunPath(0)),
  "--gp-city-sun-y": pathRule(sunPath(1)),
  "--gp-city-cloud-a-x": pathRule(drift("cloud-a-0")),
  "--gp-city-cloud-b-x": pathRule(drift("cloud-b-0")),
};

function movesOf(layer) {
  if (!isMoving(layer)) return {};
  if (layer.id.startsWith("sun-"))
    return { "--gp-city-x": "var(--gp-city-sun-x)", "--gp-city-y": "var(--gp-city-sun-y)" };
  const cloud = /^cloud-[ab]/.exec(layer.id)?.[0];
  if (cloud) return { "--gp-city-x": `var(--gp-city-${cloud}-x)` };
  if (layer.id === "moon")
    return { "--gp-city-x": pathRule(moonPath(0)), "--gp-city-y": pathRule(moonPath(1)) };
  const moves = { "--gp-city-x": pathRule(fit(layer, 0)) };
  if (fixedY(layer) === null) moves["--gp-city-y"] = pathRule(fit(layer, 1));
  return moves;
}

const block = (selector, body) =>
  `${selector} {\n${Object.entries(body)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n")}\n}\n`;

const T = ".gp-theme-pixel-city-2";
const cls = (id) => `gp-pixel-city-2-${id}`;
const rules = [block(`${T} .gp-timer-shape`, shared)];
for (const [index, layer] of layers.entries()) {
  const opacity = opacityOf(layer, index);
  const body = { ...(opacity ? { opacity } : {}), ...movesOf(layer) };
  if (Object.keys(body).length) rules.push(block(`${T} .${cls(layer.id)}`, body));
}
rules.push(
  block(
    layers
      .filter((layer) => FOCUS_ONLY.test(layer.id))
      .map((layer) => `${T} .gp-mode-break .${cls(layer.id)}`)
      .join(",\n"),
    { opacity: 0 }
  )
);

// ===== the import list =====

const camel = (file) => file.replace(".png", "").replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const module = `/**
 * The Pixel City 2 plates, in stacking order, bottom first.
 *
 * GENERATED by art/pixel-city-2/render.mjs: do not edit by hand.
 *
 * Each import is a PNG that @rollup/plugin-url inlines as a base64 data URL
 * (rollup.config.mjs, \`limit: Infinity\`), the route the three audio cues
 * already take, and the ONLY one that reaches users. Obsidian installs exactly
 * three files, manifest.json / main.js / styles.css, and manifest.json has no
 * field to declare more; a loose image beside them works on the dev machine
 * and is silently missing for everyone who installs from the catalog. That
 * failure cannot be found by testing locally, which is why it is written down
 * here rather than left to be rediscovered.
 *
 * The class names are what the Pixel City 2 block in styles.css moves on
 * --gp-progress; the view builds one <img> per entry, in this order, and
 * nothing else about the theme lives in TypeScript. Two entries may share a
 * picture. tests/pixelCity2Art.test.ts keeps the list, the files, the
 * stylesheet and the drawing in step.
 */
${[...plates.keys()].map((file) => `import ${camel(file)} from "./art/pixel-city-2/plates/${file}";`).join("\n")}

export interface PixelCity2Layer {
  /** The plate's own class; the view adds \`gp-art gp-pixel-city-2\` to it. */
  readonly cls: string;
  /** A data URL once bundled. */
  readonly src: string;
}

export const PIXEL_CITY_2_LAYERS: readonly PixelCity2Layer[] = [
${layers.map((layer) => `  { cls: "${cls(layer.id)}", src: ${camel(files.get(layer.id))} },`).join("\n")}
];
`;

const manifest = {
  slope: SLOPE,
  layers: layers.map((layer) => ({ id: layer.id, file: files.get(layer.id) })),
};

// ===== write =====

const config = await prettier.resolveConfig(resolve(root, "styles.css"));
const pretty = (text, parser) => prettier.format(text, { ...config, parser });

mkdirSync(outDir, { recursive: true });
// A renamed layer leaves no orphan. Only in our own folder: one given on the
// command line may hold anything.
if (outDir === defaultDir) {
  for (const old of readdirSync(outDir)) if (old.endsWith(".png")) rmSync(resolve(outDir, old));
}
for (const [file, bytes] of plates) writeFileSync(resolve(outDir, file), bytes);
const css = await pretty(rules.join("\n"), "css");
writeFileSync(resolve(outDir, "rules.css"), css);
writeFileSync(resolve(outDir, "manifest.json"), await pretty(JSON.stringify(manifest), "json"));
writeFileSync(layersFile, await pretty(module, "typescript"));

const total = [...plates.values()].reduce((sum, bytes) => sum + bytes.length, 0);
process.stdout.write(
  `${layers.length} layers, ${plates.size} plates, ${total} bytes; rules ${css.length} bytes\n`
);
