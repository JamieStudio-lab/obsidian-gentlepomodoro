import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { CAPTION_NAME_FADE_MS, VIEW_TYPE_GENTLE_POMO } from "../constants";
import { THEME_IDS, themeClass } from "../themes";
import {
  bodyAt,
  namesClass,
  parseRules,
  selectorText,
  stripComments,
  themeSnapshot,
  type CssRule,
} from "./cssRules";

/**
 * The stylesheet's own test suite.
 *
 * Nothing else can see styles.css: no other suite references a `gp-` class,
 * and computed styles only exist inside a running Obsidian. So the rules that
 * hold this file together were, until 0.6.0, enforced by comments — which is
 * how `--gp-shadow-rgb` came to be read six times and declared nowhere for the
 * whole life of the theme feature, rendering a fallback nobody had chosen.
 *
 * These are text checks, deliberately. They cannot tell you a colour is ugly
 * or a layout is broken. They can tell you a token is a typo, a token is dead,
 * a theme has started reaching into another theme, or a value that must agree
 * with TypeScript has quietly stopped agreeing — which is every regression
 * this file has actually shipped.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(resolve(root, "styles.css"), "utf8");

/** Everything before the first rule: the :root block and its comments. */
const TOKEN_BLOCK_END = css.indexOf("/* Enforce the minimum height");
const tokenBlock = css.slice(0, TOKEN_BLOCK_END);
const rules = css.slice(TOKEN_BLOCK_END);

const declared = new Set([...css.matchAll(/^\s*(--gp-[a-z0-9-]+)\s*:/gm)].map((m) => m[1]));
const consumed = new Set([...css.matchAll(/var\(\s*(--gp-[a-z0-9-]+)/g)].map((m) => m[1]));

/** Comments removed, so prose naming a selector cannot be read as that rule. */
const stripped = stripComments(rules);

/** The selector text that owns the declaration at `pos`. */
const selectorOf = (text: string, pos: number): string => {
  const open = text.lastIndexOf("{", pos);
  const prev = Math.max(text.lastIndexOf("}", open), text.lastIndexOf("{", open - 1));
  return text.slice(prev + 1, open).trim();
};

/**
 * Every style rule in the comment-free stylesheet: selector list, body, and
 * the at-rule preludes around it.
 *
 * Whole rules, never lines. Prettier writes each selector of a list on its own
 * line and wraps a long descendant selector across several, so a line scan can
 * see neither a whole selector nor a whole selector list — which is how "never
 * names two different theme classes" came to pass for the one edit it existed
 * to stop. See tests/cssRules.ts.
 */
const styleRules: CssRule[] = parseRules(stripped);

/**
 * Class count, per comma-separated selector.
 *
 * It stands in for specificity — nothing in this stylesheet uses ids, elements
 * or pseudo-classes in a way that changes the comparison — and it is counted
 * PER SELECTOR because that is the unit the cascade compares. A selector list
 * has no specificity of its own: each of its selectors is weighed separately
 * against each of the other rule's. An earlier count ran over the whole list,
 * so a two-selector (0,2,0) rule scored 4 and beat a (0,3,0) rule it loses to.
 */
const classes = (sel: string): number => (sel.match(/\.[a-z0-9_-]+/gi) ?? []).length;
const parts = (sel: string): number[] => sel.split(",").map((s) => classes(s));

/** Strings gone as well — only the guard below has to read past a value. */
const stripStrings = (text: string): string => text.replace(/"[^"\n]*"|'[^'\n]*'/g, '""');

describe("what the rule parser assumes", () => {
  // parseRules never re-parses a style rule's BODY: it takes the balanced text
  // between the braces as declarations and moves on. So a CSS-nested rule —
  // `.gp-root { & .gp-theme-frosted-glass .gp-orb-1 { ... } }` — is not a rule
  // to any guard in this file. It would be invisible to the theme freeze, to
  // the family check, to the two-themes-in-one-rule check and to the glass
  // scoping check below, all of which would stay green while the nested rule
  // repainted whatever it liked. The stylesheet is flat today; this is the
  // assumption written down, so nesting arrives as a failed test rather than
  // as a silent hole in nine other ones.
  it("keeps the stylesheet flat — no style rule contains another", () => {
    const nested = parseRules(stripStrings(stripped))
      .filter((r) => r.body.includes("{"))
      .map((r) => r.sel);
    expect(nested, "a nested style rule is invisible to every guard here").toEqual([]);
  });
});

/**
 * A committed fixture, with line endings normalised — the two theme freezes
 * are compared as text, and a checkout that converted the file to CRLF would
 * otherwise fail every line of the diff for a reason no one could act on.
 */
const fixture = (name: string): string =>
  readFileSync(resolve(root, "tests/fixtures", name), "utf8").replace(/\r\n/g, "\n");

/**
 * Compare against a committed fixture — or, run as
 *   GP_UPDATE_FIXTURES=1 npx vitest run tests/designTokens.test.ts
 * rewrite it from the tree. Opt-in and by hand only: a fixture that refreshed
 * itself would freeze nothing. Review the diff it leaves like any other change,
 * and say in the commit message why a frozen theme moved.
 */
const expectFixture = (name: string, actual: string): void => {
  if (process.env.GP_UPDATE_FIXTURES === "1") {
    writeFileSync(resolve(root, "tests/fixtures", name), actual);
    return;
  }
  expect(actual).toBe(fixture(name));
};

/**
 * Published from TypeScript, so they are read in CSS and never declared there.
 * GentlePomoView sets the first three on `.gp-timer-visual` (see the sky-phase
 * block in its timer listener); main.ts sets `--gp-goal` on the status bar
 * item (updateStatusBar) — today's goal as 0..1, the ring's only input.
 * reviewModal.ts sets `--gp-review-progress` (0..1) on each logged day of
 * Review sessions' calendar, its month bars and its legend's sample ring.
 */
const PUBLISHED_FROM_TS = [
  "--gp-progress",
  "--gp-dusk-opacity",
  "--gp-night-opacity",
  "--gp-goal",
  "--gp-review-progress",
];

describe("token hygiene", () => {
  it("declares every custom property it reads", () => {
    const missing = [...consumed].filter((t) => !declared.has(t) && !PUBLISHED_FROM_TS.includes(t));
    expect(missing, "read but never declared — a typo, or a promise never kept").toEqual([]);
  });

  it("reads every custom property it declares", () => {
    const dead = [...declared].filter((t) => !consumed.has(t));
    expect(dead, "declared but never read — delete it or wire it up").toEqual([]);
  });

  it("never declares on :root a token that reads anything not itself on :root", () => {
    // A custom property resolves its var()s where it is DECLARED. Obsidian
    // declares its palette on <body>, the themes declare theirs on
    // .gp-theme-<id>, the status bar declares its own on .gp-status — so a
    // :root token reading any of them resolves to nothing (or to its fallback)
    // and every rule using it is silently dropped. That is how the focus
    // rings went missing from 0.6.1 to 0.6.8, how three borders went in 0.6.0,
    // and why a theme's --gp-shadow-rgb never reached the drop shadow. Every
    // :root block in the file is checked, and an alias of a body token (one
    // step removed) is caught too.
    const code = stripComments(css);
    const rootBlocks = [...code.matchAll(/(^|\n)\s*:root\s*\{([^}]*)\}/g)].map((m) => m[2]);
    expect(rootBlocks.length).toBeGreaterThan(0);
    const onRoot = new Set(
      rootBlocks.flatMap((b) => [...b.matchAll(/(--gp-[a-z0-9-]+)\s*:/g)].map((m) => m[1]))
    );
    const offenders: string[] = [];
    for (const block of rootBlocks) {
      for (const m of block.matchAll(/(--gp-[a-z0-9-]+)\s*:([^;]*);/g)) {
        const reads = [...m[2].matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map((r) => r[1]);
        if (reads.some((r) => !onRoot.has(r))) offenders.push(m[1]);
      }
    }
    expect(offenders, "declare these where what they read resolves").toEqual([]);
  });

  it("gives the ring colour a body block that resolves it", () => {
    const body = stripComments(tokenBlock.slice(tokenBlock.search(/^body \{/m)));
    expect(body).toMatch(/--gp-focus-ring-color:\s*var\(--interactive-accent\);/);
  });

  it("declares the drop shadows where the theme's shadow colour resolves", () => {
    const shape = stripComments(css.slice(css.indexOf("\n.gp-timer-shape {")));
    const body = shape.slice(0, shape.indexOf("}"));
    expect(body).toContain("--gp-elev-rest:");
    expect(body).toContain("--gp-elev-lift:");
  });

  it("keeps the TypeScript-published variables un-declared in CSS", () => {
    // If one of these ever gains a CSS declaration it would mask the value
    // TypeScript is publishing: the timer would stop tracking the session, or
    // the goal ring would stop filling.
    for (const name of PUBLISHED_FROM_TS) {
      expect(
        declared.has(name),
        `${name} is published from TypeScript (GentlePomoView or main.ts), not declared in CSS`
      ).toBe(false);
    }
  });
});

/**
 * What a theme must declare. Every one is read by a shared rule with today's
 * value as an inline fallback, so a theme that declares nothing still renders —
 * the list is what THEMES.md publishes as the theme API.
 */
const CONTRACT_TOKENS = [
  "--gp-font-display",
  "--gp-ink",
  "--gp-ink-dim",
  "--gp-ink-soft",
  "--gp-ink-faint",
  "--gp-ink-badge",
  "--gp-ink-shadow-lg",
  "--gp-ink-shadow",
  "--gp-ink-overtime",
  "--gp-ink-overtime-glow",
  "--gp-scrim-alpha",
  "--gp-shape-base",
  "--gp-shape-radius",
  "--gp-shadow-rgb",
];

describe("theme independence", () => {
  const themeBlocks = THEME_IDS.map((id) => ({ id, cls: themeClass(id) }));

  it("gives every registered theme a block declaring every contract token", () => {
    for (const { id, cls } of themeBlocks) {
      // `\s*\{` after the class name is the token boundary here: it is what
      // stops the search for `.gp-theme-frosted-glass` landing on
      // `.gp-theme-frosted-glass-2 {`.
      const block = new RegExp(`\\.${cls}\\s*\\{([^}]*)\\}`).exec(css);
      expect(block, `no .${cls} token block in styles.css — see THEMES.md`).not.toBeNull();
      for (const token of CONTRACT_TOKENS) {
        expect(block?.[1], `theme "${id}" must declare ${token}`).toContain(token);
      }
    }
  });

  /**
   * Each theme's artwork nodes, and which themes SHARE a set of them.
   *
   * The two glass themes are built out of one set of nodes — .gp-glass-orbs,
   * .gp-orb-N, .gp-glass-pane, .gp-glass-highlight are created once by the
   * view and each theme styles them under its own class — so "reaching into
   * another theme" can no longer mean "names a node class another theme also
   * uses". It means naming a node class from another FAMILY. Themes inside one
   * family are exempt from each other here, and what keeps THEM apart is the
   * test below: no rule may name two different theme classes.
   */
  const ARTWORK = {
    classic: { family: "gradient layers", nodes: /gp-layer-/ },
    "frosted-glass": { family: "glass", nodes: /gp-(?:glass|orb)/ },
    "frosted-glass-2": { family: "glass", nodes: /gp-(?:glass|orb)/ },
    // Two sets of plates, not one shared set as in the glass family.
    "pixel-city": { family: "pixel plates", nodes: /gp-pixel-city(?!-2(?!\w))/ },
    "pixel-city-2": { family: "pixel plates 2", nodes: /gp-pixel-city-2(?!\w)/ },
    "moon-phases": { family: "moon plates", nodes: /gp-moon-phases/ },
  } as const;

  it("never lets one theme's selector name another family's classes", () => {
    // Frosted Glass used to hide Classic's three layers by name, which is why
    // "classic" was not a theme at all — it was whatever was left over. That
    // shape needs N x (N-1) rules; catching it here keeps it at one block each.
    //
    // Per RULE, not per line: prettier wraps a long descendant selector across
    // several lines, so a theme class and the foreign node class it reaches
    // for can sit on different lines of one selector and a line scan sees
    // neither of them together.
    for (const { id, cls } of themeBlocks) {
      const mine = ARTWORK[id as keyof typeof ARTWORK];
      expect(mine, `theme "${id}" has no artwork family — add one`).toBeDefined();
      for (const other of themeBlocks) {
        const theirs = ARTWORK[other.id as keyof typeof ARTWORK];
        if (!theirs || other.id === id || theirs.family === mine.family) continue;
        // Whole-class match, not includes(): the fourth theme's class has the
        // second theme's class as a prefix.
        const offending = styleRules
          .filter((r) => namesClass(r.sel, cls) && theirs.nodes.test(r.sel))
          .map((r) => r.sel);
        expect(offending, `.${cls} reaches into theme "${other.id}"`).toEqual([]);
      }
    }
  });

  /**
   * The glass family's node classes, as CLASS TOKENS.
   *
   * Substrings would be wrong in both directions: `.gp-orbit` is not an orb,
   * and `gp-glass2-drift-1` is a keyframes name rather than a class. Hence the
   * boundaries — and the optional suffix, which is what keeps `.gp-orb`,
   * `.gp-orb-1` and `.gp-glass-pane` all in and `.gp-glass2-…` out.
   */
  const GLASS_NODE = /\.gp-glass(?:-[a-z0-9-]+)?(?![\w-])|\.gp-orb(?:-\d+)?(?![\w-])/;

  it("scopes every rule on a shared glass node to some theme", () => {
    // The view builds .gp-glass-orbs, .gp-orb-N, .gp-glass-pane and
    // .gp-glass-highlight once and BOTH glass themes style those same nodes.
    // So an unscoped rule on one of them repaints the original theme too — the
    // one 0.6.5 promised to leave exactly as users have it — and passes
    // everything else here, because every other guard starts by asking which
    // theme a rule names: the freeze only collects rules naming the old class,
    // the family check and the two-themes check only look at rules that name a
    // theme at all. Zero exceptions in the tree; keep it that way rather than
    // adding one.
    const offending = styleRules
      .filter((r) => GLASS_NODE.test(r.sel) && !/gp-theme-[a-z0-9-]+/.test(r.sel))
      .map((r) => r.sel);
    expect(offending, "a glass node is painted for every theme at once").toEqual([]);
  });

  it("never names two different theme classes in one rule's selector list", () => {
    // With two themes sharing one set of artwork nodes this is the real
    // independence rule: a rule belongs to exactly one theme. It is also the
    // shape a careless fix for the prefix trap would take — grouping the old
    // and the new selector into one rule, after which neither theme can be
    // changed or deleted without touching the other.
    //
    // The whole SELECTOR LIST, not a line of it. This check used to scan
    // lines, and prettier puts every selector of a list on its own line, so
    // the merge it was written to catch is the one shape that passed it. A
    // rule is the unit here because a rule is what shares a body.
    const offending = styleRules
      .filter((r) => new Set([...r.sel.matchAll(/gp-theme-[a-z0-9-]+/g)].map((m) => m[0])).size > 1)
      .map((r) => r.sel);
    expect(offending, "one rule cannot belong to two themes").toEqual([]);
  });

  it("hides artwork by default so a theme only has to show its own", () => {
    expect(rules).toMatch(/\.gp-art\s*\{[^}]*display:\s*none/);
  });

  describe.each([
    ["gp-theme-pixel-city", "Theme 3: Pixel City (", "end of Theme 3"],
    ["gp-theme-pixel-city-2", "Theme 6: Pixel City 2 (", "end of Theme 6"],
  ])("%s", (cls, banner, endBanner) => {
    /**
     * The text between a Pixel City theme's banner and the section's own end
     * banner. Empty when either is missing — the first test below says which,
     * so a renamed banner fails four tests rather than aborting the file.
     */
    const pixelCity = (() => {
      const title = rules.indexOf(banner);
      if (title === -1) return "";
      // From the banner's own opening `/*`, so the comment stripper below sees
      // the banner as a comment rather than leaving its prose in the text; to
      // the end banner, because the chrome rules after the theme (the goal
      // progress line) are not the theme's and must not be policed as it.
      const start = rules.lastIndexOf("/* ====", title);
      const end = rules.indexOf(endBanner, title);
      return end === -1 ? "" : rules.slice(start, end);
    })();

    it("has a section closed by its own end banner", () => {
      expect(rules.indexOf(banner), "the section banner is gone").toBeGreaterThan(-1);
      const end = rules.indexOf(endBanner);
      expect(end, "the section's end banner is gone").toBeGreaterThan(-1);
      expect(pixelCity.length).toBeGreaterThan(0);
      // The banner must sit between the theme's last rule and the first chrome
      // rule after it — or the slice above polices chrome again, or misses a
      // theme rule that drifted below the banner.
      expect(end, "the end banner sits after the goal-progress chrome").toBeLessThan(
        rules.indexOf(".gp-goal-progress {")
      );
      const after = rules.slice(end).replace(/\/\*[\s\S]*?\*\//g, "");
      const strays = parseRules(after).filter((r) => namesClass(r.sel, cls));
      expect(
        strays.map((r) => r.sel),
        "a rule sits below the end banner"
      ).toEqual([]);
    });

    // THEMES.md, "pick exactly one smoothing route": --gp-progress is already
    // eased over 0.8s by the view. A theme that reads it AND transitions its
    // own plates doubles every skip and reset to ~1.6s — the reason Classic
    // still takes two pre-computed opacities from the view instead.
    it("moves its plates on --gp-progress and on nothing else", () => {
      expect(pixelCity).toMatch(/var\(--gp-progress\)/);
      const eased = pixelCity.replace(/\/\*[\s\S]*?\*\//g, "").match(/transition[\w-]*\s*:[^;]*;/g);
      expect(eased).toBeNull();
    });

    // A theme-scoped animation selector out-specifies the shared reduced-motion
    // `animation: none`, so an ungated one re-enables motion for exactly the
    // people who turned it off. This shipped once already (the mobile frosted
    // pulse); the gate is the fix, and this keeps it on the Pixel City opt-out.
    // Overtime is still running. The opt-out out-specifies the shared overtime
    // rule, so unless it excludes that state it replaces the blue / orange
    // breathing glow with the plain breath — which is what the first cut did.
    it("leaves the overtime glow alone", () => {
      expect(pixelCity).toContain(".gp-state-running:not(.gp-state-overtime) .gp-timer-shape");
      expect(pixelCity).not.toMatch(/\.gp-state-running \.gp-timer-shape/);
    });

    it("gates the pulse opt-out on prefers-reduced-motion", () => {
      const sel = `.${cls} .gp-state-running:not(.gp-state-overtime) .gp-timer-shape`;
      const at = pixelCity.indexOf(sel);
      expect(at, "the pulse opt-out is gone").toBeGreaterThan(-1);
      const gate = pixelCity.lastIndexOf("@media (prefers-reduced-motion: no-preference)", at);
      expect(gate, "the opt-out is not inside a no-preference media block").toBeGreaterThan(-1);
      // and no closing brace of that block sits between the gate and the rule
      const between = pixelCity.slice(gate, at);
      const opens = (between.match(/\{/g) ?? []).length;
      const closes = (between.match(/\}/g) ?? []).length;
      expect(opens - closes, "the opt-out sits after the gated block closed").toBe(1);
    });
  });
});

describe("focus rings", () => {
  // Both rules are (0,2,0), so ONLY source order decides. The station list is
  // overflow-y: auto with a max-height, so it needs the inset offset or the
  // ring is clipped at the first and last visible row — the two rows most
  // likely to have it. If the shared rule ever moves below, that clipping
  // comes back and only at the scroll edges.
  it("declares the shared row ring before the station list's inset one", () => {
    // Comments are stripped first: the prose above these rules names both
    // selectors, and matching that text finds the wrong order.
    const code = rules.replace(/\/\*[\s\S]*?\*\//g, "");
    const shared = code.indexOf(".gp-task-item:focus-visible");
    const station = code.indexOf(".gp-station-item:focus-visible");
    expect(shared, "the shared focus rule is gone").toBeGreaterThan(-1);
    expect(station, "the station focus rule is gone").toBeGreaterThan(-1);
    expect(shared).toBeLessThan(station);
  });

  it("gives every control class a ring", () => {
    for (const cls of [
      ".gp-btn",
      ".gp-btn-full",
      ".gp-icon-btn",
      ".gp-reset-button",
      ".gp-task-item",
      ".gp-segmented-btn",
      ".gp-station-item",
      ".gp-goal-progress",
    ]) {
      expect(rules, `${cls} has no :focus-visible rule`).toContain(`${cls}:focus-visible`);
    }
  });

  it("marks the panel's goal line as the button it is (0.6.9: it opens today's log)", () => {
    // A div with role="button": nothing of Obsidian's styles it as one, so the
    // pointer and the ring are this file's to give.
    const rule = (sel: string) => {
      const found = styleRules.find((r) => r.sel === sel && r.context.length === 0);
      expect(found, `${sel} is gone`).toBeDefined();
      return found?.body ?? "";
    };
    expect(rule(".gp-goal-progress")).toMatch(/cursor:\s*pointer/);
    const ring = rule(".gp-goal-progress:focus-visible");
    expect(ring).toContain("var(--gp-focus-ring-width)");
    expect(ring).toContain("var(--gp-focus-ring-color)");
    expect(ring).toMatch(/outline-offset:\s*var\(--gp-focus-ring-offset/);
  });

  it("gives the panel's dropdown the plugin's ring, not Obsidian's halo", () => {
    // Obsidian styles a bare `select:focus` with a 3px
    // `--background-modifier-border-focus` halo and KEEPS it after a mouse
    // choice — `:focus-visible` matches a clicked <select> in Chromium, so
    // narrowing to keyboard focus does not remove it. On the panel's
    // full-width dropdown that halo is a light band across the whole 260px
    // column, which reads as a selection that got stuck rather than as focus.
    const code = stripComments(rules);
    const focus = code.slice(code.indexOf(".gp-settings-select.dropdown:focus {"));
    const focusBody = focus.slice(0, focus.indexOf("}"));
    // The halo has to be overwritten, not merely outlined over.
    expect(focusBody).toContain("box-shadow:");
    expect(focusBody).not.toContain("--background-modifier-border-focus");
    // And the ring itself shows for keyboard focus only (0.6.8): a clicked
    // select matches :focus-visible too, so pointer focus is marked and skipped.
    const ring = code.slice(
      code.indexOf(".gp-settings-select.dropdown:focus-visible:not(.mouse-focus) {")
    );
    const ringBody = ring.slice(0, ring.indexOf("}"));
    expect(ringBody).toContain("--gp-focus-ring-width");
    expect(ringBody).toContain("--gp-focus-ring-color");
    expect(ringBody).toContain("--gp-focus-ring-offset-inset");
    const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8");
    expect(view).toContain(
      'this.registerDomEvent(select, "mousedown", () => select.addClass("mouse-focus"));'
    );
    expect(view).toContain(
      'this.registerDomEvent(select, "keydown", () => select.removeClass("mouse-focus"));'
    );
    expect(view).toContain(
      'this.registerDomEvent(select, "blur", () => select.removeClass("mouse-focus"));'
    );
  });

  it("draws the ring inward wherever a box clips it", () => {
    // These rings first rendered in 0.6.8; outward, they lost whole edges in
    // the animated button pairs, the video row, the settings panel and the
    // task list.
    const code = stripComments(rules);
    const inset = code.slice(code.indexOf(".gp-animated-wrapper .gp-btn:focus-visible,"));
    const head = inset.slice(0, inset.indexOf("{"));
    const body = inset.slice(inset.indexOf("{"), inset.indexOf("}"));
    for (const sel of [
      ".gp-animated-wrapper .gp-btn:focus-visible",
      ".gp-music-video-row .gp-btn:focus-visible",
      ".gp-settings-panel .gp-reset-button:focus-visible",
      ".gp-task-item:focus-visible",
    ]) {
      expect(head, sel).toContain(sel);
    }
    expect(body).toContain("outline-offset: var(--gp-focus-ring-offset-inset)");
    // The task row ties the shared rule on specificity, so it must come after.
    expect(code.indexOf(".gp-animated-wrapper .gp-btn:focus-visible,")).toBeGreaterThan(
      code.indexOf(".gp-reset-button:focus-visible,\n.gp-task-item:focus-visible {")
    );
    const seg = code.slice(code.indexOf(".gp-segmented-btn:focus-visible {"));
    expect(seg.slice(0, seg.indexOf("}"))).toContain("--gp-focus-ring-offset-inset");
  });

  it("puts the resting edge back instead of Obsidian's grey halo under the ring", () => {
    const code = stripComments(rules);
    const task = code.slice(code.indexOf(".gp-task-item:focus-visible {"));
    expect(task.slice(0, task.indexOf("}"))).toContain("box-shadow: var(--input-shadow)");
    // The segmented button's resting look has no shadow since 0.7.1 (its base
    // rule takes app.css's off), so its ring puts back the same: none. A
    // shadow here would appear on keyboard focus only.
    const shadow = (sel: string) => {
      const found = styleRules.find((r) => r.sel === sel && r.context.length === 0);
      expect(found, `${sel} is gone`).toBeDefined();
      return /(?:^|;)\s*box-shadow:\s*([^;]+);/.exec(found?.body ?? "")?.[1]?.trim();
    };
    const base = ".gp-settings-row .gp-segmented button.gp-segmented-btn";
    expect(shadow(base)).toBe("none");
    expect(shadow(`${base}:focus-visible`)).toBe(shadow(base));
  });

  // box-shadow has no `solid` keyword, so a shared `outline` shorthand is
  // invalid there at computed-value time and the property is dropped —
  // the toggle's ring disappears with nothing to show for it.
  it("keeps the ring's width and colour separate, never one shorthand", () => {
    // Inset since 0.6.8: the toggles sit at the settings panel's clipped edge.
    expect(rules).toContain(
      "box-shadow: inset 0 0 0 var(--gp-focus-ring-width) var(--gp-focus-ring-color)"
    );
    expect(tokenBlock).not.toMatch(/--gp-focus-ring:\s/);
  });
});

describe("the panel's dropdown", () => {
  const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8");

  it("carries Obsidian's own dropdown class", () => {
    // Not decoration. Obsidian's BARE `select` rule already sets
    // `appearance: none`, and only `.dropdown` carries the chevron
    // background-image — so dropping this class leaves a plain filled
    // rectangle with no arrow, which no local test could otherwise see.
    expect(view).toContain('cls: "gp-settings-select dropdown"');
  });

  it("names both classes in CSS rather than relying on stylesheet order", () => {
    // `.gp-settings-select` alone ties `.dropdown` on specificity, so which one
    // won would depend on load order — the source-order trap the register in
    // DESIGN.md exists for.
    const code = rules.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const match of code.matchAll(/^\.gp-settings-select[^{]*\{/gm)) {
      expect(match[0], "must be qualified with .dropdown").toContain(".dropdown");
    }
  });
});

describe("values that must agree with TypeScript", () => {
  // The view holds the two caption names invisible for CAPTION_NAME_FADE_MS and
  // repaints in the gap the CSS fade opens. Longer in CSS repaints mid-fade;
  // shorter stalls with the text already swapped.
  it("--gp-name-fade matches CAPTION_NAME_FADE_MS", () => {
    const m = /--gp-name-fade:\s*([\d.]+)(m?s)\s*;/.exec(css);
    expect(m, "--gp-name-fade is gone from styles.css").not.toBeNull();
    const ms = Number(m![1]) * (m![2] === "ms" ? 1 : 1000);
    expect(ms).toBe(CAPTION_NAME_FADE_MS);
  });

  // Renaming the view type without this selector leaves Obsidian's resize
  // divider matching nothing, so the leaf silently shrinks past 320px again.
  it("the leaf-content selector matches VIEW_TYPE_GENTLE_POMO", () => {
    expect(css).toContain(`[data-type="${VIEW_TYPE_GENTLE_POMO}"]`);
  });
});

describe("raw values outside the scale", () => {
  /**
   * A ratchet, not a ban. Each entry below is a value 0.6.0 deliberately left
   * literal, with the reason. Anything NEW fails, which is the point: the day
   * after this lands, the next rule someone writes cannot quietly reintroduce
   * a fourth near-identical duration.
   */
  const ALLOWED_DURATIONS = new Set([
    "0.15s", // segmented-control hover; snaps to the scale in 0.6.1
    "0.25s", // six sites; snapping to 200ms is a visible 50ms change
    "1s", // the overtime settle, paired with the 6s breath below
    "0s", // an explicit zero, not a tempo
    "4s",
    "6s",
    "8s", // ambient breaths
    "65s",
    "58s",
    "72s", // orb drifts; their non-divisibility is the feature
  ]);

  it("introduces no new literal duration", () => {
    const found = new Set<string>();
    for (const line of rules.split("\n")) {
      if (/^\s*(--gp-|\/\*|\*)/.test(line)) continue;
      if (!/transition|animation/.test(line) && !/^\s*[\d.]+m?s/.test(line)) {
        // durations only ever appear in these two shorthands or their longhands
        if (!/:\s*[^;]*\b[\d.]+m?s\b/.test(line)) continue;
      }
      for (const m of line.matchAll(/(?<![\w.-])(\d*\.?\d+m?s)(?![\w-])/g)) {
        if (!ALLOWED_DURATIONS.has(m[1])) found.add(m[1]);
      }
    }
    expect(
      [...found],
      "use a --gp-dur-* step, or add the value to ALLOWED_DURATIONS with a reason"
    ).toEqual([]);
  });

  it("keeps every declared token inside the :root block or a theme block", () => {
    // A token declared halfway down the file is how the old --gp-progress
    // registration ended up inside one theme's section while a shared rule
    // depended on it.
    const themeScoped = new Set(CONTRACT_TOKENS);
    const stray = [...rules.matchAll(/^\s*(--gp-[a-z0-9-]+)\s*:/gm)]
      .map((m) => m[1])
      .filter((t) => !themeScoped.has(t))
      .filter(
        // the touch tier, the orb palette and the caption's own timings are
        // deliberately declared at their point of use
        (t) =>
          ![
            "--gp-tap-min",
            "--gp-control-h",
            "--gp-segmented-inset",
            "--gp-control-gap",
            "--gp-icon-btn-size",
            "--gp-icon-svg-size",
            // the ghost icon button's touch size (0.7.3), in the touch tier
            "--gp-ghost-btn-size",
            "--gp-orb-warm",
            "--gp-orb-cool",
            // Frosted glass 2's rim tokens, declared on .gp-timer-shape
            // because --gp-progress only resolves there. Permission to exist
            // outside :root, nothing more — where they may be declared is
            // held by the "Frosted glass 2's lit rim" describe below.
            "--gp-lg-1",
            "--gp-lg-2",
            "--gp-lg-3",
            "--gp-lg-deep",
            "--gp-lg-deepen",
            "--gp-lg-lift",
            "--gp-lg-pool",
            "--gp-lg-pool-lift",
            "--gp-lg-face-blur",
            "--gp-lg-orb-blur",
            "--gp-lg-rim-light",
            "--gp-lg-rim-dark",
            "--gp-lg-env",
            "--gp-lg-shade",
            "--gp-lg-deep-2",
            "--gp-lg-deep-3",
            "--gp-glow-color",
            // The drop shadows, declared on .gp-timer-shape because they read
            // the theme's --gp-shadow-rgb, which only resolves inside the theme.
            "--gp-elev-rest",
            "--gp-elev-lift",
            // Pixel City 2's moves (0.7.7): registered integers worked out on
            // .gp-timer-shape, where --gp-progress resolves, or per plate.
            "--gp-city-sun-x",
            "--gp-city-sun-y",
            "--gp-city-cloud-a-x",
            "--gp-city-cloud-b-x",
            "--gp-city-x",
            "--gp-city-y",
            "--gp-city-nudge",
            // The status bar's dark accents (restated on .theme-dark
            // .gp-status) and the three it derives from Obsidian's palette,
            // declared on the item because that palette resolves on <body>.
            "--gp-status-focus",
            "--gp-status-break",
            "--gp-status-track-alpha",
            "--gp-status-rest-alpha",
            "--gp-status-met",
            "--gp-status-bar-ink",
            "--gp-status-mode",
            "--gp-caption-fade",
            "--gp-caption-delay",
            "--gp-name-fade",
            // Review sessions' calendar (0.7.3): its cell size (40px on
            // touch) and the rings' two ends, restated on .theme-dark
            // .gp-review like the status bar's accents; the ring's ink is
            // declared on the cells that carry --gp-review-progress, where
            // that number resolves.
            "--gp-review-cell",
            "--gp-review-ring-start",
            "--gp-review-ring-end",
            "--gp-review-ring-ink",
            // Moon phases' scan-line reveal (0.7.6): the one stepped number,
            // set on the clock it sizes; registered beside the theme's block.
            "--gp-moon-rows",
          ].includes(t)
      );
    expect([...new Set(stray)], "declare it in :root, or list it as a scoped exception").toEqual(
      []
    );
  });

  it("has a :root token block at the top of the file", () => {
    expect(tokenBlock).toContain(":root {");
    expect(tokenBlock.indexOf(":root {")).toBeGreaterThan(-1);
  });
});

/** The two glass themes, as their CSS classes. */
const GLASS_1 = "gp-theme-frosted-glass";
const GLASS_2 = "gp-theme-frosted-glass-2";

describe("Frosted glass 2's lit rim", () => {
  // DESIGN.md register entry 12. Every check here is for a trap that the
  // 0.6.5 review proved was documented and unguarded: hoisting the rim's
  // tokens to the theme root, deleting one per mode, reversing the mask
  // order and deleting the no-mask fallback all passed the whole suite,
  // because the scoped-exception list above only PERMITS the names.
  //
  // The rim belongs to the FOURTH theme. 0.6.5 first replaced Frosted glass
  // with this artwork and then, on the maintainer's decision, shipped it
  // beside the original instead — so every selector below names
  // .gp-theme-frosted-glass-2, and the original theme having none of this is
  // itself a test ("the original Frosted glass is left as shipped").

  const RIM_TOKENS = [
    "--gp-lg-1",
    "--gp-lg-2",
    "--gp-lg-3",
    "--gp-lg-deep",
    "--gp-lg-deepen",
    "--gp-lg-lift",
    "--gp-lg-pool",
    "--gp-lg-pool-lift",
    "--gp-lg-face-blur",
    "--gp-lg-orb-blur",
    "--gp-lg-rim-light",
    "--gp-lg-rim-dark",
    "--gp-lg-env",
    "--gp-lg-shade",
    "--gp-lg-deep-2",
    "--gp-lg-deep-3",
  ];
  const DARK_RIM_TOKENS = [
    "--gp-lg-1",
    "--gp-lg-2",
    "--gp-lg-3",
    "--gp-lg-deep",
    "--gp-lg-deepen",
    "--gp-lg-lift",
    "--gp-lg-pool-lift",
    "--gp-lg-rim-light",
    "--gp-lg-rim-dark",
    "--gp-lg-env",
    "--gp-lg-shade",
    "--gp-lg-deep-2",
    "--gp-lg-deep-3",
  ];

  it("declares every rim token on .gp-timer-shape, in both modes", () => {
    // Three of the tokens are color-mix() expressions that read --gp-progress,
    // which is set inline on .gp-timer-visual. A custom property resolves its
    // var()s where it is DECLARED, so on the theme root every mix would
    // freeze at progress 0 with no error and the rim would never reach
    // twilight.
    const light = stripped.indexOf(`.${GLASS_2} .gp-timer-shape {`);
    const dark = stripped.indexOf(`.theme-dark .${GLASS_2} .gp-timer-shape {`);
    expect(light, "the light rim token block is gone").toBeGreaterThan(-1);
    expect(dark, "the dark rim token block is gone").toBeGreaterThan(-1);
    const lightBody = bodyAt(stripped, stripped.indexOf("{", light));
    const darkBody = bodyAt(stripped, stripped.indexOf("{", dark));
    for (const t of RIM_TOKENS) {
      expect(lightBody, `${t} is not declared in the light .gp-timer-shape block`).toMatch(
        new RegExp(`^\\s*${t}\\s*:`, "m")
      );
    }
    for (const t of DARK_RIM_TOKENS) {
      expect(darkBody, `${t} is not redeclared in the dark .gp-timer-shape block`).toMatch(
        new RegExp(`^\\s*${t}\\s*:`, "m")
      );
    }
  });

  it("declares no rim token outside Frosted glass 2's own .gp-timer-shape rules", () => {
    expect(tokenBlock, "a rim token has been hoisted to :root").not.toMatch(/--gp-lg-/);
    const owners = [...stripped.matchAll(/^\s*--gp-lg-[a-z0-9-]+\s*:/gm)].map((m) =>
      selectorOf(stripped, m.index ?? 0).replace(/\s+/g, " ")
    );
    expect(owners.length, "the rim tokens are gone").toBeGreaterThan(0);
    // Two conditions, and the second is the one the split added: a rim token
    // declared on the ORIGINAL theme's shape would land the whole redesign on
    // the theme this release promised to leave alone.
    const strays = owners.filter(
      (sel) => !/\.gp-timer-shape$/.test(sel) || !namesClass(sel, GLASS_2)
    );
    expect(strays, "a rim token is declared outside Frosted glass 2's timer shape").toEqual([]);
  });

  it("writes each mask shorthand before its composite, prefixed pair first, in every ring", () => {
    // Both `-webkit-mask` and `mask` are shorthands that reset mask-composite.
    // In an engine where the prefixed name aliases the standard one, a
    // shorthand written after the composite silently resets it and the ring
    // paints as a filled rounded rectangle over the clock.
    const bodies: string[] = [];
    for (const m of stripped.matchAll(/^\s*mask-composite\s*:/gm)) {
      const open = stripped.lastIndexOf("{", m.index ?? 0);
      const sel = selectorOf(stripped, m.index ?? 0).replace(/\s+/g, " ");
      expect(namesClass(sel, GLASS_2), `a masked ring outside Frosted glass 2: ${sel}`).toBe(true);
      bodies.push(bodyAt(stripped, open));
    }
    expect(bodies.length, "no masked ring left in the file").toBeGreaterThanOrEqual(3);
    for (const body of bodies) {
      const at = (re: RegExp): number => {
        const hit = re.exec(body);
        return hit ? hit.index : -1;
      };
      const wm = at(/^\s*-webkit-mask\s*:/m);
      const wmc = at(/^\s*-webkit-mask-composite\s*:/m);
      const sm = at(/^\s*mask\s*:/m);
      const smc = at(/^\s*mask-composite\s*:/m);
      expect(
        [wm, wmc, sm, smc].every((i) => i > -1),
        "a ring is missing one of its four mask lines"
      ).toBe(true);
      expect(wm < wmc && wmc < sm && sm < smc, "a ring's mask lines are out of order").toBe(true);
    }
  });

  it("restores a plain border when the engine cannot cut a ring", () => {
    const gate = "@supports not ((mask-composite: exclude) or (-webkit-mask-composite: xor))";
    expect(stripped.indexOf(gate), "the no-mask fallback is gone").toBeGreaterThan(-1);
    const fallback = styleRules.filter(
      (r) => r.context.includes(gate) && /(^|[\s;])border\s*:\s*1px solid/.test(r.body)
    );
    expect(fallback.length, "the fallback no longer restores the pane's border").toBe(1);

    // The extra .gp-root is the load-bearing part, and until now it was held
    // only by the selector fixture beside this file — which is regenerated
    // whenever the theme is tuned, so it would have recorded the loss rather
    // than refused it. The rule this one overrides sets `border: 0` on the
    // same pane at (0,2,0); at equal specificity only SOURCE ORDER decides,
    // and a regroup that moved the @supports block above the pane rule would
    // silently delete the edge on every mask-less engine. Strictly greater,
    // for the same reason the reduced-motion guard is.
    expect(fallback[0].sel).toBe(`.gp-root.${GLASS_2} .gp-glass-pane`);
    const pane = styleRules.filter(
      (r) =>
        r.context.length === 0 &&
        namesClass(r.sel, GLASS_2) &&
        /\.gp-glass-pane$/.test(r.sel) &&
        /(^|[\s;])border\s*:\s*0\s*;/.test(r.body)
    );
    expect(pane.length, "the pane rule whose border the fallback restores is gone").toBe(1);
    expect(
      Math.min(...parts(fallback[0].sel)),
      "the fallback only ties the pane's `border: 0` — source order would decide"
    ).toBeGreaterThan(Math.max(...parts(pane[0].sel)));
  });

  it("reads the ground colour in exactly two places, both rim token blocks", () => {
    // DESIGN.md "artwork vs chrome": nothing inside .gp-timer-visual reads
    // --text-* or --background-*. The rim's SHADE is the one scoped
    // exception (0.6.5): a glass edge reflects the room it sits in, so its
    // dark side is the ground darkened rather than a fixed near-black — which
    // read as ink on every pale user theme. Two reads, one per mode, both
    // assigned to --gp-lg-env and nowhere else. A third read is the boundary
    // eroding; zero is the feature gone.
    // Until 0.6.9 .gp-timer-visual read it too, for its sticky backdrop, and
    // was exempted here; it inherits the leaf's colour now (see "the sticky
    // square's backdrop" below), so these two are the only reads in the file.
    // The WHOLE file, token region included: `stripped` starts after the
    // :root and body blocks, where a read would otherwise go unseen.
    const everything = stripComments(css);
    const reads = [...everything.matchAll(/var\(\s*--background-primary\b/g)].map((m) =>
      selectorOf(everything, m.index ?? 0)
    );
    expect(reads, "the rim's ground read is gone, or has spread").toEqual([
      `.${GLASS_2} .gp-timer-shape`,
      `.theme-dark .${GLASS_2} .gp-timer-shape`,
    ]);
    const lines = everything.split("\n").filter((l) => /var\(\s*--background-primary\b/.test(l));
    expect(
      lines.every((l) => /^\s*--gp-lg-env\s*:/.test(l)),
      "the ground must be read into --gp-lg-env only, never inline"
    ).toBe(true);
    // (--gp-ink-faint: var(--text-muted) in the theme root is the contract's
    // own ink slot, shared by every theme, and is not part of this rule.)
  });

  it("registers --gp-lg-env as a <color> so a non-colour ground cannot delete the rim", () => {
    // var() only covers a MISSING variable. A theme that sets
    // --background-primary to none, a gradient or an image substitutes that
    // text into the color-mix() and the whole conic-gradient becomes invalid
    // at computed-value time — no rim, no fallback. Registration makes the
    // bad value fall back to the initial colour instead. Probed: without it
    // the rim vanishes on a non-colour ground.
    expect(stripped).toMatch(/@property\s+--gp-lg-env\s*\{[^}]*syntax:\s*"<color>"/);
    expect(stripped).toMatch(/@property\s+--gp-lg-env\s*\{[^}]*inherits:\s*true/);
  });
});

describe("orb drift under reduced motion", () => {
  // DESIGN.md rule 4, third incident: a bare `.gp-orb` (0,1,0) in the reduce
  // block lost to `.gp-theme-frosted-glass .gp-orb-N` (0,2,0) from 0.2.0 to
  // 0.6.4, and the orbs kept drifting for exactly the users who had opted out.
  // Both glass themes now drift, each off its OWN keyframes, so each needs its
  // own opt-out and its own guard: a media query adds no specificity, so a
  // rule written for one theme cannot stop the other's orbs — and the class
  // names being prefixes of one another makes a text check that misses this
  // look like it passed.
  //
  // Specificity is compared through `parts` at the top of this file: class
  // count, per comma-separated selector.

  /** Every `animation: …drift…` rule whose selector names this theme. */
  const driftRules = (cls: string): { sel: string; name: string }[] => {
    const out: { sel: string; name: string }[] = [];
    for (const r of styleRules) {
      if (!namesClass(r.sel, cls)) continue;
      const m = /^\s*animation\s*:\s*(gp-[a-z0-9-]+)/m.exec(r.body);
      if (m && m[1].includes("drift")) out.push({ sel: r.sel, name: m[1] });
    }
    return out;
  };

  /** Every reduce-gated rule that stops this theme's orbs. */
  const stopRules = (cls: string): CssRule[] =>
    styleRules.filter(
      (r) =>
        r.context.includes("@media (prefers-reduced-motion: reduce)") &&
        namesClass(r.sel, cls) &&
        /\.gp-orb(?![\w-])/.test(r.sel) &&
        /animation\s*:\s*none/.test(r.body)
    );

  for (const [label, cls] of [
    ["Frosted glass", GLASS_1],
    ["Frosted glass 2", GLASS_2],
  ] as const) {
    it(`stops ${label}'s orbs with a selector that out-ranks every one of its drift rules`, () => {
      const drift = driftRules(cls);
      expect(drift.length, `${label}'s three orb drift rules are gone`).toBe(3);
      const stops = stopRules(cls);
      expect(stops.length, `no reduce-motion rule stops ${label}'s orb drift`).toBeGreaterThan(0);

      // The heaviest selector anywhere in a drift rule's list is what the stop
      // has to beat; the LIGHTEST selector in the stop's own list is what has
      // to beat it, since the whole list has to win, not its best member.
      const heaviestDrift = Math.max(...drift.flatMap((r) => parts(r.sel)));
      const bestStop = Math.max(...stops.map((r) => Math.min(...parts(r.sel))));
      // Strictly greater. A TIE is decided by source order, and both of these
      // live in blocks that get moved around — which is the whole reason the
      // reduce rule carries a third class instead of relying on where it sits.
      expect(
        bestStop,
        `${label}'s reduce-motion orb rule only ties its drift rules — source order would decide`
      ).toBeGreaterThan(heaviestDrift);
    });
  }

  it("gives each glass theme its own drift keyframes", () => {
    // The two sets are byte-identical copies on purpose: @keyframes are
    // document-global and have no theme scope, so a shared set would make
    // deleting either theme's block break the other one's orbs.
    const one = new Set(driftRules(GLASS_1).map((r) => r.name));
    const two = new Set(driftRules(GLASS_2).map((r) => r.name));
    const shared = [...one].filter((n) => two.has(n));
    expect(shared, "the two glass themes drift off the same keyframes").toEqual([]);
    for (const name of [...one, ...two]) {
      expect(stripped, `@keyframes ${name} is missing`).toMatch(
        new RegExp(`@keyframes\\s+${name}\\s*\\{`)
      );
    }
  });
});

describe("the original Frosted glass is left as shipped", () => {
  // 0.6.5 keeps the 0.6.4 theme exactly as users have it and ships the
  // redesign beside it. Nothing here describes a look — it is the boundary
  // that stops a future edit aimed at the new theme landing on the old one
  // through the prefix trap, which a text search without a token boundary
  // makes easy and silent.
  const owned = styleRules.filter((r) => namesClass(r.sel, GLASS_1));

  it("still has rules of its own", () => {
    // Without this the four checks below pass by describing nothing.
    expect(owned.length, "the original theme's rules are gone").toBeGreaterThan(10);
  });

  /**
   * The freeze itself, and the only check here that pins anything POSITIVE.
   *
   * The three "carries none of the rim machinery" checks below say what the
   * old theme must not have gained. They cannot see what it has LOST or what
   * has been changed inside it: retargeting one of the new theme's rules onto
   * the old class, or retuning one of the old theme's own values, leaves all
   * three green, and either would ship a visible change to a theme this
   * release promised would look identical.
   *
   * So: every rule whose selector names the old class, normalised to
   * `[at-rule context] selector { declarations }`, compared as one string
   * against a committed fixture. Text, so a failure prints a line diff naming
   * the rule and the declaration. Comments are stripped, so a rewritten
   * comment is not a failure and prose naming a selector is not a rule.
   *
   * The fixture was generated from this tree and then checked against
   * `git show main:styles.css`: the same extraction on 0.6.4's stylesheet
   * differs in exactly two rules, both of them the bug fixes recorded above —
   * the reduce-gated orb stop (bare `.gp-orb` there, so it did not name the
   * theme at all and is an ADDED rule here) and `:not(.gp-state-overtime)` on
   * both selectors of the mobile pulse swap. Nothing else moved.
   *
   * To change the old theme ON PURPOSE, regenerate the fixture in the same
   * commit (GP_UPDATE_FIXTURES=1 — see expectFixture) and say in the message
   * why a frozen theme moved.
   */
  it("matches the frozen snapshot of every rule that names it", () => {
    expectFixture("frosted-glass.rules.txt", `${themeSnapshot(css, GLASS_1)}\n`);
  });

  it("reads and declares no rim token", () => {
    const offending = owned.filter((r) => r.body.includes("--gp-lg-")).map((r) => r.sel);
    expect(offending, "a rim token reached the original theme").toEqual([]);
  });

  it("uses no mask", () => {
    const offending = owned
      .filter((r) => /(^|[\s;])(-webkit-)?mask[a-z-]*\s*:/m.test(r.body))
      .map((r) => r.sel);
    expect(offending, "the masked rings reached the original theme").toEqual([]);
  });

  it("styles no pseudo-element of the glass nodes", () => {
    // Its whole artwork is four real elements. Every ::before/::after in the
    // glass family — the fourth lobe, the rim, the torches, the inner wall,
    // the blooms — belongs to Frosted glass 2.
    const offending = owned.filter((r) => /::(before|after)/.test(r.sel)).map((r) => r.sel);
    expect(offending, "a pseudo-element rule reached the original theme").toEqual([]);
  });
});

describe("the original Pixel City is left as people chose it", () => {
  /**
   * 0.7.7 ships its redrawing as Pixel City 2 and keeps this one. The same
   * freeze as Frosted glass's above, prefix trap included. Checked against
   * `git show 0.7.6:styles.css` when it was made: that release's rules are
   * these without the last one, the end time's glow. To change the theme on
   * purpose, regenerate the fixture and say why.
   */
  it("matches the frozen snapshot of every rule that names it", () => {
    expectFixture("pixel-city.rules.txt", `${themeSnapshot(css, "gp-theme-pixel-city")}\n`);
  });
});

describe("Frosted glass 2 is whole", () => {
  // The freeze above is one-sided: it stops the OLD theme gaining or losing a
  // rule, and says nothing about the new one. So a rule retargeted from the
  // new class onto the old fails over there, but a rule retargeted the other
  // way — or simply deleted — passed the entire suite. That matters most for
  // the three `display: block` opt-ins: the shared `.gp-art { display: none }`
  // hides every artwork node, each theme shows only its own, and moving that
  // one rule to the other theme's class leaves the new theme's square EMPTY
  // with nothing red anywhere.

  /**
   * Its selectors, with their at-rule context, sorted.
   *
   * Selectors only, and deliberately: this theme's numbers are still being
   * tuned — a rim stop, an orb blur, a saturation — and freezing declarations
   * here would make every tuning pass a test edit. What must not move without
   * being noticed is the SHAPE: which nodes and pseudo-elements it paints,
   * which of them are dark-mode or light-mode only, and which sit behind the
   * mask-composite @supports gate. Order-insensitive, because source order
   * inside the theme's own block decides nothing (the two places it does are
   * held by their own tests: the fallback's extra class, and the reduce rule's
   * third class).
   */
  it("paints exactly the nodes it was shipped with", () => {
    const actual = styleRules
      .filter((r) => namesClass(r.sel, GLASS_2))
      .map(selectorText)
      .sort();
    expectFixture("frosted-glass-2.selectors.txt", `${actual.join("\n")}\n`);
  });

  it("opts all three glass nodes into display: block, for each glass theme", () => {
    // Not "has a display: block rule" — WHICH nodes it turns on. The view
    // builds .gp-glass-orbs, .gp-glass-pane and .gp-glass-highlight once and
    // both themes style the same three; a theme that shows two of them is a
    // square missing its pane or its catch-light, which renders without error.
    const NODES = ["gp-glass-highlight", "gp-glass-orbs", "gp-glass-pane"];
    for (const cls of [GLASS_1, GLASS_2]) {
      const shown = new Set<string>();
      for (const r of styleRules) {
        // Unconditional only: an opt-in behind a media or supports gate is a
        // theme that renders blank on the engines outside it.
        if (r.context.length > 0) continue;
        if (!/(^|[\s;])display\s*:\s*block\b/.test(r.body)) continue;
        for (const one of r.sel.split(", ")) {
          if (!namesClass(one, cls)) continue;
          const node = NODES.find((n) => new RegExp(`\\.${n}$`).test(one));
          if (node) shown.add(node);
        }
      }
      expect([...shown].sort(), `.${cls} does not show all three glass nodes`).toEqual(NODES);
    }
  });
});

describe("the scattered glass rules exist for both themes", () => {
  // Most of each glass theme lives in one block, but two groups do not: the
  // overtime legibility rules sit with the other overtime rules, and the
  // mobile pulse swap sits beside the keyframes it names. Those are the rules
  // a split leaves behind, because they read as shared chrome. Each one is
  // per-theme and each theme needs its own copy.
  const MARKS = [
    /\.gp-total-time(?![\w-])/,
    /\.gp-overtime(?![\w-])/,
    /\.gp-state-overtime(?![\w-])/,
    /^body\.is-(?:mobile|tablet)(?![\w-])/,
  ];
  const scattered = styleRules.filter(
    (r) =>
      (namesClass(r.sel, GLASS_1) || namesClass(r.sel, GLASS_2)) && MARKS.some((m) => m.test(r.sel))
  );
  /** The selector with whichever glass class it names folded to one name. */
  const fold = (sel: string): string =>
    sel
      .replace(new RegExp(`(?<![\\w-])${GLASS_2}(?![\\w-])`, "g"), "GLASS")
      .replace(new RegExp(`(?<![\\w-])${GLASS_1}(?![\\w-])`, "g"), "GLASS");

  const forOne = scattered.filter((r) => namesClass(r.sel, GLASS_1)).map((r) => fold(r.sel));
  const forTwo = scattered.filter((r) => namesClass(r.sel, GLASS_2)).map((r) => fold(r.sel));

  /**
   * Frosted glass 2 has a fourth lobe, .gp-glass-orbs::before, that the
   * original theme does not, so its two break-overtime desaturation rules
   * have no twin and must not have one: there is nothing over there to
   * desaturate. Everything else is paired.
   */
  const ONLY_GLASS_2 = [
    ".theme-dark .GLASS .gp-state-overtime.gp-mode-break .gp-glass-orbs::before",
    ".theme-light .GLASS .gp-state-overtime.gp-mode-break .gp-glass-orbs::before",
  ];

  it("finds the scattered rules at all", () => {
    expect(forOne.length, "the original theme's scattered rules are gone").toBeGreaterThan(0);
    expect(forTwo.length, "Frosted glass 2's scattered rules are gone").toBeGreaterThan(0);
  });

  it("gives every scattered rule of one glass theme its twin on the other", () => {
    expect(
      forOne.filter((s) => !forTwo.includes(s)),
      "the original theme has a scattered rule Frosted glass 2 never got"
    ).toEqual([]);
    expect(
      forTwo.filter((s) => !forOne.includes(s) && !ONLY_GLASS_2.includes(s)),
      "Frosted glass 2 has a scattered rule the original theme never got"
    ).toEqual([]);
  });

  it("still has each rule the exemption list excuses", () => {
    // An exemption list that is never REQUIRED is a hole, not a guard: delete
    // the fourth lobe's two desaturation rules and the pairing test above goes
    // quieter, not redder, because it only ever asks whether an unpaired rule
    // is allowed — never whether the allowance is still being used. Those two
    // rules are the whole reason the lobe does not stay fully saturated behind
    // the clock through a break overtime.
    for (const sel of ONLY_GLASS_2) {
      expect(forTwo, `${sel} is gone — delete its exemption too`).toContain(sel);
    }
  });

  it("restates the orb blur through its token in every Frosted glass 2 overtime filter", () => {
    // These four rules restate the WHOLE orb filter, so a base blur retuned in
    // the theme block and not here silently reverts the moment a break runs
    // into overtime — which happened during the theme's design. The token is
    // what keeps the four in step, and a hard-coded px value here is the
    // regression coming back.
    const filters = styleRules.filter(
      (r) =>
        namesClass(r.sel, GLASS_2) &&
        /\.gp-state-overtime(?![\w-])/.test(r.sel) &&
        /(^|[\s;])filter\s*:/.test(r.body)
    );
    expect(filters.length, "Frosted glass 2's overtime desaturation rules are gone").toBe(4);
    for (const r of filters) {
      expect(r.body, `${r.sel} hard-codes a blur instead of reading the token`).toMatch(
        /filter:[^;]*var\(\s*--gp-lg-orb-blur\s*\)/
      );
    }
  });

  /**
   * Every rule that swaps the shadow-only breath in for a glass theme on
   * touch. Found by SHAPE rather than by a literal selector string: prettier
   * wraps the new theme's selectors over four lines each, so the string the
   * old version of this test searched for does not occur in the file at all.
   */
  const mobileSwapRules = (cls: string): CssRule[] =>
    styleRules.filter(
      (r) =>
        namesClass(r.sel, cls) &&
        r.sel.split(", ").some((s) => /^body\.is-(?:mobile|tablet)(?![\w-])/.test(s)) &&
        /animation\s*:\s*gp-[a-z0-9-]+/.test(r.body)
    );

  it("swaps in the shadow-only breath, not some other animation", () => {
    // The point of the swap is that gp-gentle-pulse-glow animates box-shadow
    // only. The drop shadow is outside the shape's rounded clip, so animating
    // it never re-rasterizes the backdrop-filter edge — which is the iOS
    // flicker this rule exists for. Any other animation name here is the
    // flicker back.
    for (const cls of [GLASS_1, GLASS_2]) {
      const swaps = mobileSwapRules(cls);
      expect(swaps.length, `.${cls} has no mobile pulse swap`).toBeGreaterThan(0);
      for (const r of swaps) {
        expect(r.body, `.${cls}'s pulse swap runs the wrong animation`).toMatch(
          /animation:\s*gp-gentle-pulse-glow(?![\w-])/
        );
      }
    }
  });

  // The same pair of guards Pixel City carries, for the same two reasons, now
  // for each glass theme's own copy of the swap. A media query adds no
  // specificity, so neither theme's rule can stand in for the other's — and
  // the second guard is the bug fix (a) landed: overtime is still "running",
  // and this selector out-specifies the shared `.gp-state-overtime
  // .gp-timer-shape` that swaps in the blue / orange breathing glow. Without
  // the exclusion that glow showed on a phone or tablet only while PAUSED,
  // which is what Frosted glass did from 0.3.2 to 0.6.4.
  for (const [label, cls] of [
    ["the original Frosted glass", GLASS_1],
    ["Frosted glass 2", GLASS_2],
  ] as const) {
    it(`leaves the overtime glow alone on ${label}`, () => {
      const swaps = mobileSwapRules(cls);
      expect(swaps.length, `.${cls} has no mobile pulse swap`).toBeGreaterThan(0);
      for (const r of swaps) {
        for (const one of r.sel.split(", ")) {
          // EVERY selector of the list: the swap is written as a
          // mobile/tablet pair, and one of the two losing its exclusion
          // reinstates the bug on that platform alone.
          expect(one, `${label}'s pulse swap covers overtime`).toContain(
            ".gp-state-running:not(.gp-state-overtime)"
          );
        }
      }
    });

    it(`gates ${label}'s pulse swap on prefers-reduced-motion`, () => {
      // Ungated, this selector out-specifies the shared reduced-motion
      // `animation: none` and re-enables the breath for exactly the people who
      // turned motion off.
      const swaps = mobileSwapRules(cls);
      expect(swaps.length, `.${cls} has no mobile pulse swap`).toBeGreaterThan(0);
      for (const r of swaps) {
        expect(r.context, `${label}'s pulse swap is not inside a no-preference block`).toContain(
          "@media (prefers-reduced-motion: no-preference)"
        );
      }
    });
  }
});

describe("the sticky square's backdrop", () => {
  // DESIGN.md register entry 13. .gp-timer-visual is sticky and paints a
  // backdrop so the list scrolling under it does not show through the square's
  // rounded corners — so the backdrop must be the colour AROUND the square,
  // and Obsidian decides that per place: --background-primary in the main
  // area, --background-secondary in a sidebar, transparent in a translucent
  // window, and in a mobile drawer a transparent leaf over a container painted
  // --mobile-sidebar-background. Until 0.6.9 the square hard-coded
  // --background-primary, so the panel's usual home, the right sidebar, showed
  // a square box behind the rounded timer.
  //
  // The fix is a chain: .gp-root takes its leaf's colour, the square takes
  // .gp-root's. Any other background on either breaks it somewhere nobody
  // looks — a named variable is right in one place and a box in the others —
  // so the whole set of rules that paint them is pinned, not just one value.
  // Both review rounds of 0.6.9 found the guard weaker than its name in the
  // same way: it matched the SHAPES of code it expected. So everything below
  // fails closed — what it cannot read is a failure, not a pass.

  /**
   * The WHOLE file, token region included. `styleRules` above starts after
   * the :root and body blocks, and a rule written beside them — a natural
   * place for "the panel's ground" — would otherwise be invisible here.
   */
  const everyRule = parseRules(stripComments(css));

  /** Where the bracket opened at `open` closes, skipping string contents. */
  const closeOf = (text: string, open: number): number => {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        for (i++; i < text.length && text[i] !== ch; i++) if (text[i] === "\\") i++;
      } else if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch) && --depth === 0) return i;
    }
    return -1;
  };

  /** Split at `sep` outside brackets and strings: `a(b, c), d` -> [`a(b, c)`, `d`]. */
  const splitTop = (text: string, sep: string): string[] => {
    const out: string[] = [];
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if ("([{\"'`".includes(ch)) {
        const end =
          ch === "(" || ch === "[" || ch === "{" ? closeOf(text, i) : text.indexOf(ch, i + 1);
        if (end < 0) break;
        i = end;
      } else if (ch === sep) {
        out.push(text.slice(from, i));
        from = i + 1;
      }
    }
    return [...out, text.slice(from)].map((a) => a.trim()).filter(Boolean);
  };

  // ---- the view ----------------------------------------------------------

  /**
   * The view as code: block comments and whole-line `//` comments gone, so
   * prose cannot stand in for a call. (End-of-line `//` comments stay, as in
   * tests/taskButton.test.ts: a `//` can sit inside a string.)
   */
  const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  /** onOpen's own body — where the two elements are built. */
  const onOpen = ((): string => {
    const at = view.indexOf("override onOpen(");
    const open = at < 0 ? -1 : view.indexOf("{", at);
    const close = open < 0 ? -1 : closeOf(view, open);
    return close < 0 ? "" : view.slice(open, close + 1);
  })();
  const container = /const (\w+) = this\.containerEl;/.exec(onOpen)?.[1] ?? "container";
  const built = new RegExp(
    `const (\\w+) = ${container}\\.createDiv\\((?:"gp-timer-visual"|\\{\\s*cls:\\s*"gp-timer-visual"\\s*\\})\\)`
  ).exec(onOpen);
  const squareLocal = built?.[1] ?? "visual";

  /** The names the view reaches each element by. */
  const PANEL_REFS = [container, "this.containerEl"];
  const SQUARE_REFS = [squareLocal, "this.timerVisual"];
  const esc = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const refPattern = (refs: string[]): string => `(?<![\\w$.])(?:${refs.map(esc).join("|")})`;

  /** A string literal's value, or null for anything else. */
  const literal = (arg: string): string | null => /^\s*"([\w-]+)"\s*$/.exec(arg)?.[1] ?? null;

  /**
   * Every class the view gives an element, and every write it could NOT
   * read. It finds every member access on every name the element goes by —
   * `.`, `?.` and `!.` alike — and reads the arguments with a bracket
   * matcher, so a call it does not understand is reported, never skipped:
   *  - addClass / classList.add take any number of classes; toggleClass and
   *    classList.toggle one class (toggleClass also an array), then a flag;
   *    addClasses an array; classList.replace adds its second argument.
   *  - Anything else that can write a class — className, a "class" attribute
   *    through setAttr / setAttribute / setAttrs, another classList method,
   *    a non-literal argument — is `unread`. The one non-literal the view
   *    passes on purpose is the theme toggle, whose values THEME_IDS lists.
   *  - The element bound to any other name (`const sq = this.timerVisual`)
   *    is `unread` too: the guard cannot follow an alias.
   * What it still cannot see is an element handed to a helper as an
   * argument; DESIGN.md entry 13 says so.
   */
  const classesOn = (refs: string[], themed: boolean): { classes: string[]; unread: string[] } => {
    const classes: string[] = [];
    const unread: string[] = [];
    const take = (arg: string, where: string): void => {
      const v = literal(arg);
      if (v) classes.push(v);
      else if (/^\s*\[/.test(arg))
        splitTop(arg.trim().slice(1, -1), ",").forEach((a) => take(a, where));
      else if (!(themed && /^\s*themeClass\(/.test(arg))) unread.push(where);
    };
    const argsAt = (from: number): { list: string[]; end: number } | null => {
      const open = view.indexOf("(", from);
      if (open < 0 || view.slice(from, open).trim() !== "") return null;
      const close = closeOf(view, open);
      return close < 0
        ? null
        : { list: splitTop(view.slice(open + 1, close), ","), end: close + 1 };
    };
    const access = new RegExp(`${refPattern(refs)}\\s*[!?]?\\s*\\.\\s*(\\w+)`, "g");
    for (const m of view.matchAll(access)) {
      const where = m[0];
      const after = (m.index ?? 0) + m[0].length;
      const member = m[1];
      if (/^(?:addClass|toggleClass|addClasses)$/.test(member)) {
        const a = argsAt(after);
        if (!a) unread.push(where);
        else if (member === "addClass") a.list.forEach((x) => take(x, where));
        else if (member === "toggleClass") take(a.list[0] ?? "", where);
        else if (/^\s*\[/.test(a.list[0] ?? "")) take(a.list[0], where);
        else unread.push(where);
      } else if (member === "classList") {
        const cm = /^\s*[!?]?\s*\.\s*(\w+)/.exec(view.slice(after));
        const a = cm ? argsAt(after + cm[0].length) : null;
        if (!cm || !a) unread.push(where);
        else if (cm[1] === "add") a.list.forEach((x) => take(x, where));
        else if (cm[1] === "toggle") take(a.list[0] ?? "", where);
        else if (cm[1] === "replace") take(a.list[1] ?? "", where);
        else if (!/^(?:remove|contains)$/.test(cm[1])) unread.push(where);
      } else if (/^(?:setAttr|setAttribute)$/.test(member)) {
        const a = argsAt(after);
        if (!a || !/^\s*"[\w-]+"\s*$/.test(a.list[0] ?? "") || literal(a.list[0]) === "class") {
          unread.push(where);
        }
      } else if (/^(?:className|setAttrs|attributes)$/.test(member)) {
        unread.push(where);
      }
    }
    // Aliases: the element on the right of an `=` by itself. The two the view
    // makes on purpose are the ones it reaches the elements by.
    const alias = new RegExp(
      `(?<![=!<>])=(?![=>])\\s*${refPattern(refs)}\\s*(?=[;,)\\]}]|$)`,
      "gm"
    );
    for (const m of view.matchAll(alias)) {
      const line = view.slice(
        view.lastIndexOf("\n", m.index ?? 0) + 1,
        (m.index ?? 0) + m[0].length
      );
      const known =
        /^\s*this\.timerVisual\s*=\s*\w+$/.test(line.trim()) ||
        new RegExp(`^const ${container} = this\\.containerEl$`).test(line.trim());
      if (!known) unread.push(line.trim());
    }
    return { classes, unread };
  };
  const panel = classesOn(PANEL_REFS, true);
  const square = classesOn(SQUARE_REFS, false);
  // The panel is also the leaf-content element Obsidian gives the view, which
  // the min-height rule at the top of styles.css selects by its data-type.
  const PANEL = [...panel.classes, ...THEME_IDS.map(themeClass), "workspace-leaf-content"];
  const SQUARE = ["gp-timer-visual", ...square.classes];
  const DATA_TYPE = `[data-type="${VIEW_TYPE_GENTLE_POMO}"]`;

  // ---- the stylesheet ----------------------------------------------------

  /** A selector's compounds, split at combinators outside brackets: `:has(> .x)` stays whole. */
  const compounds = (sel: string): string[] =>
    splitTop(sel.replace(/\s*([>+~])\s*/g, " $1 "), " ").filter((c) => !/^[>+~]$/.test(c));

  /** Functional pseudo-classes removed, arguments and all. */
  const withoutFunctions = (compound: string, only = "[\\w-]+"): string => {
    let out = compound;
    for (let m = new RegExp(`:${only}\\(`).exec(out); m; m = new RegExp(`:${only}\\(`).exec(out)) {
      const close = closeOf(out, m.index + m[0].length - 1);
      out = out.slice(0, m.index) + (close < 0 ? "" : out.slice(close + 1));
      if (close < 0) break;
    }
    return out;
  };

  const namesPanel = (c: string): boolean =>
    PANEL.some((p) => namesClass(c, p)) || c.includes(DATA_TYPE);

  /**
   * Does this selector style the panel or the square? Its subject (last
   * compound) must name a class either element carries, or the panel's
   * data-type — or carry no class, id or attribute of its own at all (`*`, a
   * tag, `:first-child`) beneath the panel, which then styles the square too.
   * The status bar item carries gp-mode-focus / gp-mode-break as well
   * (DESIGN.md entry 8), so a subject that IS the status bar is not the
   * square — but only a positive `.gp-status`: `.gp-mode-focus:not(.gp-status)`
   * is exactly how a rule would aim at the square alone.
   */
  const stylesPanelOrSquare = (one: string): boolean => {
    const parts = compounds(one);
    const s = parts[parts.length - 1] ?? "";
    if (namesClass(withoutFunctions(s, "not"), "gp-status")) return false;
    if (namesPanel(s) || SQUARE.some((c) => namesClass(s, c))) return true;
    const bare = !/[.#[]/.test(withoutFunctions(s));
    return bare && parts.slice(0, -1).some(namesPanel);
  };

  const backgroundsOf = (body: string): string[] =>
    body
      .split(";")
      .map((d) => d.trim().replace(/\s+/g, " "))
      .filter((d) => /^background(-[\w-]+)?\s*:/i.test(d));

  /** Every keyframes block in the file, by name. */
  const keyframes = new Map<string, CssRule[]>();
  for (const r of everyRule) {
    const name = r.context.map((c) => /^@keyframes\s+([\w-]+)/.exec(c)?.[1]).find(Boolean);
    if (name) keyframes.set(name, [...(keyframes.get(name) ?? []), r]);
  }

  /**
   * Every background on a rule that styles the panel or the square — and in
   * every @keyframes such a rule animates, since an animation that paints a
   * background overrides the inherited one for as long as it runs.
   */
  const backdrops = everyRule
    .filter((r) => !r.context.some((c) => c.startsWith("@keyframes")))
    .flatMap((r) =>
      splitTop(r.sel, ",")
        .filter(stylesPanelOrSquare)
        .flatMap((one) => {
          const animated = r.body
            .split(";")
            .filter((d) => /^\s*animation(-name)?\s*:/i.test(d))
            .flatMap((d) => d.split(/[\s,:]+/))
            .filter((w) => keyframes.has(w));
          return [
            { sel: one, context: r.context, decls: backgroundsOf(r.body) },
            ...animated.flatMap((name) =>
              (keyframes.get(name) ?? []).map((step) => ({
                sel: `${one} → @keyframes ${name} ${step.sel}`,
                context: r.context,
                decls: backgroundsOf(step.body),
              }))
            ),
          ];
        })
    )
    .filter((b) => b.decls.length > 0)
    .sort((a, b) => a.sel.localeCompare(b.sel));

  it("reads every class both elements carry out of the view", () => {
    // If these reads stop matching, the guard below shrinks to the two class
    // names it was first written against and stops seeing everything else —
    // so a class set in a way this cannot read fails here instead.
    expect([...panel.unread, ...square.unread], "a class write the guard cannot read").toEqual([]);
    expect(PANEL).toEqual(expect.arrayContaining(["gp-root", "gp-compact", "gp-theme-classic"]));
    expect(SQUARE).toEqual(
      expect.arrayContaining(["gp-peek", "gp-state-running", "gp-state-overtime", "gp-mode-focus"])
    );
  });

  it("paints the panel and the square only by inheritance, plus the mobile drawer", () => {
    expect(
      backdrops,
      "a background on the panel or the square that is not the inherited leaf colour"
    ).toEqual([
      // Exists so the square below can inherit the leaf's colour. On desktop
      // it changes nothing on screen; in a phone or tablet main-area leaf,
      // where .gp-root has no scrollbar gutter, anti-aliased edges in the
      // panel moved by a few levels out of 255 in headless Chrome (DESIGN.md
      // entry 13).
      { sel: ".gp-root", context: [], decls: ["background-color: inherit"] },
      { sel: ".gp-timer-visual", context: [], decls: ["background-color: inherit"] },
      // The one place Obsidian paints an OPAQUE ground above a transparent
      // leaf (`.workspace-drawer .workspace-leaf { background-color:
      // transparent }`), so inheriting there gives transparent and the list
      // shows through the corners. The same variable Obsidian's drawer
      // container paints with. (A translucent window also clears the leaf,
      // under a 60% tint nothing could match; left see-through on purpose.)
      {
        sel: ".workspace-drawer .gp-timer-visual",
        context: [],
        decls: ["background-color: var(--mobile-sidebar-background)"],
      },
    ]);
  });

  it("builds the square straight onto the panel, in onOpen, and never moves it", () => {
    // `inherit` reads the PARENT, and `position: sticky` sticks within it. A
    // wrapper breaks this either way: around the square alone, the square can
    // only stick inside the wrapper's own box and scrolls away with the list;
    // around the square and what follows it, the square inherits the
    // wrapper's transparent background and the list shows through its corners.
    expect(onOpen, "onOpen is gone or could not be read").not.toBe("");
    expect(onOpen, "onOpen no longer names this.containerEl").toMatch(
      /const \w+ = this\.containerEl;/
    );
    expect(onOpen).toContain(`${container}.addClass("gp-root")`);
    expect(built, "the square is no longer built straight onto .gp-root in onOpen").not.toBeNull();
    expect(
      view.match(/"gp-timer-visual"/g),
      "the square is built in more than one place"
    ).toHaveLength(1);
    // Only the node being INSERTED counts: `container.insertBefore(notice,
    // square)` puts something above the square and leaves it where it is.
    const insertedSquare: string[] = [];
    const insertion =
      /\.\s*(append|appendChild|prepend|replaceChildren|insertBefore|insertAdjacentElement|before|after|replaceWith)\s*\(/g;
    for (const m of view.matchAll(insertion)) {
      const open = (m.index ?? 0) + m[0].length - 1;
      const close = closeOf(view, open);
      const list = close < 0 ? [] : splitTop(view.slice(open + 1, close), ",");
      const inserted =
        m[1] === "insertBefore"
          ? list.slice(0, 1)
          : m[1] === "insertAdjacentElement"
            ? list.slice(1, 2)
            : list;
      if (inserted.some((a) => SQUARE_REFS.includes(a.replace(/!$/, "").trim())))
        insertedSquare.push(m[0]);
    }
    expect(insertedSquare, "the square is handed to a DOM insertion after it is built").toEqual([]);
  });
});

/**
 * (ids, classes, elements) of one selector: attribute selectors and
 * pseudo-classes count as classes, a :not() as its argument, as the cascade
 * weighs them — enough for the button rules below, which are where it
 * matters: they face app.css's own button rules.
 */
const specificity = (selector: string): [number, number, number] => {
  const noPseudoElements = selector.replace(/::[\w-]+/g, " ");
  const ids = (noPseudoElements.match(/#[\w-]+/g) ?? []).length;
  const cls = (noPseudoElements.match(/\.[\w-]+|\[[^\]]*\]|:(?!not\()[\w-]+/g) ?? []).length;
  const elements = (
    noPseudoElements.replace(/\[[^\]]*\]/g, "").match(/(^|[\s>+~(])[a-z][\w-]*/gi) ?? []
  ).length;
  return [ids, cls, elements];
};
const compare = (a: [number, number, number], b: [number, number, number]): number =>
  a[0] !== b[0] ? a[0] - b[0] : a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2];

/** The one top-level rule with exactly this selector list. */
const ruleNamed = (sel: string, context: string[] = []): CssRule => {
  const found = styleRules.filter(
    (r) => r.sel === sel && r.context.join("|") === context.join("|")
  );
  expect(found, `${sel} ${context.join(" ")}`).toHaveLength(1);
  return found[0];
};
const declOf = (rule: CssRule, prop: string): string | undefined =>
  new RegExp(`(?:^|;)\\s*${prop.replace(/[-]/g, "\\-")}\\s*:\\s*([^;]+);`)
    .exec(rule.body)?.[1]
    .trim();
const REDUCE = ["@media (prefers-reduced-motion: reduce)"];

describe("the focus note's card and the segmented buttons out-rank app.css (0.7.1)", () => {
  // app.css: `button` (0,0,1), `button:not(.clickable-icon)` (0,1,1) — a fill
  // and a shadow on every button — and `.is-tablet button:not(.clickable-icon)`
  // (0,2,1), padding on an iPad. A tie is won only by where the stylesheets
  // load (DESIGN.md entries 14 and 15).
  const APP_TABLET: [number, number, number] = [0, 2, 1];
  const SEG = ".gp-settings-row .gp-segmented button.gp-segmented-btn";
  const FACE = ".gp-note .gp-note-faces button.gp-note-face";

  it("weighs app.css's tablet rule as the bar", () => {
    expect(specificity(".is-tablet button:not(.clickable-icon)")).toEqual(APP_TABLET);
    expect(specificity(SEG)).toEqual([0, 3, 1]);
  });

  it("names every button class above (0,2,1), in every selector", () => {
    const buttons = [
      "gp-note-face",
      "gp-note-btn",
      "gp-note-save",
      "gp-note-clear",
      "gp-segmented-btn",
    ];
    const selectors = styleRules
      .flatMap((r) => r.sel.split(", "))
      .filter((sel) => buttons.some((b) => namesClass(sel, b)));
    expect(selectors.length).toBeGreaterThanOrEqual(25);
    for (const sel of selectors)
      expect(compare(specificity(sel), APP_TABLET), sel).toBeGreaterThan(0);
  });

  it("takes Obsidian's fill and shadow off the Low / Mid / High buttons", () => {
    const base = ruleNamed(SEG);
    expect(declOf(base, "background")).toBe("transparent");
    expect(declOf(base, "box-shadow")).toBe("none");
  });

  it("stops the segmented transition with a rule no weaker than its base, after it", () => {
    const base = ruleNamed(SEG);
    const reduce = styleRules.find(
      (r) => r.context.join("|") === REDUCE[0] && r.sel.split(", ").includes(SEG)
    );
    expect(reduce, "the segmented button lost its reduced-motion rule").toBeDefined();
    expect(declOf(reduce!, "transition")).toBe("none");
    expect(reduce!.index).toBeGreaterThan(base.index);
  });

  it("widens the segmented button on touch with a rule that out-ranks its base", () => {
    for (const sel of [`body.is-mobile ${SEG}`, `body.is-tablet ${SEG}`]) {
      const touch = styleRules.find((r) => r.sel.split(", ").includes(sel));
      expect(touch, sel).toBeDefined();
      expect(declOf(touch!, "min-width"), sel).toBe("52px");
      expect(compare(specificity(sel), specificity(SEG)), sel).toBeGreaterThan(0);
    }
  });

  it("stops the faces' colour change under reduced motion, as strong as their base and after it", () => {
    const base = ruleNamed(FACE);
    expect(declOf(base, "transition")).toContain("var(--gp-dur-instant)");
    const reduce = ruleNamed(FACE, REDUCE);
    expect(declOf(reduce, "transition")).toBe("none");
    expect(reduce.index).toBeGreaterThan(base.index);
  });

  it("never uses :disabled in a card rule: an inactive button is aria-disabled", () => {
    const card = styleRules.filter((r) => /\.gp-note(?![\w-])|\.gp-note-/.test(r.sel));
    expect(card.length).toBeGreaterThan(20);
    for (const r of card) expect(r.sel, r.sel).not.toContain(":disabled");
    expect(
      card.some((r) => r.sel.includes('button.gp-note-btn[aria-disabled="true"]')),
      "the inactive look is gone"
    ).toBe(true);
  });

  it("gives the inactive look over Save's and Clear's resting looks on specificity, after them", () => {
    // Save's resting rule sets normal ink and a shadow; under a weaker
    // inactive rule an inactive Save would keep both and read as one that acts.
    const inactive = ruleNamed(
      '.gp-note .gp-note-actions button.gp-note-btn[aria-disabled="true"]'
    );
    expect(declOf(inactive, "color")).toBe("var(--text-faint)");
    expect(declOf(inactive, "box-shadow")).toBe("none");
    for (const sel of [
      ".gp-note .gp-note-actions button.gp-note-save",
      ".gp-note .gp-note-actions button.gp-note-clear",
    ]) {
      const rest = ruleNamed(sel);
      expect(compare(specificity(inactive.sel), specificity(rest.sel)), sel).toBeGreaterThanOrEqual(
        0
      );
      expect(inactive.index, sel).toBeGreaterThan(rest.index);
    }
  });

  it("lets no accent Save rule match an inactive Save, and gates it on can-save", () => {
    // can-save comes from saveActive; dirty and inactive happen together while
    // a note is being saved and when a saved one is emptied.
    const accent = styleRules.filter(
      (r) =>
        r.context.length === 0 &&
        namesClass(r.sel, "gp-note-save") &&
        /background(?:-color)?:\s*var\(--interactive-accent/.test(r.body)
    );
    expect(accent).toHaveLength(2);
    for (const r of accent) {
      for (const sel of r.sel.split(", ")) {
        expect(sel).toContain(':not([aria-disabled="true"])');
        expect(sel).toContain(".gp-note.can-save ");
        expect(sel).not.toContain("is-dirty");
      }
    }
  });

  it("keeps Obsidian's tooltip off the faces' group and the box, and on each face", () => {
    // Obsidian reads --no-tooltip on the [aria-label] element itself, and a
    // custom property inherits: without the reset, the faces lose "Rough",
    // "Okay" and "Good" on hover.
    expect(declOf(ruleNamed(".gp-note-faces"), "--no-tooltip")).toBe("true");
    expect(declOf(ruleNamed(".gp-note textarea.gp-note-text"), "--no-tooltip")).toBe("true");
    expect(declOf(ruleNamed(FACE), "--no-tooltip")).toBe("false");
  });

  it("puts each card button's own resting edge back under its ring", () => {
    const focus = styleRules.filter(
      (r) =>
        r.context.length === 0 &&
        /\.gp-note-(face|btn|save|clear)/.test(r.sel) &&
        r.sel.includes(":focus-visible")
    );
    expect(focus.length).toBe(5);
    for (const f of focus) {
      for (const sel of f.sel.split(", ")) {
        const rest = ruleNamed(sel.replace(":focus-visible", ""));
        expect(declOf(f, "box-shadow"), sel).toBe(declOf(rest, "box-shadow"));
        expect(compare(specificity(sel), specificity(rest.sel)), sel).toBeGreaterThanOrEqual(0);
        expect(f.index, sel).toBeGreaterThan(rest.index);
      }
    }
    // The ones a keyboard user lands on at rest carry the plugin's ring.
    for (const sel of [
      `${FACE}:focus-visible`,
      ".gp-note .gp-note-actions button.gp-note-save:focus-visible",
      ".gp-note .gp-note-actions button.gp-note-clear:focus-visible",
    ]) {
      expect(declOf(ruleNamed(sel), "outline"), sel).toBe(
        "var(--gp-focus-ring-width) solid var(--gp-focus-ring-color)"
      );
    }
  });

  it("lets the status shrink to an ellipsis, so the ✕ stays inside the card (0.7.5)", () => {
    // "Kept for the end" and "Waiting for its line" are longer than "Saved":
    // in a narrow sidebar the title row would push the ✕ out of the card.
    const status = ruleNamed(".gp-note-status");
    expect(declOf(status, "min-width")).toBe("0");
    expect(declOf(status, "overflow")).toBe("hidden");
    expect(declOf(status, "white-space")).toBe("nowrap");
    // A zero basis: the status gives way, not the title, which would wrap.
    expect(declOf(status, "flex")).toBe("1 1 0");
    expect(declOf(status, "justify-content")).toBe("flex-end");
    const words = ruleNamed(".gp-note-status-text");
    expect(declOf(words, "min-width")).toBe("0");
    expect(declOf(words, "overflow")).toBe("hidden");
    expect(declOf(words, "text-overflow")).toBe("ellipsis");
    expect(declOf(words, "white-space")).toBe("nowrap");
    // The ✕ never shrinks, and the title row does not wrap.
    expect(declOf(ruleNamed(".gp-note .gp-note-title-row button.gp-note-close"), "flex")).toBe(
      "none"
    );
    expect(declOf(ruleNamed(".gp-note-title-row"), "flex-wrap")).toBeUndefined();
  });

  it("drops the card's frame in the dialog by specificity, not by order", () => {
    const modal = ruleNamed(".gp-note.gp-note-in-modal");
    expect(compare(specificity(modal.sel), specificity(".gp-note"))).toBeGreaterThan(0);
    // What it undoes: the panel card's frame, padding and pull-up margin.
    const card = ruleNamed(".gp-note");
    for (const prop of ["border", "padding", "margin-top", "margin-bottom"]) {
      expect(declOf(card, prop), prop).toBeDefined();
    }
    expect(declOf(modal, "border")).toBe("none");
    expect(declOf(modal, "padding")).toBe("0");
    expect(declOf(modal, "margin")).toBe("0");
    expect(declOf(ruleNamed("body:not(.is-mobile) .modal.gp-note-modal"), "max-width")).toBe(
      "min(24em, 90vw)"
    );
  });

  it("makes the session dialog's box one of its rows, by specificity, and never shows it hidden", () => {
    const row = ruleNamed(".gp-note.gp-note-in-modal.gp-fix-note");
    expect(compare(specificity(row.sel), specificity(".gp-note.gp-note-in-modal"))).toBeGreaterThan(
      0
    );
    expect(declOf(row, "padding")).toBe("var(--gp-space-7) 0");
    expect(declOf(row, "border-top")).toBe("1px solid var(--background-modifier-border)");
    // The card's radius would bend that hairline at both ends.
    expect(declOf(ruleNamed(".gp-note"), "border-radius")).toBeDefined();
    expect(declOf(row, "border-radius")).toBe("0");
    // A dialog has no .gp-root: the card's own rule is what hides it, so this
    // rule must not give it a display that would beat that one.
    expect(declOf(row, "display")).toBeUndefined();
  });

  it("hides the card's parts in the dialog too, after every card rule that sets a display", () => {
    const hidden = ruleNamed(".gp-note.gp-hidden, .gp-note .gp-hidden");
    expect(declOf(hidden, "display")).toBe("none");
    const shown = styleRules.filter(
      (r) =>
        r !== hidden &&
        /\.gp-note(?![\w-])|\.gp-note-/.test(r.sel) &&
        /(?:^|;)\s*display\s*:/.test(r.body)
    );
    expect(shown.length).toBeGreaterThanOrEqual(6);
    for (const r of shown) expect(r.index, r.sel).toBeLessThan(hidden.index);
    // And over the parts the card hides (the section, the form, the hint,
    // the status icon) on specificity too: they are display flex, which the
    // dialog, with no .gp-root around it, would otherwise keep.
    for (const sel of [".gp-note", ".gp-note-form", ".gp-note-empty", ".gp-note-status-icon"]) {
      expect(declOf(ruleNamed(sel), "display"), sel).toMatch(/flex/);
      for (const hide of hidden.sel.split(", ")) {
        expect(compare(specificity(hide), specificity(sel)), sel).toBeGreaterThan(0);
      }
    }
  });

  it("gives the status icon the WebKit sliver floor on every platform", () => {
    const svg = ruleNamed(".gp-note-status svg");
    expect(declOf(svg, "min-width")).toBe("12px");
    expect(declOf(svg, "min-height")).toBe("12px");
    expect(declOf(svg, "flex-shrink")).toBe("0");
  });

  it("follows the task list's two states for the card's top margin", () => {
    const pull = ruleNamed(".gp-note");
    expect(declOf(pull, "margin-top")).toBe("calc(-1 * var(--gp-space-5))");
    const rule = ruleNamed(
      ".gp-task-list.gp-visible + .gp-note, .gp-task-list.gp-hidden + .gp-note"
    );
    expect(declOf(rule, "margin-top")).toBe("0");
    for (const sel of rule.sel.split(", ")) {
      expect(compare(specificity(sel), specificity(".gp-note")), sel).toBeGreaterThan(0);
    }
  });
});

describe("Review sessions, the session form and the ghost icon buttons (0.7.3)", () => {
  // DESIGN.md entries 16 to 19, and Components. Text checks, like the rest:
  // each holds a rule that reads as a tidy-up target and is load-bearing.
  const review = readFileSync(resolve(root, "reviewModal.ts"), "utf8");
  const EDGE = "var(--size-4-4, var(--gp-space-7))";
  const RING = "var(--gp-focus-ring-width) solid var(--gp-focus-ring-color)";
  const TOUCH = "body.is-mobile, body.is-tablet";

  it("sticks the dialog's top block and footer to the scroller's very edge", () => {
    // Chromium sticks a box INSIDE the scroller's padding, and the rows showed
    // through that strip: both offsets are the modal's padding, negative, and
    // both blocks paint the dialog's own ground.
    const top = ruleNamed(".gp-review-top");
    expect(declOf(top, "position")).toBe("sticky");
    expect(declOf(top, "top")).toBe(`calc(-1 * ${EDGE})`);
    expect(declOf(top, "background-color")).toBe("var(--modal-background)");
    const footer = ruleNamed(".gp-review-footer");
    expect(declOf(footer, "position")).toBe("sticky");
    expect(declOf(footer, "bottom")).toBe(`calc(-1 * ${EDGE})`);
    // What the footer reaches down by, it gives back at the end of the list.
    expect(declOf(footer, "margin-bottom")).toBe(`calc(-1 * ${EDGE})`);
    expect(declOf(footer, "padding-bottom")).toBe(EDGE);
    expect(declOf(footer, "background-color")).toBe("var(--modal-background)");
    // The calendar hangs from the top block, so it covers the rows and the footer.
    expect(Number(declOf(top, "z-index"))).toBeGreaterThan(Number(declOf(footer, "z-index")));
  });

  it("fades a row's quiet controls with opacity only, and shows them wherever nothing hovers", () => {
    const QUIET = ".gp-review .gp-review-row .gp-review-quiet";
    const base = ruleNamed(QUIET);
    expect(declOf(base, "opacity")).toBe("0");
    // Opacity only: they stay in the tab order, and a focused one shows its row's.
    expect(base.body).not.toMatch(/display|visibility|pointer-events/);
    const shown = ruleNamed(
      [":hover", ":focus-within", ".is-editing", ".is-menu-open"]
        .map((state) => `.gp-review .gp-review-row${state} .gp-review-quiet`)
        .join(", ")
    );
    expect(declOf(shown, "opacity")).toBe("1");
    expect(shown.index).toBeGreaterThan(base.index);
    // A pointer that cannot hover, and the mobile app: always shown, by rules
    // that out-rank the base whatever the order.
    const noHover = styleRules.filter(
      (r) => r.context.join("|") === "@media (hover: none)" && /gp-review-quiet/.test(r.sel)
    );
    expect(noHover).toHaveLength(1);
    expect(declOf(noHover[0], "opacity")).toBe("1");
    expect(compare(specificity(noHover[0].sel), specificity(QUIET))).toBeGreaterThan(0);
    const touch = ruleNamed(
      `body.is-mobile ${QUIET}, body.is-tablet ${QUIET}`.replace(/\s+/g, " ")
    );
    expect(declOf(touch, "opacity")).toBe("1");
    // Reduced motion: the base selector exactly, and after it (rule 4).
    const reduce = ruleNamed(QUIET, REDUCE);
    expect(declOf(reduce, "transition")).toBe("none");
    expect(reduce.index).toBeGreaterThan(base.index);
  });

  it("keeps room for the open calendar by a class the dialog sets, never :has()", () => {
    const frame = ruleNamed(".gp-review.is-calendar-open .gp-review-frame");
    expect(declOf(frame, "min-height")).toMatch(/^\d+px$/);
    expect(review).toContain('"is-calendar-open"');
    expect(stripped).not.toMatch(/:has\(/);
  });

  it("lets the session form's Task button shrink inside its row", () => {
    // app.css gives every button `white-space: nowrap` and lets the control
    // column grow to its content: a long task name made the dialog scroll
    // sideways. Each link of the chain may shrink, and the name is cut.
    const control = ruleNamed(".gp-session-task-row > .setting-item-control");
    expect(declOf(control, "min-width")).toBe("0");
    expect(declOf(control, "flex")).toBe("1 1 0");
    const button = ruleNamed(
      ".gp-session-task-row > .setting-item-control > button.gp-session-task"
    );
    expect(declOf(button, "min-width")).toBe("0");
    expect(declOf(button, "max-width")).toBe("100%");
    const name = ruleNamed(".gp-session-task-name");
    expect(declOf(name, "min-width")).toBe("0");
    expect(declOf(name, "overflow")).toBe("hidden");
    expect(declOf(name, "text-overflow")).toBe("ellipsis");
    expect(declOf(name, "white-space")).toBe("nowrap");
    // Delete alone at the left: the margin is on the first button, only when
    // the row has a Delete.
    const first = ruleNamed(
      ".gp-session-buttons.gp-session-has-delete > .setting-item-control > button:first-child"
    );
    expect(declOf(first, "margin-inline-end")).toBe("auto");
  });

  it("sizes every ghost icon button from one token, 28px and 36px on touch", () => {
    expect(tokenBlock).toMatch(/^ {2}--gp-ghost-btn-size: 28px;$/m);
    expect(declOf(ruleNamed(TOUCH), "--gp-ghost-btn-size")).toBe("36px");
    const SIZE = "var(--gp-ghost-btn-size)";
    for (const sel of [
      ".gp-last-note .gp-last-note-tools button.gp-last-note-btn",
      ".gp-note .gp-note-title-row button.gp-note-close",
      ".gp-review button.clickable-icon",
    ]) {
      const rule = ruleNamed(sel);
      expect(declOf(rule, "width"), sel).toBe(SIZE);
      expect(declOf(rule, "height"), sel).toBe(SIZE);
      expect(declOf(rule, "padding"), sel).toBe("0");
      expect(declOf(rule, "border-radius"), sel).toBe("var(--gp-radius-pill)");
    }
    // No rule sizes one by hand: a raw 28px or 36px there is the two-shapes
    // split this token closed (the dialog's were 28×24 rounded squares).
    const byHand = styleRules.filter(
      (r) =>
        /gp-last-note-btn|gp-note-close|\.gp-review button\.clickable-icon/.test(r.sel) &&
        !/svg/.test(r.sel) &&
        /(?:^|;)\s*(?:min-)?(?:width|height)\s*:\s*\d/.test(r.body)
    );
    expect(byHand.map((r) => r.sel)).toEqual([]);
  });

  it("puts the plugin's ring on every button the Review dialog builds", () => {
    // Half the dialog showed the accent ring and half Obsidian's grey halo:
    // the icon buttons and "Add a session" were in no focus rule.
    // The class list as written, a template's `${…}` parts aside: the names
    // that start each word. (The calendar's day button takes its class from a
    // variable; it is named outright below.)
    const built = [...review.matchAll(/createEl\("button",\s*\{\s*cls:\s*[`"]([^`"]+)[`"]/g)]
      .map((m) =>
        m[1]
          .replace(/\$\{[^}]*\}/g, " ")
          .split(/\s+/)
          .map((word) => /^[a-z][\w-]*/.exec(word)?.[0] ?? "")
          .filter(Boolean)
      )
      .filter((classes) => classes.length > 0);
    built.push(["gp-review-cal-day"]);
    expect(built.length).toBeGreaterThanOrEqual(15);
    const focus = styleRules.filter((r) => r.context.length === 0 && /:focus-visible/.test(r.sel));
    const ringed = (cls: string): boolean =>
      focus.some(
        (r) =>
          declOf(r, "outline") === RING &&
          r.sel.split(", ").some((sel) => namesClass(sel, cls) && sel.endsWith(":focus-visible"))
      );
    for (const classes of built) {
      // An icon button is ringed as Obsidian's .clickable-icon; the editor's
      // faces, Cancel and Save by the focus note's own rules (entry 15),
      // which name the face, .gp-note-save and .gp-note-clear.
      const names = classes.includes("clickable-icon") ? ["clickable-icon"] : classes;
      expect(names.some(ringed), classes.join(" ")).toBe(true);
    }
    // And each puts its button's resting shadow back, over app.css's halo.
    const icons = ruleNamed(".gp-review button.clickable-icon:focus-visible");
    expect(declOf(icons, "box-shadow")).toBe("none");
    expect(
      compare(specificity(icons.sel), specificity(".clickable-icon:focus-visible"))
    ).toBeGreaterThan(0);
    const add = ruleNamed(".gp-review .gp-review-footer button.gp-review-add:focus-visible");
    expect(declOf(add, "box-shadow")).toBe("var(--input-shadow)");
  });

  it("gives the dialog's two text buttons one look, and keeps the underline for a link in a sentence", () => {
    const latest = ruleNamed(".gp-review .gp-review-bar button.gp-review-latest");
    const openLog = ruleNamed(".gp-review .gp-review-footer button.gp-review-open-log");
    for (const prop of [
      "height",
      "padding",
      "border-radius",
      "background-color",
      "color",
      "font-size",
    ]) {
      expect(declOf(openLog, prop), prop).toBe(declOf(latest, prop));
      expect(declOf(latest, prop), prop).toBeDefined();
    }
    for (const sel of [latest.sel, openLog.sel]) {
      const hover = ruleNamed(`${sel}:hover`);
      expect(declOf(hover, "background-color"), sel).toBe("var(--background-modifier-hover)");
      expect(hover.body, sel).not.toMatch(/text-decoration/);
    }
    expect(
      declOf(
        ruleNamed(".gp-review .gp-review-warning button.gp-review-fix:hover"),
        "text-decoration"
      )
    ).toBe("underline");
  });
  it("draws one face picker, round chips, wherever a note is edited", () => {
    // Until 0.7.3's consistency pass the card and the session form picked a
    // face from three wide slabs and the Review dialog from round chips.
    const FACE = ".gp-note .gp-note-faces button.gp-note-face";
    const base = ruleNamed(FACE);
    for (const prop of ["width", "height", "min-width"]) expect(declOf(base, prop)).toBe("32px");
    expect(declOf(base, "border-radius")).toBe("var(--gp-radius-pill)");
    expect(declOf(base, "background-color")).toBe("var(--background-modifier-hover)");
    expect(declOf(base, "box-shadow")).toBe("none");
    // The resting look has no shadow, so focus puts none back (entry 15).
    expect(declOf(ruleNamed(`${FACE}:focus-visible`), "box-shadow")).toBe("none");
    const faces = ruleNamed(".gp-note-faces");
    expect(declOf(faces, "grid-template-columns")).toBe("repeat(3, auto)");
    expect(declOf(faces, "justify-content")).toBe("start");
    const touch = ruleNamed(`body.is-mobile ${FACE}, body.is-tablet ${FACE}`);
    for (const prop of ["width", "height", "min-width"]) expect(declOf(touch, prop)).toBe("36px");
    // A 20px face with the WebKit floor, at either size.
    for (const rule of [
      ruleNamed(`${FACE} svg`),
      ruleNamed(`body.is-mobile ${FACE} svg.svg-icon, body.is-tablet ${FACE} svg.svg-icon`),
    ]) {
      for (const prop of ["width", "height", "min-width", "min-height"])
        expect(declOf(rule, prop), rule.sel).toBe("20px");
      expect(declOf(rule, "flex-shrink"), rule.sel).toBe("0");
    }
  });

  it("says where you are one way in the calendar, and labels in one ink", () => {
    const fill = declOf(
      ruleNamed(".gp-review .gp-review-cal-grid button.gp-review-cal-day.is-shown"),
      "background-color"
    );
    expect(fill).toBe("var(--background-modifier-border)");
    expect(
      declOf(
        ruleNamed(
          '.gp-review .gp-review-cal-months button.gp-review-cal-month-cell[aria-current="true"]'
        ),
        "background-color"
      )
    ).toBe(fill);
    const year = ruleNamed(
      '.gp-review .gp-review-cal-years button.gp-review-cal-year[aria-pressed="true"]'
    );
    expect(declOf(year, "background-color")).toBe(fill);
    expect(declOf(year, "color")).toBe("var(--text-normal)");
    // Small-caps labels and hint lines: muted everywhere, the gear panel too.
    for (const sel of [
      ".gp-settings-section-label",
      ".gp-settings-hint",
      ".gp-task-group-header",
      ".gp-note-title",
      ".gp-note-hint",
    ]) {
      expect(declOf(ruleNamed(sel), "color"), sel).toBe("var(--text-muted)");
    }
  });
  it("gives the only-way buttons of the Review dialog the 44px touch floor", () => {
    // DESIGN.md, "Button sizes": 36px is for a button with another route to
    // the same job. These three have none.
    expect(tokenBlock).toMatch(/^ {2}--gp-tap-floor: 44px;$/m);
    const FLOOR = "var(--gp-tap-floor)";
    const both = (sel: string) => `body.is-mobile ${sel}, body.is-tablet ${sel}`;
    const actions = ruleNamed(
      both(".gp-note.gp-review-editor .gp-note-actions button.gp-note-btn")
    );
    expect(declOf(actions, "height")).toBe(FLOOR);
    const MORE = ".gp-review .gp-review-row button.gp-review-more";
    const EDIT = ".gp-review .gp-review-row button.gp-review-edit-note";
    const icons = ruleNamed(`${both(MORE)}, ${both(EDIT)}`);
    expect(declOf(icons, "width")).toBe(FLOOR);
    expect(declOf(icons, "height")).toBe(FLOOR);
    // Pulled back in, so a row is no taller for it.
    expect(declOf(icons, "margin-block")).toMatch(/^calc\(-1 \* var\(--gp-space-\d\)\)$/);
    // Over the ghost size the same buttons take from `.gp-review button.clickable-icon`.
    for (const sel of icons.sel.split(", ")) {
      expect(
        compare(specificity(sel), specificity(".gp-review button.clickable-icon")),
        sel
      ).toBeGreaterThan(0);
    }
  });
});
