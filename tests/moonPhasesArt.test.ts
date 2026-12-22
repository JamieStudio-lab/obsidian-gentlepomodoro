import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { MOON_PHASES_LAYERS } from "../moonPhasesArt";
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

/**
 * The body of the one rule with exactly this selector. Exactly one: a second
 * rule further down would win in the panel while the first still passed here.
 */
function rule(selector: string, context: string[] = [], copies = 1): string {
  const all = rules.filter((r) => r.sel === selector);
  expect(all.length, `${selector} rules in styles.css`).toBe(copies);
  // Inside a media query the rule holds for some people only, and reads the same.
  const found = all.filter((r) => r.context.join() === context.join());
  expect(found.length, `${selector} inside [${context.join()}]`).toBe(1);
  return found[0].body;
}

const artDir = resolve(root, "art/moon-phases");
const platesDir = resolve(artDir, "plates");

interface Manifest {
  M: number;
  starThresholds: number[];
  zone: { x0: number; y0: number; x1: number; y1: number };
  slope: number;
}

const two = (n: number): string => String(n).padStart(2, "0");
const STARS = [0, 1, 2, 3, 4, 5].map((w) => `stars-${w}`);
const SHADOWS = Array.from({ length: 48 }, (_, i) => `shadow-${two(i + 1)}`);
const NAMES = ["base", ...STARS, ...SHADOWS];

const manifest = (): Manifest =>
  JSON.parse(readFileSync(resolve(platesDir, "manifest.json"), "utf8")) as Manifest;

describe("the theme block", () => {
  it("is registered", () => {
    expect(THEMES["moon-phases"]).toBe("Moon phases");
  });

  // .gp-timer-content is a stacking context (position + z-index), so it
  // isolates its children: a blend on the clock itself mixes with nothing and
  // the text stays plain white, unreadable on the lit side.
  it("blends the text container, not the text", () => {
    const container = ".gp-theme-moon-phases .gp-timer-content";
    // The whole body: a second declaration after it would win and pass a search.
    expect(rule(container).trim()).toBe("mix-blend-mode: difference;");
    const blended = rules
      .filter((r) => namesClass(r.sel, "gp-theme-moon-phases") && /mix-blend-mode/.test(r.body))
      .map((r) => r.sel);
    expect(blended, "only the container may carry the blend, or end it").toEqual([
      container,
      ".gp-theme-moon-phases .gp-state-overtime .gp-timer-content",
    ]);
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
    expect(block).toMatch(/--gp-ink-overtime-glow:\s*none;/);
    for (const t of ["--gp-ink", "--gp-ink-dim", "--gp-ink-soft", "--gp-ink-faint"]) {
      expect(block.match(new RegExp(`${t}:`, "g"))?.length, `${t} declared once`).toBe(1);
    }
  });

  // A later rule (`.theme-light .gp-theme-moon-phases { --gp-ink: #000 }`, as
  // both glass themes have) would win over the block and leave it reading white.
  it("no other rule of the theme sets an ink", () => {
    const setters = rules
      .filter((r) => namesClass(r.sel, "gp-theme-moon-phases") && /--gp-ink[\w-]*\s*:/.test(r.body))
      .map((r) => r.sel);
    expect(setters).toEqual([
      ".gp-theme-moon-phases",
      ".gp-theme-moon-phases .gp-state-overtime.gp-mode-focus",
    ]);
  });

  // An ink written on a text node would escape the checks on the tokens, here
  // and in overtime. No rule of the theme needs one.
  it("takes every text colour from a token", () => {
    const literal = rules
      .filter((r) => namesClass(r.sel, "gp-theme-moon-phases"))
      .filter((r) => /(?:^|[\s;])color:\s*(?!var\(--gp-ink)/.test(r.body))
      .map((r) => r.sel);
    expect(literal).toEqual([]);
  });

  it("hides the day/night badge", () => {
    expect(rule(".gp-theme-moon-phases .gp-daynight-indicator")).toMatch(/display:\s*none/);
  });

  it("swaps the pulse behind both guards", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\) \{\s*\.gp-theme-moon-phases \.gp-state-running:not\(\.gp-state-overtime\) \.gp-timer-shape \{\s*animation-name: gp-gentle-pulse-glow;/
    );
    const animated = rules
      .filter((r) => namesClass(r.sel, "gp-theme-moon-phases") && /animation/.test(r.body))
      .map((r) => r.sel);
    expect(animated, "only the pulse swap may set an animation").toEqual([
      ".gp-theme-moon-phases .gp-state-running:not(.gp-state-overtime) .gp-timer-shape",
    ]);
  });
});

/**
 * Overtime ends the blend, so the inks have to read on their own: on the full
 * moon after a focus, on the dark one after a break.
 */
describe("overtime", () => {
  const THEME = ".gp-theme-moon-phases";
  const LIT = ["#b7c2d3", "#ccd5e2", "#e2e8f0", "#f8fbff"];
  const DARK = ["#131a2b", "#1c2438", "#273148", "#333f59"];
  /** The clock is always .gp-overtime here; the label, end time and total line read the rest. */
  const PLAIN_INKS = ["--gp-ink", "--gp-ink-dim", "--gp-ink-soft", "--gp-ink-faint"];

  /** The token as the text inherits it: the mode's own rule, else the theme's block. */
  function ink(mode: "focus" | "break", token: string): string {
    const own = rules.filter((r) => r.sel === `${THEME} .gp-state-overtime.gp-mode-${mode}`);
    expect(own.length, `overtime rules for ${mode}`).toBeLessThanOrEqual(1);
    const read = (body: string): string | undefined =>
      new RegExp(`(?:^|[\\s;])${token}:\\s*([^;]+);`).exec(body)?.[1];
    const value = read(own[0]?.body ?? "") ?? read(rule(THEME)) ?? "";
    expect(value, `${token} in ${mode} overtime must be opaque hex`).toMatch(/^#[0-9a-f]{6}$/);
    return value;
  }

  const rgb = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  function contrast(a: string, b: string): number {
    const [x, y] = [a, b].map((hex) => {
      const [r, g, bl] = rgb(hex).map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    });
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  it("turns the blend off", () => {
    // The whole body: a second declaration after it would turn the blend back on.
    expect(rule(`${THEME} .gp-state-overtime .gp-timer-content`).trim()).toBe(
      "mix-blend-mode: normal;"
    );
  });

  it("after a focus, writes in dark inks and a dark red that read on the full moon", () => {
    for (const token of [...PLAIN_INKS, "--gp-ink-overtime"]) {
      for (const tone of LIT) {
        const ratio = contrast(ink("focus", token), tone);
        expect(ratio, `${token} on ${tone}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    const [r, g, b] = rgb(ink("focus", "--gp-ink-overtime"));
    expect(r, "the overtime ink is not a red").toBeGreaterThan(4 * Math.max(g, b, 1));
  });

  it("after a break, writes in light inks and the usual red on the dark moon", () => {
    for (const token of PLAIN_INKS) {
      for (const tone of DARK) {
        const ratio = contrast(ink("break", token), tone);
        expect(ratio, `${token} on ${tone}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    const red = ink("break", "--gp-ink-overtime");
    expect(red).toBe("#ff6b6b");
    // The maintainer chose the usual light red. It reaches 3.79:1 on the
    // lightest dark tone: short of 4.5, above the 3:1 that large text needs.
    for (const tone of DARK) {
      const floor = tone === "#333f59" ? 3.75 : 4.5;
      expect(contrast(red, tone), `the red on ${tone}`).toBeGreaterThanOrEqual(floor);
    }
  });

  // "+99:59" at the shared size is most of the moon wide, and its ends leave
  // the zone where the inks read. The size is checked by eye on preview.html;
  // this holds that no term falls back to the shared one.
  it("sets the clock smaller than the shared clock, at every square", () => {
    const terms = (body: string): number[] => {
      const m = /font-size:\s*clamp\(([\d.]+)rem, ([\d.]+)cqi, ([\d.]+)rem\);/.exec(body);
      if (!m) throw new Error(`no clamp in ${body}`);
      return m.slice(1).map(Number);
    };
    const shared = rules.filter((r) => r.sel === ".gp-timer-time" && r.context.length === 0);
    expect(shared).toHaveLength(1);
    const own = terms(rule(`${THEME} .gp-timer-time.gp-overtime`));
    // The approved size, exactly: "+99:59" was measured inside the zone at these.
    expect(own).toEqual([1.6, 21, 2.8]);
    terms(shared[0].body).forEach((size, i) => {
      expect(own[i], `term ${i + 1} of the clamp`).toBeLessThan(size);
    });
    const sized = rules.filter((r) => namesClass(r.sel, "gp-theme-moon-phases"));
    expect(sized.filter((r) => /font-size/.test(r.body)).map((r) => r.sel)).toEqual([
      `${THEME} .gp-timer-time.gp-overtime`,
      `${THEME} .gp-end-time`,
      `${THEME} .gp-total-time`,
    ]);
  });

  // A pixel face at 12px gives a digit three or four pixels of width, so this
  // theme sets the two small lines a step up. Never below the shared size.
  it("sets the two small lines no smaller than the shared ones", () => {
    const clamp = /font-size:\s*clamp\(([\d.]+)rem, ([\d.]+)cqi, ([\d.]+)rem\);/;
    const terms = (body: string): number[] => {
      const m = clamp.exec(body);
      if (!m) throw new Error(`no clamp in ${body}`);
      return m.slice(1).map(Number);
    };
    const shared = (selector: string): string => {
      const found = rules.filter((r) => r.sel === selector && r.context.length === 0);
      expect(found, selector).toHaveLength(1);
      return found[0].body;
    };

    const end = terms(rule(`${THEME} .gp-end-time`));
    expect(end).toEqual([0.8, 8, 1]);
    // The shared line is one fixed size, a token. A clamp never goes under its
    // first term, so the two rem terms are the ones that can be held to it (the
    // middle one is in cqi).
    expect(shared(".gp-end-time")).toMatch(/font-size:\s*var\(--gp-text-micro\);/);
    const micro = /--gp-text-micro:\s*([\d.]+)rem;/.exec(css);
    if (!micro) throw new Error("no --gp-text-micro in rem");
    expect(end[0]).toBeGreaterThanOrEqual(Number(micro[1]));
    expect(end[2]).toBeGreaterThanOrEqual(Number(micro[1]));

    const total = terms(rule(`${THEME} .gp-total-time`));
    expect(total).toEqual([0.75, 10, 1.1]);
    terms(shared(".gp-total-time")).forEach((size, i) => {
      expect(total[i], `term ${i + 1} of the clamp`).toBeGreaterThanOrEqual(size);
    });
  });

  // A shared rule reveals the total line at 0.8: alpha again, blended or not.
  it("reveals the total line at full opacity, by hover and by tap", () => {
    for (const [selector, gate] of [
      [".gp-timer-visual:hover .gp-total-time", "@media (hover: hover)"],
      [".gp-timer-visual.gp-peek .gp-total-time", "@media (hover: none) and (pointer: coarse)"],
    ]) {
      const shared = rules.filter((r) => r.sel === selector);
      expect(
        shared.map((r) => r.context),
        `the shared ${selector}`
      ).toEqual([[gate]]);
      expect(rule(`${THEME} ${selector}`, [gate])).toMatch(/opacity:\s*1;/);
      const own = rules.find((r) => r.sel === `${THEME} ${selector}`);
      expect(own?.context, `${THEME} ${selector}`).toEqual([gate]);
    }
  });
});

/**
 * The plates in art/moon-phases/plates/, held to the drawing code they were cut
 * from. The factory is run here on its own, not through render.mjs, so a fault
 * in how the generator cuts the picture up cannot also hide in the check.
 */
describe("the plate files", () => {
  const SIZE = 128;
  const PIXELS = SIZE * SIZE;

  type Draw = (
    ctx: {
      createImageData(w: number, h: number): { data: Uint8ClampedArray };
      putImageData(): void;
    },
    p: number
  ) => void;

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
      "125bfa0cd8161611584e7833b1d2ebb2f8bfddc9fd67e37529f5a26c426e8a19"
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

  // A padded palette is what made Pixel City's first plates 60% zeros.
  it("carry no palette entry that no pixel uses", () => {
    for (const name of NAMES) {
      expect(decodeIndexed(bytesOf(name)).unusedPalette, name).toEqual([]);
    }
  });

  it("are read by a decoder that refuses a damaged chunk", () => {
    const bytes = bytesOf("base");
    const at = bytes.indexOf("PLTE") + 4;
    bytes[at] ^= 1; // one colour, off by one: still a valid palette
    expect(() => decodeIndexed(bytes)).toThrow(/PLTE.*CRC/);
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

  // The zone is set in the factory; render.mjs only repeats it for the test above.
  it("names the zone the factory draws", () => {
    const line =
      /zx = Math\.max\((\d+) - x, x - (\d+), 0\), zy = Math\.max\((\d+) - y, y - (\d+), 0\)/g;
    const found = [...factorySource.matchAll(line)];
    expect(found).toHaveLength(1);
    const [x0, x1, y0, y1] = found[0].slice(1).map(Number);
    expect(manifest().zone).toEqual({ x0, y0, x1, y1 });
    // What the running text covers at 200, 220 and 280px (README.md).
    expect({ x0, y0, x1, y1 }).toEqual({ x0: 20, y0: 32, x1: 108, y1: 96 });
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

/**
 * The list in moonPhasesArt.ts, the files on disk, the rules in styles.css, the
 * view and the build config have to agree, and nothing else checks that they do.
 */
describe("agreement with the stylesheet and the build", () => {
  const THEME = ".gp-theme-moon-phases";
  const SHARED = `${THEME} .gp-moon-phases`;
  const M = SHADOWS.length;
  const shadowCls = (k: number): string => `gp-moon-phases-shadow-${two(k)}`;
  const shadowsAt = (p: number): number[] => SHADOWS.map((_, i) => opacity(shadowCls(i + 1), p));
  const plateRules = rules.filter((r) => /\.gp-moon-phases(?![\w])/.test(r.sel));

  /** A plate's opacity at progress p, worked out from its rule as the browser would. */
  function opacity(cls: string, p: number): number {
    const body = rule(`${THEME} .${cls}`);
    const m = /^\s*opacity:\s*clamp\(0, \((.+)\) \* (\d+), 1\);\s*$/.exec(body);
    if (!m) throw new Error(`cannot read the rule for ${cls}: ${body}`);
    const sides = m[1].split(" - ");
    expect(sides, cls).toHaveLength(2);
    const value = (side: string): number => {
      if (side === "var(--gp-progress)") return p;
      const f = /^([\d.]+)(?: \/ (\d+))?$/.exec(side);
      if (!f) throw new Error(`cannot read "${side}" in the rule for ${cls}`);
      return Number(f[1]) / Number(f[2] ?? 1);
    };
    return Math.min(1, Math.max(0, (value(sides[0]) - value(sides[1])) * Number(m[2])));
  }

  it("lists the plates bottom to top", () => {
    expect(MOON_PHASES_LAYERS.map((l) => l.cls)).toEqual(NAMES.map((n) => `gp-moon-phases-${n}`));
  });

  it("imports every plate file on disk exactly once, under its own class", () => {
    const source = readFileSync(resolve(root, "moonPhasesArt.ts"), "utf8");
    const imports = [
      ...source.matchAll(/import (\w+) from "\.\/art\/moon-phases\/plates\/([a-z0-9-]+)\.png"/g),
    ];
    const onDisk = readdirSync(platesDir).filter((f) => f.endsWith(".png") && f !== "preview.png");
    expect(imports.map((m) => `${m[2]}.png`).sort()).toEqual(onDisk.sort());
    expect(source.match(/^import /gm)).toHaveLength(imports.length);
    // Two plates swapped in the list would pass everything above.
    for (const [, variable, name] of imports) {
      expect(source).toContain(`{ cls: "gp-moon-phases-${name}", src: ${variable} }`);
    }
  });

  it("resolves every plate to a non-empty source", () => {
    for (const { cls, src } of MOON_PHASES_LAYERS) {
      expect(typeof src, cls).toBe("string");
      expect(src.length, cls).toBeGreaterThan(0);
    }
  });

  it("is what the view builds", () => {
    const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8");
    const loop = /for \(const layer of MOON_PHASES_LAYERS\) \{([\s\S]*?)\n {4}\}/.exec(view);
    expect(loop, "the view has no loop over MOON_PHASES_LAYERS").not.toBeNull();
    expect(loop?.[1]).toContain('this.timerShape.createEl("img", {');
    expect(loop?.[1]).toContain("cls: `gp-art gp-moon-phases ${layer.cls}`");
    expect(loop?.[1]).toContain(
      'attr: { src: layer.src, alt: "", "aria-hidden": "true", draggable: "false" }'
    );
  });

  it("shows the plates, unsmoothed, only inside the theme", () => {
    // The whole list, each declaration once: a search finds `width: 100%`
    // inside `max-width: 100%` and the first of two `position`s. Stacked on
    // the square and filling it (in normal flow only the first plate, the
    // full moon, would show); no opacity, filter or blend, each of which is a
    // mid-tone under the text.
    const shared = rule(SHARED, [], 3); // and its shift at 2x and at 3x
    const declarations = shared
      .split(";")
      .map((d) => d.trim().replace(/\s+/g, " "))
      .filter(Boolean);
    expect(declarations).toEqual([
      "display: block",
      "position: absolute",
      "inset: 0",
      "width: 100%",
      "height: 100%",
      "object-fit: cover",
      "image-rendering: pixelated",
      "transform: translate(calc(1px / 256), calc(1px / 256))",
      "z-index: 1",
      "pointer-events: none",
      "user-select: none",
    ]);
    for (const r of plateRules) expect(namesClass(r.sel, "gp-theme-moon-phases"), r.sel).toBe(true);
  });

  // A later rule that reaches the plates another way (`.gp-art`, `img`, the
  // shape's children) would win over the shared rule and pass every test that
  // reads only that rule: no shift, no position, a blur.
  it("no other rule of the theme reaches the plates", () => {
    const reaching = rules
      .filter((r) => namesClass(r.sel, "gp-theme-moon-phases"))
      .filter((r) => /\.gp-art\b|\bimg\b|\.gp-timer-shape\s*>|\.gp-timer-shape\s+\*/.test(r.sel))
      .map((r) => r.sel);
    expect(reaching).toEqual([]);
    const moving = rules
      .filter((r) => namesClass(r.sel, "gp-theme-moon-phases"))
      .filter((r) => /(^|[\s;{])(transform|translate|scale|rotate|zoom)\s*:/.test(r.body))
      .map((r) => `${r.context.join()} ${r.sel}`.trim());
    expect(moving).toEqual([
      SHARED,
      `@media (min-resolution: 1.5dppx) ${SHARED}`,
      `@media (min-resolution: 2.5dppx) ${SHARED}`,
    ]);
  });

  // 128 art pixels on a square that is no multiple of 128: where a screen
  // pixel's centre lies exactly on the edge between two art pixels, which one
  // it shows is the last bit of the browser's arithmetic. In Obsidian those
  // columns (27, 82, 137 and 192 of 220) flipped from one repaint to the next.
  describe("the plates sit a fraction of a pixel off the grid", () => {
    const SHIFT = /transform:\s*translate\(calc\(1px \/ (\d+)\), calc\(1px \/ (\d+)\)\);/;
    const shiftRules = rules.filter((r) => r.sel === SHARED && /transform/.test(r.body));
    /** CSS pixels the plates are moved by on a screen of this density. */
    const shiftAt = (dpr: number): number => {
      let part = 256;
      if (dpr >= 1.5) part = 512;
      if (dpr >= 2.5) part = 768;
      return 1 / part;
    };
    /** How near a pixel's centre comes to an edge between art pixels, in device pixels. */
    const margin = (size: number, by: number): number => {
      let least = Infinity;
      for (let n = 0; n < size; n++) {
        const at = ((n + 0.5 - by) * 128) / size;
        least = Math.min(least, (Math.abs(at - Math.round(at)) * size) / 128);
      }
      return least;
    };

    it("by 1/256 of a device pixel on both axes: 1/256px, and 1/512 and 1/768 at 2x and 3x", () => {
      expect(
        shiftRules.map((r) => ({ gate: r.context.join(), part: Number(SHIFT.exec(r.body)?.[1]) }))
      ).toEqual([
        { gate: "", part: 256 },
        { gate: "@media (min-resolution: 1.5dppx)", part: 512 },
        { gate: "@media (min-resolution: 2.5dppx)", part: 768 },
      ]);
      for (const r of shiftRules) {
        const both = SHIFT.exec(r.body);
        expect(both?.[2], r.context.join()).toBe(both?.[1]);
        expect(r.body.match(/transform/g)?.length, r.context.join()).toBe(1);
      }
      // The density rules change nothing else about the plates.
      for (const r of rules.filter((r) => r.sel === SHARED && r.context.length > 0))
        expect(r.body.trim().replace(SHIFT, ""), r.context.join()).toBe("");
    });

    it("unshifted, four columns of a 220px square sit exactly on an edge", () => {
      const on = [];
      for (let n = 0; n < 220; n++) if (Number.isInteger(((n + 0.5) * 128) / 220)) on.push(n);
      expect(on).toEqual([27, 82, 137, 192]);
      expect(margin(220, 0)).toBe(0);
    });

    // Every whole number of device pixels, odd ones too: a square of 210.5px
    // is 421 device pixels at 2x, and 1/256 of a CSS pixel put one column and
    // one row of every odd size back on an edge there.
    it("at 1x, 2x and 3x no centre is within 1/256 of a device pixel of an edge, at any size", () => {
      for (const dpr of [1, 2, 3]) {
        for (let size = 100 * dpr; size <= 400 * dpr; size++) {
          const least = margin(size, shiftAt(dpr) * dpr);
          expect(least, `${size} device px at ${dpr}x`).toBeGreaterThanOrEqual(1 / 256 - 1e-9);
        }
      }
    });

    it("the one shift for every density would not do: 1/256px ties at 2x on odd sizes", () => {
      expect(margin(421, (1 / 256) * 2)).toBeLessThan(1e-9);
      expect(margin(507, (1 / 256) * 2)).toBeLessThan(1e-9);
    });

    it("on a zoomed screen (1.25x, 1.5x, 2.5x) no centre is on an edge either", () => {
      for (const dpr of [1.25, 1.5, 2.5]) {
        for (let size = Math.ceil(100 * dpr); size <= 400 * dpr; size++) {
          const least = margin(size, shiftAt(dpr) * dpr);
          expect(least, `${size} device px at ${dpr}x`).toBeGreaterThan(1 / 1024);
        }
      }
    });
  });

  // --gp-progress is already eased on .gp-timer-visual; a second ease would
  // leave slices half-transparent for most of a second at every step.
  // Every rule of the theme, so a selector that reaches the plates without
  // naming one (`.gp-timer-shape img`) is caught too.
  const reducedMotion = "@media (prefers-reduced-motion: reduce)";
  const stillSelector = ".gp-theme-moon-phases .gp-timer-visual";
  const scanSelector = ".gp-theme-moon-phases .gp-timer-time";
  /** The reveal's four rules, the only ones of the theme that may carry a transition. */
  const REVEAL = [
    scanSelector,
    ".gp-theme-moon-phases .gp-state-running .gp-timer-time",
    ".gp-theme-moon-phases .gp-timer-visual:hover .gp-timer-time",
    ".gp-theme-moon-phases .gp-timer-visual.gp-peek .gp-timer-time",
  ];
  const isStill = (r: (typeof rules)[number]): boolean =>
    r.sel === stillSelector && r.context.join() === reducedMotion;

  it("puts no transition on any plate, or anywhere else in the theme", () => {
    const own = rules.filter((r) => namesClass(r.sel, "gp-theme-moon-phases"));
    expect(own.length).toBeGreaterThan(plateRules.length);
    for (const r of own.filter((r) => !isStill(r) && !REVEAL.includes(r.sel)))
      expect(r.body, r.sel).not.toMatch(/transition/);
  });

  // The clock's reveal: rows from the top, in steps, and only where motion is
  // welcome. One registered number is stepped and sizes the clock's box and
  // its margin; opacity only ever switches. Whole bodies, so that a second
  // declaration cannot win unseen.
  describe("the running clock's scan-line reveal", () => {
    const motion = "@media (prefers-reduced-motion: no-preference)";
    const body = (sel: string, context: string[]): string[] => {
      const found = rules.filter((r) => r.sel === sel);
      expect(found.length, sel).toBe(1);
      expect(found[0].context, sel).toEqual(context);
      return found[0].body
        .split(";")
        .map((d) => d.trim().replace(/\s+/g, " "))
        .filter(Boolean);
    };
    const step = "--gp-moon-rows 0.4s steps(8, end)";
    const shown = [
      "--gp-moon-rows: 1",
      "opacity: 1",
      `transition: ${step}, opacity 0s, color 0.25s ease`,
    ];
    const hiddenSel = `${THEME} .gp-state-running .gp-timer-time`;
    const hoverSel = `${THEME} .gp-timer-visual:hover .gp-timer-time`;
    const peekSel = `${THEME} .gp-timer-visual.gp-peek .gp-timer-time`;

    it("registers the number, at 1: every other theme's clock is whole", () => {
      const registered = /@property\s+--gp-moon-rows\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
      expect(registered.replace(/\s+/g, " ").trim()).toBe(
        'syntax: "<number>"; inherits: false; initial-value: 1;'
      );
    });

    it("sizes the clock's one line and its margin from that number, so nothing moves", () => {
      expect(body(scanSelector, [motion])).toEqual([
        "overflow: hidden",
        "max-height: calc(var(--gp-moon-rows) * 1em)",
        "margin-bottom: calc(0.65rem + (1 - var(--gp-moon-rows)) * 1em)",
        `transition: ${step}, opacity 0s, color 0.25s ease`,
      ]);
      // The shared clock is one line of line-height 1 with this margin under it.
      const shared = rules.filter((r) => r.sel === ".gp-timer-time" && r.context.length === 0);
      expect(shared[0].body).toMatch(/line-height:\s*1;/);
      expect(shared[0].body).toMatch(/margin-bottom:\s*0\.65rem;/);
    });

    // Lengths in em are new lengths whenever the font size changes, and
    // `max-height: none` in another theme is nothing to step from.
    it("steps the number and never a length", () => {
      for (const r of rules.filter((r) => r.sel.endsWith(" .gp-timer-time")))
        expect(r.body, r.sel).not.toMatch(/transition:[^;]*(max-height|margin|height)/);
    });

    // At rest 0, so a change of theme mid-session finds the clock hidden; and
    // only after the last row, so the rows are not cut short.
    it("hides it at 0 rows, with opacity off only after the wipe", () => {
      expect(body(hiddenSel, [motion])).toEqual([
        "--gp-moon-rows: 0",
        "opacity: 0",
        `transition: ${step}, opacity 0s linear 0.4s, color 0.25s ease`,
      ]);
    });

    it("on hover and on a touch peek it is whole again, with opacity on at once", () => {
      expect(body(hoverSel, [motion, "@media (hover: hover)"])).toEqual(shown);
      expect(body(peekSel, [motion, "@media (hover: none) and (pointer: coarse)"])).toEqual(shown);
    });

    // One more rule on the clock (a fade, a duration) would win or add to
    // these and pass them all.
    it("these four and the overtime size are the theme's only rules on the clock", () => {
      const onClock = rules
        .filter((r) => namesClass(r.sel, "gp-theme-moon-phases") && /\.gp-timer-time/.test(r.sel))
        .map((r) => r.sel);
      expect(onClock).toEqual([
        `${THEME} .gp-timer-time.gp-overtime`,
        scanSelector,
        hiddenSel,
        hoverSel,
        peekSel,
      ]);
    });

    // Obsidian's review flags it as partly supported (DESIGN.md entry 6, item 4).
    it("uses no clip-path anywhere in the stylesheet", () => {
      expect(css).not.toMatch(/clip-path/);
    });
  });

  // The shared ease on --gp-progress would sweep the shadow's hard edge across
  // the moon on Skip and Reset.
  it("stops the progress ease under reduced motion", () => {
    const still = rules.filter(isStill);
    expect(still.length).toBe(1);
    expect(still[0].body.trim()).toBe("transition: none;");
  });

  it("only addresses plate classes the view builds", () => {
    const built = new Set(MOON_PHASES_LAYERS.map((l) => l.cls));
    const addressed = [...css.matchAll(/\.(gp-moon-phases-[\w-]+)/g)].map((m) => m[1]);
    expect(addressed.length).toBeGreaterThan(0);
    expect(addressed.filter((cls) => !built.has(cls))).toEqual([]);
  });

  it("stars-0 and the base have no opacity rule", () => {
    for (const cls of ["gp-moon-phases-base", "gp-moon-phases-stars-0"]) {
      expect(rules.filter((r) => namesClass(r.sel, cls)).map((r) => r.sel)).toEqual([]);
    }
  });

  // The rules are generated: change render.mjs and paste its rules.css again.
  it("carries the generator's plate rules, whole", () => {
    const flat = (r: { context: string[]; sel: string; body: string }): string =>
      [...r.context, r.sel, r.body.trim().replace(/\s+/g, " ")].join(" | ");
    const generated = parseRules(
      stripComments(readFileSync(resolve(platesDir, "rules.css"), "utf8"))
    );
    expect(generated).toHaveLength(STARS.length - 1 + M);
    const pasted = plateRules.filter((r) => r.sel !== SHARED);
    expect(pasted.map(flat)).toEqual(generated.map(flat));
  });

  it("gives slice k the threshold k / M at the manifest's slope", () => {
    const { slope } = manifest();
    expect(slope).toBe(10000000);
    for (let k = 1; k <= M; k++) {
      expect(rule(`${THEME} .${shadowCls(k)}`)).toContain(
        `(${k} / ${M} - var(--gp-progress)) * ${slope}`
      );
    }
  });

  it("brings each star wave in at the manifest's threshold", () => {
    const { starThresholds } = manifest();
    for (let w = 1; w < STARS.length; w++) {
      const cls = `gp-moon-phases-stars-${w}`;
      expect(rule(`${THEME} .${cls}`), cls).toMatch(/\) \* 100, 1\);/);
      expect(opacity(cls, starThresholds[w]), cls).toBe(0);
      expect(opacity(cls, starThresholds[w] + 0.011), cls).toBe(1);
    }
  });

  // A half-transparent slice is a mid-tone band under the text. These are
  // moments between steps, where most of a session is spent.
  it("between steps: no slice is partial for more than 1 / slope of a session", () => {
    for (const p of [0.011, 0.25 + 1 / 96, 0.5137, 0.9 + 1 / 300]) {
      for (let k = 1; k <= M; k++) {
        expect([0, 1], `slice ${k} at ${p}`).toContain(opacity(shadowCls(k), p));
      }
    }
  });

  // The clock moves progress once a second and then rests there, so a fade
  // one seventh of a tick wide (the first slope, 10000) held a sliver of grey
  // pixels on the shadow's edge for a whole second, at one step in seven.
  it("a ticking session never rests on a half-switched slice", () => {
    for (const seconds of [5 * 60, 25 * 60, 50 * 60]) {
      for (let hundredth = 0; hundredth < 100; hundredth += 7) {
        for (let n = 0; n < seconds; n++) {
          const p = (n + hundredth / 100) / seconds;
          const k = Math.floor(p * M) + 1; // the only slice that can be mid-switch
          if (k > M) continue;
          expect([0, 1], `slice ${k}, second ${n}.${hundredth} of ${seconds}`).toContain(
            opacity(shadowCls(k), p)
          );
        }
      }
    }
  });

  // The ease on Skip and Reset can overshoot, and k / M is itself a boundary.
  it("edges of the range: every opacity stays in 0…1 and the right slices show", () => {
    const showing = (j: number): number[] => SHADOWS.map((_, i) => (i < j ? 0 : 1));
    expect(shadowsAt(-0.05)).toEqual(showing(0));
    expect(shadowsAt(0)).toEqual(showing(0));
    for (let j = 1; j < M; j++) expect(shadowsAt(j / M), `step ${j}`).toEqual(showing(j));
    expect(shadowsAt(1)).toEqual(showing(M));
    expect(shadowsAt(1.05)).toEqual(showing(M));
    for (let w = 1; w < STARS.length; w++) {
      expect(opacity(`gp-moon-phases-stars-${w}`, -0.05)).toBe(0);
      expect(opacity(`gp-moon-phases-stars-${w}`, 1.05)).toBe(1);
    }
  });

  it("is bundled into main.js by rollup", () => {
    const rollup = readFileSync(resolve(root, "rollup.config.mjs"), "utf8");
    expect(rollup).toMatch(/include:\s*\[[^\]]*"\*\*\/\*\.png"/);
  });
});
