import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { logger } from "../logger";
import { MOON_FONT_FAMILY, registerMoonFont } from "../moonPhasesFont";
import { parseRules, stripComments } from "./cssRules";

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
  return found[0].body;
}

type FakeDoc = Document & { fonts: Set<FontFace> };
const fakeDoc = (defaultView: unknown = null): FakeDoc =>
  ({ fonts: new Set<FontFace>(), defaultView }) as unknown as FakeDoc;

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
    // The name table (copyright, licence) is kept whole.
    expect(readFileSync(resolve(fontDir, "subset.sh"), "utf8")).toContain("--name-IDs='*'");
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
    expect(body("override onOpen(): Promise<void> {")).toContain(
      "registerMoonFont(container.doc);"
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
