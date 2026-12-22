import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { PIXEL_CITY_LAYERS } from "../pixelCityArt";
import { namesClass, parseRules, stripComments } from "./cssRules";
import { decodeIndexed } from "./pngIndexed";

/**
 * The Pixel City plates, held to the approved drawing. The scene is run here
 * on its own, not through render.mjs; the plates are decoded; and the rules in
 * styles.css are worked out as the browser would, then the plates are stacked
 * and compared with the drawing. A fault in how the generator cuts, times or
 * moves a picture shows up as a picture that differs.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const artDir = resolve(root, "art/pixel-city");
const platesDir = resolve(artDir, "plates");
const css = stripComments(readFileSync(resolve(root, "styles.css"), "utf8"));
const rules = parseRules(css);
const source = readFileSync(resolve(root, "pixelCityArt.ts"), "utf8");

const T = ".gp-theme-pixel-city";
const SHARED = `${T} .gp-pixel-city`;
const SIZE = 128;

// ===== the drawing =====

interface Layer {
  id: string;
  w: number;
  h: number;
  px: ArrayLike<number>;
  x?: number;
  y?: number;
  in?: [number, number];
  out?: [number, number];
  pos?: (p: number) => [number, number];
}

const run = (file: string, ...names: string[]): ((...args: unknown[]) => unknown) =>
  new Function(...names, readFileSync(resolve(artDir, file), "utf8")) as (
    ...args: unknown[]
  ) => unknown;
const { layers } = run("scene.js", "JOURNEY")(run("journey.js")()) as { layers: Layer[] };

const clamp = (lo: number, v: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const at = (l: Layer, p: number): [number, number] => (l.pos ? l.pos(p) : [l.x ?? 0, l.y ?? 0]);

/** The drawing's own opacity, from its times. */
function drawn(l: Layer, p: number): number {
  let o = 1;
  if (l.in)
    o *= l.in[1] > l.in[0] ? clamp(0, (p - l.in[0]) / (l.in[1] - l.in[0]), 1) : +(p >= l.in[0]);
  if (l.out)
    o *=
      l.out[1] > l.out[0] ? clamp(0, (l.out[1] - p) / (l.out[1] - l.out[0]), 1) : +(p < l.out[0]);
  return o;
}

// ===== the stylesheet, worked out =====

const cls = (id: string): string => `gp-pixel-city-${id}`;

/** The one rule with exactly this selector and no media query around it. */
function rule(selector: string, context: string[] = []): string {
  const found = rules.filter((r) => r.sel === selector && r.context.join() === context.join());
  expect(found.length, `${selector} inside [${context.join()}]`).toBe(1);
  return found[0].body;
}

function declaration(body: string, name: string): string | null {
  const all = [...body.matchAll(new RegExp(`(?:^|[\\s;])${name}:\\s*([^;]+);`, "g"))];
  expect(all.length, name).toBeLessThanOrEqual(1);
  return all.length ? all[0][1].replace(/\s+/g, " ") : null;
}

/** A calc() of numbers, clamp() and --gp-progress as a function of progress. */
function compile(value: string): (p: number) => number {
  const js = value
    .replace(/var\(--gp-progress\)/g, "p")
    .replace(/\bcalc\(/g, "(")
    .replace(/\bclamp\(/g, "clamp(");
  expect(js, "a value the test cannot read").toMatch(/^(?:clamp|[p\d.,()+\-*/\s])+$/);
  const f = new Function("p", "clamp", `return (${js});`) as (p: number, c: typeof clamp) => number;
  return (p) => f(p, clamp);
}

/** What an `<integer>` registration does to a calc(): the nearest, a half up. */
const round = (v: number): number => Math.floor(v + 0.5);

const shape = rule(`${T} .gp-timer-shape`);
const shared = new Map(
  ["sun-x", "sun-y", "cloud-a-x", "cloud-b-x"].map((n) => {
    const name = `--gp-city-${n}`;
    const value = declaration(shape, name);
    if (value === null) throw new Error(`${name} is not set on the shape`);
    return [`var(${name})` as string, compile(value)] as const;
  })
);

interface Styled {
  opacity: (p: number) => number;
  /** In art pixels, before and after the browser rounds it. */
  path: (p: number) => [number, number];
  move: (p: number) => [number, number];
}

function styled(id: string): Styled {
  const own = rules.filter((r) => r.sel === `${T} .${cls(id)}`);
  expect(own.length, `rules for ${id}`).toBeLessThanOrEqual(1);
  const body = own[0]?.body ?? "";
  const axis = (name: string): ((p: number) => number) => {
    const value = declaration(body, name);
    return value === null ? () => 0 : (shared.get(value) ?? compile(value));
  };
  const opacity = declaration(body, "opacity");
  const [x, y] = [axis("--gp-city-x"), axis("--gp-city-y")];
  return {
    opacity: opacity === null ? () => 1 : compile(opacity),
    path: (p) => [x(p), y(p)],
    move: (p) => [round(x(p)), round(y(p))],
  };
}

// ===== the plates, through the list the view builds =====

const imports = new Map(
  [
    ...source.matchAll(/^import (\w+) from "\.\/art\/pixel-city\/plates\/([a-z0-9-]+\.png)";$/gm),
  ].map((m) => [m[1], m[2]] as const)
);
const listed = [...source.matchAll(/\{ cls: "gp-pixel-city-([a-z0-9-]+)", src: (\w+) \}/g)].map(
  (m) => ({ id: m[1], file: imports.get(m[2]) ?? "" })
);
const bytesOf = (file: string): Buffer => readFileSync(resolve(platesDir, file));
const pictures = new Map([...imports.values()].map((f) => [f, decodeIndexed(bytesOf(f))] as const));

interface Sprite {
  /** x, y, r, g, b of every pixel that is not clear. */
  spots: number[];
}
const sprites: Sprite[] = listed.map(({ file }) => {
  const rgba = pictures.get(file)?.rgba ?? new Uint8Array(0);
  const spots: number[] = [];
  for (let i = 0; i < rgba.length / 4; i++)
    if (rgba[i * 4 + 3])
      spots.push(i % SIZE, Math.floor(i / SIZE), rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return { spots };
});
const styles = listed.map(({ id }) => styled(id));

function lay(out: Float64Array, spots: number[], dx: number, dy: number, a: number): void {
  for (let i = 0; i < spots.length; i += 5) {
    const [x, y] = [spots[i] + dx, spots[i + 1] + dy];
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
    const o = (y * SIZE + x) * 3;
    for (let c = 0; c < 3; c++) out[o + c] += (spots[i + 2 + c] - out[o + c]) * a;
  }
}

const panel = (p: number): Float64Array => {
  const out = new Float64Array(SIZE * SIZE * 3);
  sprites.forEach(({ spots }, i) => {
    const a = styles[i].opacity(p);
    if (a > 0) lay(out, spots, ...styles[i].move(p), a);
  });
  return out;
};

const ink = layers.map((l) => {
  const spots: number[] = [];
  for (let i = 0; i < l.px.length; i++) {
    const v = l.px[i];
    if (v >= 0) spots.push(i % l.w, Math.floor(i / l.w), v >> 16, (v >> 8) & 255, v & 255);
  }
  return spots;
});
const drawing = (p: number): Float64Array => {
  const out = new Float64Array(SIZE * SIZE * 3);
  layers.forEach((l, i) => {
    const a = drawn(l, p);
    if (a > 0) lay(out, ink[i], ...at(l, p), a);
  });
  return out;
};

/** The first column (0) or row (1) with something drawn in it. */
const first = (spots: number[], k: number): number =>
  spots.reduce((least, v, n) => (n % 5 === k ? Math.min(least, v) : least), SIZE);

const moments = (n: number): number[] => Array.from({ length: n }, (_, i) => i / (n - 1));

describe("the plate list", () => {
  it("is the drawing's layers, bottom to top", () => {
    expect(PIXEL_CITY_LAYERS.map((l) => l.cls)).toEqual(layers.map((l) => cls(l.id)));
    expect(listed.map((l) => cls(l.id))).toEqual(PIXEL_CITY_LAYERS.map((l) => l.cls));
    expect(new Set(PIXEL_CITY_LAYERS.map((l) => l.cls)).size).toBe(114);
  });

  it("imports every plate file on disk exactly once, and nothing else", () => {
    const onDisk = readdirSync(platesDir).filter((f) => f.endsWith(".png"));
    expect([...imports.values()].sort()).toEqual(onDisk.sort());
    expect(source.match(/^import /gm)?.length).toBe(onDisk.length);
    const used = new Set(listed.map((l) => l.file));
    expect([...used].sort(), "a plate no layer shows").toEqual(onDisk.sort());
  });

  it("resolves every plate to a non-empty source", () => {
    for (const layer of PIXEL_CITY_LAYERS) {
      expect(typeof layer.src, layer.cls).toBe("string");
      expect(layer.src.length, layer.cls).toBeGreaterThan(0);
    }
  });

  it("is what the view builds", () => {
    const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8");
    expect(view).toContain("for (const layer of PIXEL_CITY_LAYERS)");
    expect(view).toContain("cls: `gp-art gp-pixel-city ${layer.cls}`");
    expect(view).toContain("src: layer.src");
  });

  it("is bundled into main.js by rollup", () => {
    const rollup = readFileSync(resolve(root, "rollup.config.mjs"), "utf8");
    expect(rollup).toMatch(/include:\s*\[[^\]]*"\*\*\/\*\.png"/);
  });
});

describe("the drawing", () => {
  // If this is red, a file was edited or reformatted. The generator and the
  // tests both run these files, so nothing else here can see a change to them.
  // Only one the maintainer has approved by eye may update a hash.
  it("is the approved one, unedited", () => {
    for (const [file, hash] of [
      ["scene.js", "17957365b8bf64fb7fcaebd09ab7a93c6cf86933fc510559a7313fc693897f7a"],
      ["journey.js", "edc4eed91bdf3fe768b669ddff3826451988b8326d0b6926af8b39d7d1d6183a"],
    ])
      expect(
        createHash("sha256")
          .update(readFileSync(resolve(artDir, file)))
          .digest("hex"),
        file
      ).toBe(hash);
  });
});

describe("the plate files", () => {
  // Every byte is base64-expanded by a third and shipped inside main.js to
  // every device, whatever its theme.
  it("are 128 x 128 indexed PNGs inside 90 KB", () => {
    let total = 0;
    for (const [file, { width, height }] of pictures) {
      const bytes = bytesOf(file);
      expect(bytes[25], `${file} colour type`).toBe(3);
      expect({ width, height }, file).toEqual({ width: SIZE, height: SIZE });
      total += bytes.length;
    }
    expect(total).toBeLessThan(90 * 1024);
  });

  it("carry no palette entry that no pixel uses, and no half-clear pixel", () => {
    for (const [file, { rgba, unusedPalette }] of pictures) {
      expect(unusedPalette, file).toEqual([]);
      for (let i = 3; i < rgba.length; i += 4)
        if (rgba[i] !== 0 && rgba[i] !== 255) throw new Error(`${file} has alpha ${rgba[i]}`);
    }
  });

  // Pixels, not bytes: these plates use zlib's own search for repeats, whose
  // output may differ between machines (art/pixel-city/render.mjs).
  it("are reproducible, with their rules and their list", () => {
    const out = mkdtempSync(join(tmpdir(), "gp-pixel-city-"));
    try {
      // A folder someone gives it may hold their own pictures.
      writeFileSync(join(out, "theirs.png"), "x");
      execFileSync(process.execPath, [resolve(artDir, "render.mjs"), out]);
      expect(readFileSync(join(out, "theirs.png"), "utf8")).toBe("x");
      const fresh = readdirSync(out).filter((f) => f !== "theirs.png");
      expect(fresh.filter((f) => f.endsWith(".png")).sort()).toEqual([...pictures.keys()].sort());
      for (const [file, { rgba }] of pictures) {
        const again = decodeIndexed(readFileSync(join(out, file))).rgba;
        expect(Buffer.compare(Buffer.from(again), Buffer.from(rgba)), file).toBe(0);
      }
      const text = (path: string): string => readFileSync(path, "utf8");
      for (const file of ["rules.css", "manifest.json"])
        expect(text(join(out, file)), file).toBe(text(resolve(platesDir, file)));
      expect(text(join(out, "layers.ts"))).toBe(source);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("the panel, worked out from the stylesheet", () => {
  it("carries the generator's rules, whole", () => {
    const generated = readFileSync(resolve(platesDir, "rules.css"), "utf8");
    expect(readFileSync(resolve(root, "styles.css"), "utf8")).toContain(generated);
  });

  it("composes to the drawing at 101 moments of a session", () => {
    // The ends, and 99 moments that are no round number: at a round one a path
    // can be exactly half-way between two pixels, where either is right.
    for (const p of moments(101).map((m) => (m === 0 || m === 1 ? m : m + 0.0037))) {
      const [got, want] = [panel(p), drawing(p)];
      let most = 0;
      for (let i = 0; i < got.length; i++) most = Math.max(most, Math.abs(got[i] - want[i]));
      expect(most, `at ${p}`).toBeLessThanOrEqual(2);
    }
  });

  it("puts every moving picture where the drawing does", () => {
    const moving = layers.map((l, i) => [l, i] as const).filter(([l]) => l.pos);
    expect(moving.length).toBeGreaterThan(30);
    for (const [l, i] of moving) {
      // Before rounding, so that a tie between two pixels (which may fall
      // either way) can be told from a wrong path. The birds, the smoke and
      // the cat's walk are straight pieces fitted to the drawing.
      const tie = /^(sun|moon|cloud)/.test(l.id) ? 1e-6 : 0.05;
      // Where the plate holds it: the margin, and the row of what only
      // travels sideways.
      const [left, top] = [0, 1].map((k) => first(sprites[i].spots, k) - first(ink[i], k));
      for (const p of moments(1001)) {
        if (drawn(l, p) === 0) continue;
        const [px, py] = styles[i].path(p);
        const exact = [px + left, py + top];
        at(l, p).forEach((want, axis) =>
          expect(Math.abs(exact[axis] - want), `${l.id} at ${p}`).toBeLessThanOrEqual(0.5 + tie)
        );
      }
    }
  });

  // The browser softens the outer edge of a plate it moves by part of a screen
  // pixel. Seen in Obsidian: the moon, drawn against that edge, had a grey rim.
  it("keeps every moving picture clear of its plate's edges", () => {
    layers.forEach((l, i) => {
      if (!l.pos) return;
      const { spots } = sprites[i];
      for (const k of [0, 1]) {
        expect(first(spots, k), l.id).toBeGreaterThanOrEqual(1);
        const last = spots.reduce((most, v, n) => (n % 5 === k ? Math.max(most, v) : most), 0);
        expect(last, l.id).toBeLessThanOrEqual(SIZE - 2);
      }
    });
  });

  // A covered picture is switched off once its successor is fully in. One
  // tick early and the square would show a hole; progress RESTS between ticks,
  // so the moments that matter are the threshold and a tick either side.
  it("never shows a gap between two successive pictures", () => {
    for (const series of ["sky", "city", "cloud-a", "cloud-b", "sun"]) {
      const own = listed
        .map(({ id }, i) => ({ id, i }))
        .filter(({ id }) => new RegExp(`^${series}-\\d+$`).test(id));
      expect(own.length, series).toBeGreaterThan(5);
      for (let k = 1; k < own.length; k++) {
        const done = layers[own[k].i].in?.[1] ?? 0;
        const last = layers[own[k].i].out?.[0] ?? 2;
        for (const p of [done - 1 / 1500, done, done + 1 / 1500]) {
          if (p < 0 || p > 1 || p >= last) continue;
          const most = Math.max(...own.map(({ i }) => styles[i].opacity(p)));
          expect(most, `${series} at ${p}`).toBeGreaterThan(0.999);
        }
        // and the covered one does go, or 60 pictures are painted for nothing
        if (done + 0.001 < 1)
          expect(styles[own[k - 1].i].opacity(done + 0.001), own[k - 1].id).toBe(0);
      }
    }
  });

  it("keeps the washing, the cat and the birds whole or gone, between ticks too", () => {
    for (const p of moments(3001)) {
      listed.forEach(({ id }, i) => {
        if (!/^(birds|pigeon|cat-\d-0|wash-\w+-0)/.test(id)) return;
        const a = styles[i].opacity(p);
        // A resting value may sit exactly on the switch; nothing may rest near it.
        if (a > 0 && a < 1)
          expect(Math.abs(a - drawn(layers[i], p)), `${id} ${p}`).toBeLessThan(1e-3);
      });
    }
  });

  // Beside each switch and not at round moments: a slope of 5000 leaves a
  // picture half there for a third of a second, between any two samples.
  it("switches them within a millionth of a session", () => {
    let checked = 0;
    layers.forEach((l, i) => {
      if (!/^(birds|pigeon|cat|wash)/.test(l.id)) return;
      for (const t of [...(l.in ?? []), ...(l.out ?? [])])
        for (const p of [t - 1e-6, t + 1e-6]) {
          if (p < 0 || p > 1 || drawn(l, p) % 1) continue;
          expect(styles[i].opacity(p), `${l.id} at ${p}`).toBe(drawn(l, p));
          checked++;
        }
    });
    expect(checked).toBeGreaterThan(40);
  });

  // The tests above read each plate's own rule. A rule for all of them, or for
  // the shape, could hide or fade the picture and leave every one green.
  it("hides, fades and animates nothing by any other rule", () => {
    // A plate's own rule, and the birds and smoke on a break: held above and below.
    const plate = new RegExp(`^\\${T} (?:\\.gp-mode-break )?\\.gp-pixel-city-[a-z0-9-]+$`);
    const touching = rules.filter(
      (r) =>
        // The theme's own, and any that reaches a plate or the shape in every theme.
        (namesClass(r.sel, "gp-theme-pixel-city") ||
          (!/gp-theme-/.test(r.sel) &&
            ["gp-art", "gp-pixel-city", "gp-timer-shape"].some((c) => namesClass(r.sel, c)))) &&
        !r.sel.split(/,\s*/).every((one) => plate.test(one)) &&
        /(?:^|[\s;])(?:opacity|visibility|display|animation[\w-]*|filter|mix-blend-mode|mask[\w-]*|clip-path|z-index|background[\w-]*|content):/.test(
          r.body
        )
    );
    expect(touching.map((r) => r.sel)).toEqual([
      // Every theme's: the shape, its breath and glows, the veil, the art switch.
      ".gp-timer-shape",
      ".gp-state-running .gp-timer-shape",
      ".gp-timer-shape::after",
      ".gp-art",
      ".gp-state-overtime .gp-timer-shape",
      ".gp-state-running .gp-timer-shape, .gp-state-overtime .gp-timer-shape",
      // This theme's.
      SHARED,
      `${T} .gp-daynight-indicator`,
      `${T} .gp-state-running:not(.gp-state-overtime) .gp-timer-shape`,
      `${T} .gp-timer-visual:hover .gp-total-time`,
      `${T} .gp-timer-visual.gp-peek .gp-total-time`,
    ]);
    expect(declaration(rule(SHARED), "opacity")).toBeNull();
    expect(rule(SHARED)).not.toMatch(/animation|visibility|filter|mask/);
    const pulse = rule(`${T} .gp-state-running:not(.gp-state-overtime) .gp-timer-shape`, [
      "@media (prefers-reduced-motion: no-preference)",
    ]);
    expect(pulse.trim()).toBe("animation-name: gp-gentle-pulse-glow;");
  });

  it("only addresses plates the view builds", () => {
    const built = new Set(PIXEL_CITY_LAYERS.map((l) => l.cls));
    const named = new Set([...css.matchAll(/\.(gp-pixel-city-[a-z0-9-]+)/g)].map((m) => m[1]));
    expect(named.size).toBeGreaterThan(100);
    expect([...named].filter((c) => !built.has(c))).toEqual([]);
  });

  it("gives a plate one rule, and hides the birds and the smoke on a break", () => {
    const hidden = `${T} .gp-mode-break .`;
    const backwards = layers.map((l) => l.id).filter((id) => /^(birds|smoke)-/.test(id));
    expect(backwards).toHaveLength(6);
    const selector = backwards.map((id) => hidden + cls(id)).join(", ");
    expect(rule(selector).trim()).toBe("opacity: 0;");
    for (const id of layers.map((l) => l.id)) {
      const naming = rules.filter((r) => namesClass(r.sel, cls(id))).map((r) => r.sel);
      const own = naming.filter((s) => s !== `${T} .${cls(id)}`);
      expect(own, id).toEqual(backwards.includes(id) ? [selector] : []);
    }
  });
});

describe("the colours", () => {
  const luminance = (r: number, g: number, b: number): number => {
    const [x, y, z] = [r, g, b].map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const against = (inkLum: number, ground: number): number =>
    (Math.max(inkLum, ground) + 0.05) / (Math.min(inkLum, ground) + 0.05);
  /** The contrast nineteen in twenty pixels of a zone reach. */
  function contrast(p: number, zone: number[], hex = "#ffffff"): number {
    const [x0, y0, x1, y1] = zone;
    const own = luminance(
      ...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number])
    );
    const picture = panel(p);
    const all: number[] = [];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const o = (y * SIZE + x) * 3;
        all.push(against(own, luminance(picture[o], picture[o + 1], picture[o + 2])));
      }
    return all.sort((a, b) => a - b)[Math.floor(all.length / 20)];
  }
  const CLOCK = [20, 34, 108, 67];
  const LABEL = [48, 72, 80, 83];

  it("keep white text readable all session", () => {
    for (const p of moments(51)) {
      expect(contrast(p, CLOCK), `the clock at ${p}`).toBeGreaterThanOrEqual(3.6);
      expect(contrast(p, LABEL), `the label at ${p}`).toBeGreaterThanOrEqual(4.2);
    }
  });

  it("give each overtime clock an ink that reads: white at dawn, red at midnight", () => {
    const dawn = rule(`${T} .gp-state-overtime.gp-mode-break`);
    const white = declaration(dawn, "--gp-ink-overtime") ?? "";
    expect(contrast(0, CLOCK, white), "after a break").toBeGreaterThanOrEqual(3.6);
    expect(declaration(dawn, "--gp-ink-overtime-glow"), "no red glow on it").toBe(
      "var(--gp-ink-shadow-lg)"
    );
    const red = declaration(rule(T), "--gp-ink-overtime") ?? "";
    expect(red).toBe("#ff6b6b");
    expect(contrast(1, CLOCK, red), "after a focus").toBeGreaterThanOrEqual(4.5);
    // The reason for the rule: the red is lost at dawn.
    expect(contrast(0, CLOCK, red)).toBeLessThan(2);
  });

  // The maintainer's one change to the draft: "the sky color change is not big
  // enough; our plugin relies mostly on the color".
  it("change the sky in every tenth of a session, and by a lot over all", () => {
    const lab = (p: number): number[] => {
      const picture = panel(p);
      const sum = [0, 0, 0];
      let n = 0;
      for (let y = 22; y <= 70; y++)
        for (let x = 36; x <= 92; x++, n++)
          for (let c = 0; c < 3; c++) sum[c] += picture[(y * SIZE + x) * 3 + c];
      const [r, g, b] = sum.map((v) => {
        const c = v / n / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
      ].map((v) => v * 100);
    };
    const steps = moments(11).map(lab);
    let total = 0;
    for (let i = 1; i < steps.length; i++) {
      const step = Math.hypot(...steps[i].map((v, c) => v - steps[i - 1][c]));
      expect(step, `tenth ${i}`).toBeGreaterThanOrEqual(5);
      total += step;
    }
    expect(total).toBeGreaterThanOrEqual(135);
  });
});

describe("the theme block", () => {
  const own = rules.filter((r) => namesClass(r.sel, "gp-theme-pixel-city"));

  it("writes in opaque white, with no veil, in the pixel face", () => {
    const block = rule(T);
    for (const t of ["--gp-ink", "--gp-ink-dim", "--gp-ink-soft", "--gp-ink-faint"])
      expect(declaration(block, t), t).toBe("#ffffff");
    expect(declaration(block, "--gp-scrim-alpha")).toBe("0");
    expect(declaration(block, "--gp-font-display")).toBe(
      '"GP Pixelify Sans", var(--gp-font-rounded)'
    );
    const setters = own.filter((r) => /--gp-ink[\w-]*\s*:/.test(r.body)).map((r) => r.sel);
    expect(setters, "a later rule would win over the block").toEqual([
      T,
      `${T} .gp-state-overtime.gp-mode-break`,
    ]);
    const literal = own.filter((r) => /(?:^|[\s;])color:\s*(?!var\(--gp-ink)/.test(r.body));
    expect(literal.map((r) => r.sel)).toEqual([]);
  });

  it("hides the day/night badge", () => {
    expect(rule(`${T} .gp-daynight-indicator`).trim()).toBe("display: none;");
  });

  it("reveals the total line at full opacity, by hover and by tap", () => {
    for (const [selector, gate] of [
      [".gp-timer-visual:hover .gp-total-time", "@media (hover: hover)"],
      [".gp-timer-visual.gp-peek .gp-total-time", "@media (hover: none) and (pointer: coarse)"],
    ]) {
      rule(selector, [gate]); // the shared rule it has to match
      expect(rule(`${T} ${selector}`, [gate]).trim()).toBe("opacity: 1;");
    }
  });

  it("sizes the three lines as the other pixel theme does", () => {
    for (const line of [".gp-timer-time.gp-overtime", ".gp-end-time", ".gp-total-time"]) {
      const size = declaration(rule(`${T} ${line}`), "font-size");
      expect(size, line).toMatch(/^clamp\(/);
      expect(size, line).toBe(declaration(rule(`.gp-theme-moon-phases ${line}`), "font-size"));
    }
  });

  // White over a busy street. Measured in Obsidian (0.7.7): 3.9:1 at worst on
  // the 220px square and 2.5:1 on the 200px one without the glow, 5.9:1 and
  // 4.7:1 with it. The shared rule clips the box, so the glow needs the room.
  it("gives the end time a dark glow, and room for it", () => {
    const line = rule(`${T} .gp-end-time`);
    expect(declaration(line, "text-shadow")).toBe(
      "0 1px 2px rgba(0, 0, 0, 0.35), 0 0 6px rgba(0, 0, 0, 0.4)"
    );
    expect(declaration(rule(".gp-end-time"), "overflow")).toBe("hidden");
    expect(parseFloat(declaration(line, "padding-inline") ?? "0")).toBeGreaterThanOrEqual(6);
  });

  it("shows the plates, unsmoothed, only inside the theme", () => {
    const body = rule(SHARED);
    for (const [name, value] of [
      ["display", "block"],
      ["position", "absolute"],
      ["inset", "0"],
      ["width", "100%"],
      ["height", "100%"],
      ["image-rendering", "pixelated"],
    ])
      expect(declaration(body, name), name).toBe(value);
    expect(css).toMatch(/\.gp-art\s*\{[^}]*display:\s*none/);
  });

  it("registers every move as a whole number, handed down only when shared", () => {
    const moves = [...css.matchAll(/@property (--gp-city-[\w-]+) \{([^}]*)\}/g)].map((m) => [
      m[1],
      m[2].replace(/\s+/g, " ").trim(),
    ]);
    const as = (inherits: boolean): string =>
      `syntax: "<integer>"; inherits: ${inherits}; initial-value: 0;`;
    expect(Object.fromEntries(moves)).toEqual({
      "--gp-city-sun-x": as(true),
      "--gp-city-sun-y": as(true),
      "--gp-city-cloud-a-x": as(true),
      "--gp-city-cloud-b-x": as(true),
      "--gp-city-x": as(false),
      "--gp-city-y": as(false),
    });
  });

  // Same arithmetic as tests/moonPhasesArt.test.ts. A moved plate is moved by
  // whole art pixels, so it meets the screen's pixels exactly as an unmoved
  // one does: at (centre - nudge) * 128 / size, less a whole number.
  // The 0: without @property (iOS before 16.4) an axis nobody set would undo
  // the whole transform, and the clouds stood in the corner.
  it("keeps every plate a fraction of a device pixel off the grid, moved or not", () => {
    const body = rule(SHARED);
    const axis = (n: string): string =>
      `calc(var(--gp-city-${n}, 0) * 100% / 128 + var(--gp-city-nudge))`;
    expect(declaration(body, "transform")?.replace(/\( | \)/g, (s) => s.trim())).toBe(
      `translate(${axis("x")}, ${axis("y")})`
    );
    const moved = own.filter((r) =>
      /(?:^|[\s;])(?:transform|translate|scale|rotate):/.test(r.body)
    );
    expect(moved.map((r) => r.sel)).toEqual([SHARED]);

    const nudges = own.filter((r) => /--gp-city-nudge\s*:/.test(r.body));
    expect(nudges.map((r) => [r.context.join(), declaration(r.body, "--gp-city-nudge")])).toEqual([
      ["", "calc(1px / 256)"],
      ["@media (min-resolution: 1.5dppx)", "calc(1px / 512)"],
      ["@media (min-resolution: 2.5dppx)", "calc(1px / 768)"],
    ]);
    for (const [dpr, part] of [
      [1, 256],
      [2, 512],
      [3, 768],
    ])
      for (let size = 100 * dpr; size <= 400 * dpr; size++)
        for (const n of [0, 1, 37, 64, 127])
          for (let i = 0; i < size; i++) {
            const spot = ((i + 0.5 - dpr / part) * SIZE) / size - n;
            const off = (Math.abs(spot - Math.round(spot)) * size) / SIZE;
            if (off < 1 / 256 - 1e-9) throw new Error(`${size} at ${dpr}x, column ${i}: ${off}`);
          }
  });

  it("eases jumps only, and nothing at all under reduced motion", () => {
    const eased = own.filter((r) => /transition/.test(r.body));
    expect(eased.map((r) => [r.context.join(), r.sel, r.body.trim()])).toEqual([
      ["", `${T} .gp-timer-visual.gp-progress-tick`, "transition: none;"],
      ["@media (prefers-reduced-motion: reduce)", `${T} .gp-timer-visual`, "transition: none;"],
    ]);
    const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8").replace(/\s+/g, " ");
    // Marked before the value is written: the other way round, the tick eases.
    expect(view).toMatch(
      / visual\.toggleClass\("gp-progress-tick", this\.progressPace\.isTick\(phase, Date\.now\(\)\)\); visual\.style\.setProperty\("--gp-progress", phase\.toString\(\)\);/
    );
  });
});
