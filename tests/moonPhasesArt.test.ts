import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { THEMES } from "../themes";
import { namesClass, parseRules, stripComments } from "./cssRules";
import { decodeIndexed } from "./pngIndexed";

/**
 * The Moon Phases theme's guards. styles.css is read as text, as
 * tests/pixelCityArt.test.ts does: nothing here can see the blend render, only
 * that the rules it depends on are still where they work.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Comments removed: the block's own prose names the properties it warns about. */
const css = stripComments(readFileSync(resolve(root, "styles.css"), "utf8"));
const rules = parseRules(css);

/** The bodies of every rule with exactly this selector, joined; fails when there is none. */
function rule(selector: string): string {
  const found = rules.filter((r) => r.sel === selector);
  expect(found.length, `no ${selector} rule in styles.css`).toBeGreaterThan(0);
  return found.map((r) => r.body).join("\n");
}

describe("the theme block", () => {
  it("is registered", () => {
    expect(THEMES["moon-phases"]).toBe("Moon phases");
  });

  // .gp-timer-content is a stacking context (position + z-index), so it
  // isolates its children: a blend on the clock itself mixes with nothing and
  // the text stays plain white, unreadable on the lit side.
  it("blends the text container, not the text", () => {
    const container = ".gp-theme-moon-phases .gp-timer-content";
    expect(rule(container)).toMatch(/mix-blend-mode:\s*difference/);
    const blended = rules
      .filter((r) => namesClass(r.sel, "gp-theme-moon-phases") && /mix-blend-mode/.test(r.body))
      .map((r) => r.sel);
    expect(blended, "only the container may carry the blend").toEqual([container]);
  });

  // Alpha, a shadow, a veil or a --text-* read would each go through the blend
  // too: lower contrast, smeared edges, or ink that follows the user's theme.
  it("inks are opaque white", () => {
    const block = rule(".gp-theme-moon-phases");
    for (const t of ["--gp-ink", "--gp-ink-dim", "--gp-ink-soft", "--gp-ink-faint"]) {
      expect(block, t).toMatch(new RegExp(`${t}:\\s*#ffffff;`));
    }
    expect(block).toMatch(/--gp-ink-shadow-lg:\s*none;/);
    expect(block).toMatch(/--gp-ink-shadow:\s*none;/);
    expect(block).toMatch(/--gp-scrim-alpha:\s*0;/);
  });

  it("hides the day/night badge", () => {
    expect(rule(".gp-theme-moon-phases .gp-daynight-indicator")).toMatch(/display:\s*none/);
  });

  it("swaps the pulse behind both guards", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\) \{\s*\.gp-theme-moon-phases \.gp-state-running:not\(\.gp-state-overtime\) \.gp-timer-shape \{\s*animation-name: gp-gentle-pulse-glow;/
    );
  });
});

/**
 * The plates in art/moon-phases/plates/, held to the drawing code they were cut
 * from. The factory is run here on its own, not through render.mjs, so a fault
 * in how the generator cuts the picture up cannot also hide in the check.
 */
describe("the plate files", () => {
  const artDir = resolve(root, "art/moon-phases");
  const platesDir = resolve(artDir, "plates");
  const SIZE = 128;
  const PIXELS = SIZE * SIZE;

  interface Manifest {
    M: number;
    starThresholds: number[];
    zone: { x0: number; y0: number; x1: number; y1: number };
    slope: number;
  }
  type Draw = (
    ctx: {
      createImageData(w: number, h: number): { data: Uint8ClampedArray };
      putImageData(): void;
    },
    p: number
  ) => void;

  const two = (n: number): string => String(n).padStart(2, "0");
  const STARS = [0, 1, 2, 3, 4, 5].map((w) => `stars-${w}`);
  const SHADOWS = Array.from({ length: 48 }, (_, i) => `shadow-${two(i + 1)}`);
  const NAMES = ["base", ...STARS, ...SHADOWS];

  const manifest = (): Manifest =>
    JSON.parse(readFileSync(resolve(platesDir, "manifest.json"), "utf8")) as Manifest;
  const bytesOf = (name: string): Buffer => readFileSync(resolve(platesDir, `${name}.png`));

  /** One number per pixel, 0xRRGGBBAA, so whole pixels compare with ===. */
  function packed(rgba: ArrayLike<number>): Uint32Array {
    const out = new Uint32Array(rgba.length / 4);
    for (let i = 0; i < out.length; i++) {
      const o = i * 4;
      out[i] = rgba[o] * 0x1000000 + rgba[o + 1] * 0x10000 + rgba[o + 2] * 0x100 + rgba[o + 3];
    }
    return out;
  }
  const plate = (name: string): Uint32Array => packed(decodeIndexed(bytesOf(name)).rgba);
  const isClear = (pixel: number): boolean => pixel % 0x100 === 0;
  const hex = (pixel: number): string => `#${pixel.toString(16).padStart(8, "0").slice(0, 6)}`;
  const spot = (i: number): string => `pixel ${i % SIZE},${Math.floor(i / SIZE)}`;

  const factorySource = readFileSync(resolve(artDir, "factory.js"), "utf8");
  function picture(source: string): (p: number) => Uint32Array {
    const draw = new Function(source)() as Draw;
    return (p) => {
      const data = new Uint8ClampedArray(PIXELS * 4);
      draw({ createImageData: () => ({ data }), putImageData: () => undefined }, p);
      return packed(data);
    };
  }
  const factory = picture(factorySource);
  const starList = /var ST = \[[\s\S]*?\];/g;
  const starless = picture(factorySource.replace(starList, "var ST = [];"));
  /** Every pixel any star covers: where the picture changes when the list is emptied. */
  const allStars = factory(1);
  const noStars = starless(1);
  const starPixels = new Set<number>();
  for (let i = 0; i < PIXELS; i++) if (allStars[i] !== noStars[i]) starPixels.add(i);

  /** The plates as the panel stacks them at step j: base, stars due by then, slices j+1..48. */
  function composer(): (j: number) => Uint32Array {
    const { M, starThresholds } = manifest();
    const base = plate("base");
    const stars = STARS.map(plate);
    const shadows = SHADOWS.map(plate);
    return (j) => {
      const out = base.slice();
      const over = (layer: Uint32Array): void =>
        layer.forEach((pixel, i) => {
          if (!isClear(pixel)) out[i] = pixel;
        });
      stars.forEach((layer, w) => {
        if (w === 0 || starThresholds[w] <= j / M) over(layer);
      });
      shadows.slice(j).forEach(over);
      return out;
    };
  }

  it("come from the approved factory, unedited", () => {
    // If this is red, factory.js was edited or reformatted. Only a change the
    // maintainer has approved by eye may update the hash.
    expect(createHash("sha256").update(factorySource).digest("hex")).toBe(
      "3e891a6769943e2df1b29fdb681359a8de6ee722e75e98bdaabec5263f01f9bf"
    );
    expect(factorySource.match(starList)).toHaveLength(1);
    expect(starPixels.size).toBeGreaterThan(0);
  });

  it("are the base, six star waves and 48 shadow slices, and nothing else", () => {
    const onDisk = readdirSync(platesDir).filter((f) => f.endsWith(".png") && f !== "preview.png");
    expect(onDisk.sort()).toEqual(NAMES.map((n) => `${n}.png`).sort());
    const { M, starThresholds } = manifest();
    expect(M).toBe(SHADOWS.length);
    expect(starThresholds).toHaveLength(STARS.length);
  });

  it("are 128 x 128 indexed PNGs inside 48 KB", () => {
    let total = 0;
    for (const name of NAMES) {
      const bytes = bytesOf(name);
      expect(bytes[25], `${name}.png colour type`).toBe(3);
      const { width, height } = decodeIndexed(bytes);
      expect({ width, height }, name).toEqual({ width: SIZE, height: SIZE });
      total += bytes.length;
    }
    expect(total).toBeLessThan(48 * 1024);
  });

  // The stack is switched by opacity 0 or 1, so a plate that is itself
  // half-transparent would show a colour nobody approved.
  it("are fully opaque or fully clear at every pixel, and the base is opaque", () => {
    for (const name of NAMES) {
      const alphas = new Set(Array.from(plate(name), (pixel) => pixel % 0x100));
      expect([...alphas].sort(), name).toEqual(name === "base" ? [255] : [0, 255]);
    }
  });

  it("has 48 disjoint shadow slices", () => {
    const owner = new Map<number, string>();
    for (const name of SHADOWS) {
      let count = 0;
      plate(name).forEach((pixel, i) => {
        if (isClear(pixel)) return;
        count++;
        expect(owner.get(i), `${spot(i)} is in ${name} too`).toBeUndefined();
        owner.set(i, name);
      });
      expect(count, `${name} is empty`).toBeGreaterThan(0);
    }
  });

  // The factory draws each star from its own threshold; a wave shows all of its
  // stars from the wave's. So moon and sky pixels must match at every step, and
  // star pixels only at the two ends, where both have drawn the same stars.
  it("composes to the factory's picture at every step", () => {
    const { M } = manifest();
    const composed = composer();
    for (let j = 0; j <= M; j++) {
      const mine = composed(j);
      const theirs = factory(j / M);
      const ends = j === 0 || j === M;
      const wrong: string[] = [];
      for (let i = 0; i < PIXELS; i++) {
        if (starPixels.has(i) && !ends) continue;
        if (mine[i] !== theirs[i]) wrong.push(`${spot(i)} ${hex(mine[i])} not ${hex(theirs[i])}`);
      }
      expect(wrong.slice(0, 5), `step ${j}: ${wrong.length} pixels differ`).toEqual([]);
    }
  });

  // What the test above leaves open in between: which wave a star is in. A
  // star's threshold is the first hundredth at which the factory draws it (all
  // of them are whole hundredths).
  it("puts every star in the wave its factory threshold falls in", () => {
    const { starThresholds } = manifest();
    const since = new Map<number, number>();
    for (let h = 0; h <= 100; h++) {
      const now = factory(h / 100);
      for (const i of starPixels) {
        if (!since.has(i) && now[i] === allStars[i]) since.set(i, h / 100);
      }
    }
    const waves = STARS.map(plate);
    for (const i of starPixels) {
      const t = since.get(i) as number;
      const later = starThresholds.slice(1).filter((s) => s <= t).length;
      const expected = t === 0 ? 0 : Math.max(1, later);
      const actual = waves.flatMap((layer, w) => (isClear(layer[i]) ? [] : [w]));
      expect(actual, `${spot(i)}, threshold ${t}`).toEqual([expected]);
    }
  });

  // The timer text inverts against whatever is under it, which reads only if
  // that is clearly light or clearly dark. The zone's edges are inclusive, as
  // they are in the factory.
  it("keeps the text zone clearly light or clearly dark at every step", () => {
    const { M, zone } = manifest();
    const composed = composer();
    const channel = (v: number): number => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const luminance = (pixel: number): number => {
      const [r, g, b] = [1, 3, 5].map((at) => channel(parseInt(hex(pixel).slice(at, at + 2), 16)));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (let j = 0; j <= M; j++) {
      const mine = composed(j);
      const wrong: string[] = [];
      for (let y = zone.y0; y <= zone.y1; y++) {
        for (let x = zone.x0; x <= zone.x1; x++) {
          const i = y * SIZE + x;
          const l = luminance(mine[i]);
          if (l < 0.5 && l > 0.07) wrong.push(`${spot(i)} ${hex(mine[i])}`);
        }
      }
      expect(wrong.slice(0, 5), `step ${j}: ${wrong.length} mid-tone pixels`).toEqual([]);
    }
  });

  it("uses only the fourteen approved colours", () => {
    const approved = [
      ...["#5b6a85", "#7f8ea7", "#9ca9be", "#b7c2d3", "#ccd5e2", "#e2e8f0", "#f8fbff"],
      ...["#131a2b", "#1c2438", "#273148", "#333f59"],
      ...["#04060f", "#080c1b", "#0e1529"],
    ];
    const used = new Set<string>();
    for (const name of NAMES) {
      for (const pixel of plate(name)) if (!isClear(pixel)) used.add(hex(pixel));
    }
    expect([...used].sort()).toEqual([...approved].sort());
  });

  it("is reproducible", () => {
    const out = mkdtempSync(join(tmpdir(), "gp-moon-plates-"));
    try {
      execFileSync(process.execPath, [resolve(artDir, "render.mjs"), out], { stdio: "pipe" });
      const files = readdirSync(out).sort();
      expect(files).toEqual(readdirSync(platesDir).sort());
      for (const f of files) {
        const same = readFileSync(join(out, f)).equals(readFileSync(resolve(platesDir, f)));
        expect(same, `${f} is not what render.mjs writes`).toBe(true);
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
