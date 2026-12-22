import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { logger } from "../logger";
import { MOON_FONT_FAMILY, registerMoonFont, unregisterMoonFonts } from "../moonPhasesFont";
import { namesClass, parseRules, stripComments } from "./cssRules";

/**
 * The Moon Phases theme's pixel face: the file, how it reaches a document, and
 * where the view asks for it. No test here can see the text drawn in it.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fontDir = resolve(root, "art/fonts/pixelify-sans");
const subset = resolve(fontDir, "GP-PixelifySans.woff2");
const text = (file: string): string => readFileSync(resolve(root, file), "utf8");

const rules = parseRules(stripComments(text("styles.css")));
/** The body of the one rule with exactly this selector (as in moonPhasesArt.test.ts). */
function rule(selector: string): string {
  const found = rules.filter((r) => r.sel === selector);
  expect(found.length, `${selector} rules in styles.css`).toBe(1);
  expect(found[0].context, `${selector}: the at-rules around it`).toEqual([]);
  return found[0].body;
}

interface Metrics {
  digitAdvance: Record<string, Record<string, number>>;
  digitsKernedWithWhatFollows: string[];
  five: { points: number; box: Record<string, number> };
  characters: string;
  copyright: string;
  licence: string;
  licenceUrl: string;
  sha256: string;
}
/** Written by the font's build script, from the file it built. */
const metrics = (): Metrics =>
  JSON.parse(readFileSync(resolve(fontDir, "metrics.json"), "utf8")) as Metrics;

type FakeDoc = Document & { fonts: Set<FontFace> };
const fakeDoc = (defaultView: unknown = null): FakeDoc =>
  ({ fonts: new Set<FontFace>(), defaultView }) as unknown as FakeDoc;
/** A document in an open window that cannot make a face: the tests pass their own. */
const openDoc = (): FakeDoc & { defaultView: { closed: boolean } } =>
  fakeDoc({ closed: false }) as FakeDoc & { defaultView: { closed: boolean } };

function fakeFace(opts: { fail?: boolean } = {}): FontFace {
  const face = {
    load: () => (opts.fail ? Promise.reject(new Error("bad font")) : Promise.resolve(face)),
  };
  return face as unknown as FontFace;
}

/** Lets a load's then and catch run. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the font file", () => {
  it("ships a WOFF2 under 24 KB", () => {
    expect(readFileSync(subset).subarray(0, 4).toString("latin1")).toBe("wOF2");
    expect(statSync(subset).size).toBeLessThan(24 * 1024);
  });

  it("keeps the licence beside the font", () => {
    const licence = readFileSync(resolve(fontDir, "OFL.txt"), "utf8");
    expect(licence).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/);
    // A reserved name would stand on the copyright line; with one, a subset
    // could not keep the font's name.
    expect(licence.split(/\r?\n/)[0]).toMatch(/^Copyright .*Pixelify Sans Project Authors/);
    expect(licence.split(/\r?\n/)[0]).not.toMatch(/reserved font name/i);
    expect(existsSync(resolve(fontDir, "PixelifySans[wght].ttf"))).toBe(true);
  });

  // The build script reads these back from the finished WOFF2 (name IDs 0, 13
  // and 14): they are what a copy of the font alone still says.
  it("keeps the copyright and licence records inside the shipped font", () => {
    const { copyright, licence, licenceUrl } = metrics();
    expect(copyright).toMatch(/^Copyright .*Pixelify Sans Project Authors/);
    expect(licence).toMatch(/SIL Open Font License, Version 1\.1/);
    expect(licenceUrl).toMatch(/^https:\/\/scripts\.sil\.org\/OFL$/);
  });

  // Every other number in metrics.json is about the file it was written from.
  // Without this, a font rebuilt or replaced by hand leaves them saying the old.
  it("has metrics written from the committed file", () => {
    const digest = createHash("sha256").update(readFileSync(subset)).digest("hex");
    expect(metrics().sha256).toBe(digest);
  });

  // The face has no tabular figures of its own, so `tabular-nums` alone does
  // nothing: art/fonts/pixelify-sans/tabular.py makes the digits equal.
  it("has ten digits of one width at every weight, and no kerning after them", () => {
    const { digitAdvance, digitsKernedWithWhatFollows } = metrics();
    expect(Object.keys(digitAdvance)).toEqual(["400", "500", "600", "700"]);
    for (const [weight, advances] of Object.entries(digitAdvance)) {
      expect(Object.keys(advances).join(""), weight).toBe("0123456789");
      expect(new Set(Object.values(advances)).size, `widths at ${weight}`).toBe(1);
      expect(advances["0"], weight).toBeGreaterThan(0);
    }
    expect(digitsKernedWithWhatFollows).toEqual([]);
  });

  // Everything the square can say in English: a character the file lacks is
  // drawn in the fallback face, two typefaces in one clock, and nothing fails.
  it("holds Basic Latin whole, and so every character the timer writes", () => {
    let basicLatin = "";
    for (let c = 0x20; c <= 0x7e; c++) basicLatin += String.fromCharCode(c);
    expect(metrics().characters).toBe(basicLatin);
    for (const said of ["+00:00", "Focus", "Rest", "Total: 127:10", "Ends 12:30 PM (+1 day)"])
      for (const ch of said) expect(metrics().characters, `"${ch}" of "${said}"`).toContain(ch);
  });

  // OFL 1.1, condition 2: each copy carries the copyright notice and the
  // licence. A user's copy is main.js, and OFL.txt is not installed with it.
  it("carries the whole licence in the module that carries the font", () => {
    const licence = readFileSync(resolve(fontDir, "OFL.txt"), "utf8").replace(/\r/g, "");
    expect(licence.split("\n").length).toBeGreaterThan(80);
    // As one text, in order: every line being somewhere would pass a shuffle.
    const squeeze = (t: string): string => t.replace(/[ \t]+$/gm, "").trim();
    const source = text("moonPhasesFont.ts").replace(/^ \*(?: |$)/gm, "");
    expect(squeeze(source)).toContain(squeeze(licence));
  });

  // The licence is a comment, and a user's copy is what the compiler writes.
  it("the build keeps comments", () => {
    const tsconfig = text("tsconfig.json");
    expect(tsconfig).not.toMatch(/"removeComments"\s*:\s*true/);
    expect(text("rollup.config.mjs")).not.toMatch(/terser|minify|comments:\s*false/);
  });

  // The face's own 5 is its S with the upper bowl closed, so "15:30" read as
  // "18:30". redraw.py draws another, in the old one's box, and has to run on
  // the subset before tabular.py writes metrics.json from the finished file.
  it("ships the redrawn 5", () => {
    const script = readFileSync(resolve(fontDir, "subset.sh"), "utf8");
    const at = (name: string): number => script.indexOf(`"$dir/${name}" "$dir/GP-PixelifySans`);
    expect(at("redraw.py")).toBeGreaterThan(-1);
    expect(at("tabular.py")).toBeGreaterThan(at("redraw.py"));
    // Read back at Regular. The original 5 has other points.
    expect(metrics().five).toEqual({
      points: 20,
      box: { xMin: 60, yMin: -12, xMax: 525, yMax: 631 },
    });
  });

  // For the fallback font, whose tabular figures are a feature.
  it("the clock and the total line ask for tabular figures, and the theme leaves that alone", () => {
    for (const selector of [".gp-timer-time", ".gp-total-time"]) {
      const own = rules.filter((r) => r.sel === selector && r.context.length === 0);
      expect(own.length, selector).toBe(1);
      expect(own[0].body, selector).toMatch(/font-variant-numeric:\s*tabular-nums;/);
    }
    for (const r of rules.filter((r) => namesClass(r.sel, "gp-theme-moon-phases"))) {
      expect(r.body, r.sel).not.toMatch(/font-variant|font-feature|(?:^|[\s;])font:/);
    }
  });

  it("rollup inlines woff2", () => {
    expect(text("rollup.config.mjs")).toMatch(/include:\s*\[[^\]]*"\*\*\/\*\.woff2"[^\]]*\]/);
  });
});

describe("registerMoonFont", () => {
  it("registers once per document", async () => {
    const doc = fakeDoc();
    const made: string[] = [];
    const face = fakeFace();
    const make = (family: string): FontFace => (made.push(family), face);
    registerMoonFont(doc, make);
    registerMoonFont(doc, make);
    await settle();
    registerMoonFont(doc, make);
    await settle();
    expect(made).toEqual(["GP Pixelify Sans"]);
    expect([...doc.fonts]).toEqual([face]);
  });

  it("a second document gets its own registration", async () => {
    const [one, two] = [fakeDoc(), fakeDoc()];
    const made: string[] = [];
    const make = (family: string): FontFace => (made.push(family), fakeFace());
    registerMoonFont(one, make);
    registerMoonFont(two, make);
    await settle();
    expect(made.length).toBe(2);
    expect(one.fonts.size).toBe(1);
    expect(two.fonts.size).toBe(1);
  });

  it("a rejected load adds nothing, does not throw and warns once", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const doc = fakeDoc();
    const make = (): FontFace => fakeFace({ fail: true });
    expect(() => registerMoonFont(doc, make)).not.toThrow();
    await settle();
    registerMoonFont(doc, make);
    await settle();
    expect(doc.fonts.size).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a document that cannot make a face warns and does not throw", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    expect(() => registerMoonFont(fakeDoc())).not.toThrow(); // no window, so no FontFace
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Nothing may reach onOpen: a throw there leaves the panel empty.
  it("no document at all warns and does not throw", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    expect(() => registerMoonFont(undefined as unknown as Document)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Without the range, FontFace declares the file as 400 only: the browser
  // then draws the clock at 400 and thickens it artificially.
  it("makes the face in the document's own window, with the file's weight range", async () => {
    const calls: unknown[][] = [];
    class FakeFontFace {
      constructor(...args: unknown[]) {
        calls.push(args);
      }
      load(): Promise<this> {
        return Promise.resolve(this);
      }
    }
    const doc = fakeDoc({ FontFace: FakeFontFace });
    registerMoonFont(doc);
    await settle();
    expect(calls.length).toBe(1);
    expect(calls[0][0]).toBe(MOON_FONT_FAMILY);
    expect(calls[0][1]).toMatch(/^url\(.+\)$/);
    expect(calls[0][2]).toEqual({ weight: "400 700" });
    expect(doc.fonts.size).toBe(1);
  });
});

// document.fonts outlives the plugin, and the module starts empty each time
// main.js runs again. Each test here loads a fresh copy of the module, as a
// disable and enable does.
describe("unregisterMoonFonts", () => {
  const fresh = async (): Promise<typeof import("../moonPhasesFont")> => {
    vi.resetModules();
    return import("../moonPhasesFont");
  };

  it("takes back every face it added, from every document", async () => {
    const font = await fresh();
    const [one, two] = [openDoc(), openDoc()];
    const theirs = fakeFace(); // another plugin's face: not ours to take
    one.fonts.add(theirs);
    font.registerMoonFont(one, () => fakeFace());
    font.registerMoonFont(two, () => fakeFace());
    await settle();
    expect([one.fonts.size, two.fonts.size]).toEqual([2, 1]);
    font.unregisterMoonFonts();
    expect([...one.fonts]).toEqual([theirs]);
    expect(two.fonts.size).toBe(0);
  });

  it("five disables and enables leave one face, not five", async () => {
    const doc = openDoc();
    for (let load = 0; load < 5; load++) {
      const font = await fresh();
      font.registerMoonFont(doc, () => fakeFace());
      await settle();
      expect(doc.fonts.size, `load ${load + 1}`).toBe(1);
      if (load < 4) font.unregisterMoonFonts();
    }
  });

  it("a load that lands after unload adds nothing", async () => {
    const font = await fresh();
    const doc = openDoc();
    font.registerMoonFont(doc, () => fakeFace());
    font.unregisterMoonFonts();
    await settle();
    expect(doc.fonts.size).toBe(0);
  });

  it("a set that refuses does not throw, and the others are still emptied", async () => {
    const font = await fresh();
    const [closed, open] = [openDoc(), openDoc()];
    font.registerMoonFont(closed, () => fakeFace());
    font.registerMoonFont(open, () => fakeFace());
    await settle();
    closed.fonts.delete = () => {
      throw new Error("the window is gone");
    };
    expect(() => font.unregisterMoonFonts()).not.toThrow();
    expect(open.fonts.size).toBe(0);
  });

  it("is safe with nothing registered, and twice", () => {
    expect(() => {
      unregisterMoonFonts();
      unregisterMoonFonts();
    }).not.toThrow();
  });

  // A pop-out that has closed: its document must not be held until unload.
  it("forgets a closed window at the next registration, and keeps the open ones", async () => {
    const font = await fresh();
    const [popout, main, later] = [openDoc(), openDoc(), openDoc()];
    let deletes = 0;
    font.registerMoonFont(popout, () => fakeFace());
    font.registerMoonFont(main, () => fakeFace());
    await settle();
    popout.defaultView.closed = true;
    popout.fonts.delete = () => (deletes++, true);
    font.registerMoonFont(later, () => fakeFace());
    await settle();
    font.unregisterMoonFonts();
    expect(deletes, "the closed window was already forgotten").toBe(0);
    expect([main.fonts.size, later.fonts.size]).toEqual([0, 0]);
  });

  it("the plugin calls it when it unloads", () => {
    const main = text("main.ts")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\s+/g, " ");
    expect(main).toContain('import { unregisterMoonFonts } from "./moonPhasesFont";');
    expect(main).toMatch(
      /override onunload\(\) \{ this\.api = undefined; this\.unloaded = true; setTimeMarkerSource\(\(\) => false\); unregisterMoonFonts\(\);/
    );
  });
});

describe("where it is used", () => {
  it("the view registers at open and when the panel changes window", () => {
    const view = text("GentlePomoView.ts")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\s+/g, " ");
    const body = (start: string): string => {
      const from = view.indexOf(start);
      expect(from, start).toBeGreaterThan(-1);
      return view.slice(from, view.indexOf("/**", from));
    };
    // By order, so a call moved into a callback or another method fails.
    expect(body("override onOpen(): Promise<void> {")).toMatch(
      /^override onOpen\(\): Promise<void> \{ const container = this\.containerEl; container\.empty\(\); container\.addClass\("gp-root"\); registerMoonFont\(container\.doc\);/
    );
    // Before the early return, which is about the music frame's window.
    expect(body("private panelChangedWindows(): void {")).toMatch(
      /^private panelChangedWindows\(\): void \{ registerMoonFont\(this\.containerEl\.doc\); if/
    );
  });

  it("the stack has a fallback", () => {
    expect(rule(".gp-theme-moon-phases")).toMatch(
      /--gp-font-display:\s*"GP Pixelify Sans",\s*var\(--gp-font-rounded\);/
    );
  });
});
