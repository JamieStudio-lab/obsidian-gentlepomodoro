import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { THEMES } from "../themes";
import { namesClass, parseRules, stripComments } from "./cssRules";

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
