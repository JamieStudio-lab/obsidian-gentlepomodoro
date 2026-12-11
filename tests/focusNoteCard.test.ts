import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Modal, Platform, Scope, stubEl, stubFocus, type StubEl } from "../__mocks__/obsidian";
import {
  FACE_LABELS,
  FOCUS_NOTE_HINT,
  FOCUS_NOTE_PROMPTS,
  FocusNoteStore,
  NOTE_DRAFT_MAX,
  type FocusNoteHost,
  type FocusNoteTarget,
  type NoteWriteResult,
  type OpenFocus,
} from "../focusNote";
import {
  CLEAR_NOTE_TITLE,
  FOCUS_NOTE_FACES_LABEL,
  FOCUS_NOTE_TEXT_LABEL,
  FocusNoteCard,
  FocusNoteModal,
  isSaveShortcut,
} from "../focusNoteCard";
import type { FocusNote } from "../logLine";
import type { MomentFactory } from "../momentTypes";
import { SlotGroup } from "../slotMotion";
import { memoryStorage } from "./memoryStorage";
import { callbackBody } from "./sourceText";

/**
 * The focus note's card (0.7.1), on the mock's stub elements: built, loaded,
 * clicked and typed into as the timer panel and the dialog do, against a real
 * FocusNoteStore whose writes the test settles. Then the view, which nothing
 * can import, read as text for where the card goes and how it is synced.
 */

const moment = createRequire(import.meta.url)("moment") as MomentFactory;

const ID = "s000000001";
const at = (h: number, m: number) => new Date(2026, 10, 3, h, m).getTime();
/** The focus that opens after the target's end (0.7.5: focusStarted takes it). */
const openFocus = (): OpenFocus => ({ sessionId: "s000000009", startMs: at(10, 35), logs: true });
const target = (overrides: Partial<FocusNoteTarget> = {}): FocusNoteTarget => ({
  sessionId: ID,
  path: "Logs/2026-11-03-gentle-pomodoro-log.md",
  logged: "file",
  startMs: at(10, 0),
  endMs: at(10, 25),
  taskName: "Write docs #task/research/paper",
  ...overrides,
});

/** Every Notice a card test's store posted, in order; emptied before each test. */
const noticesSeen: string[] = [];

function host() {
  const writes: { target: FocusNoteTarget; note: FocusNote | null }[] = [];
  let settle: ((result: NoteWriteResult) => void) | null = null;
  const h: FocusNoteHost = {
    storage: memoryStorage(),
    enabled: () => true,
    write: (t, note) => {
      writes.push({ target: t, note });
      return new Promise((done) => {
        settle = done;
      });
    },
    notice: (message) => {
      noticesSeen.push(message);
    },
    now: () => at(10, 27),
  };
  return {
    h,
    writes,
    async settle(result: NoteWriteResult) {
      expect(settle, "no write in flight").not.toBeNull();
      settle?.(result);
      settle = null;
      for (let i = 0; i < 4; i++) await Promise.resolve();
    },
  };
}

/** Every element under `el` with this class, in document order. */
function all(el: StubEl, cls: string): StubEl[] {
  const out: StubEl[] = [];
  const walk = (n: StubEl) => {
    if (n.classes.includes(cls)) out.push(n);
    n.children.forEach(walk);
  };
  walk(el);
  return out;
}
function one(el: StubEl, cls: string): StubEl {
  const found = all(el, cls);
  expect(found, cls).toHaveLength(1);
  return found[0];
}

let enabled = true;

/** An app with a keymap that does nothing, for the tests that do not look at it. */
const quietApp = () => ({
  scope: new Scope(),
  keymap: { pushScope: () => undefined, popScope: () => undefined },
});

function mount(
  store: FocusNoteStore,
  surface: "panel" | "modal" = "panel",
  app: unknown = quietApp(),
  onClose?: () => void
) {
  const parent = stubEl("gp-controls");
  const card = new FocusNoteCard(parent as unknown as HTMLElement, store, {
    surface,
    app: app as never,
    moment,
    enabled: () => enabled,
    onClose,
  });
  card.load();
  const section = parent.children[0];
  const face = (name: string) =>
    all(section, "gp-note-face").find((b) => b.attrs["data-face"] === name)!;
  const textarea = one(section, "gp-note-text");
  const save = one(section, "gp-note-save");
  const clear = one(section, "gp-note-clear");
  return {
    card,
    section,
    face,
    textarea,
    save,
    clear,
    status: () => one(section, "gp-note-status-text").text,
    statusIcon: () => one(section, "gp-note-status-icon"),
    session: () => one(section, "gp-note-session"),
    shown: () => !section.classes.includes("gp-hidden"),
    pressed: () =>
      all(section, "gp-note-face")
        .filter((b) => b.attrs["aria-pressed"] === "true")
        .map((b) => b.attrs["data-face"]),
    /** A click as the browser delivers it to the section's one listener. */
    click(el: StubEl) {
      for (const listener of section.listeners.click ?? []) {
        listener({ target: el, detail: 1 } as never);
      }
    },
    type(text: string) {
      textarea.value = text;
      for (const listener of textarea.listeners.input ?? []) listener({} as never);
    },
    /** A keydown in the box; says whether a listener called preventDefault. */
    key(init: Partial<KeyboardEvent>) {
      let prevented = false;
      const event = {
        key: "Enter",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        isComposing: false,
        keyCode: 13,
        ...init,
        preventDefault: () => (prevented = true),
      };
      for (const listener of textarea.listeners.keydown ?? []) listener(event as never);
      return prevented;
    },
    /** The textarea's focus or blur, as the browser fires it. */
    fire(type: "focus" | "blur") {
      for (const listener of textarea.listeners[type] ?? []) listener({} as never);
    },
  };
}

const flush = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

beforeEach(() => {
  noticesSeen.length = 0;
  enabled = true;
  Platform.isMacOS = false;
  stubFocus.el = null;
  stubFocus.dropped = 0;
  Modal.opened = null;
  vi.stubGlobal("activeDocument", {
    get activeElement() {
      return stubFocus.el;
    },
  });
  vi.stubGlobal("moment", moment);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the card's DOM", () => {
  it("is built hidden, once, with the design's parts and names", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    expect(c.section.tag).toBe("section");
    expect(c.section.classes).toEqual(["gp-note", "gp-hidden"]);
    const title = one(c.section, "gp-note-title");
    expect(title.text).toBe("Focus note");
    expect(c.section.attrs["aria-labelledby"]).toBe(title.attrs.id);
    expect(one(c.section, "gp-note-status").attrs.role).toBe("status");
    const group = one(c.section, "gp-note-faces");
    expect(group.attrs).toMatchObject({ role: "group", "aria-label": FOCUS_NOTE_FACES_LABEL });
    expect(all(group, "gp-note-face").map((b) => [b.tag, b.attrs, b.icon])).toEqual(
      (["frown", "meh", "smile"] as const).map((f) => [
        "button",
        { type: "button", "data-face": f, "aria-label": FACE_LABELS[f], "aria-pressed": "false" },
        f,
      ])
    );
    expect(c.textarea.tag).toBe("textarea");
    expect(c.textarea.attrs).toMatchObject({
      rows: "2",
      maxlength: String(NOTE_DRAFT_MAX),
      "aria-label": FOCUS_NOTE_TEXT_LABEL,
      "aria-keyshortcuts": "Control+Enter",
    });
    expect([c.clear.text, c.save.text]).toEqual(["Clear", "Save"]);
    expect([c.clear.attrs.type, c.save.attrs.type]).toEqual(["button", "button"]);
    expect(one(c.section, "gp-note-hint").text).toBe(FOCUS_NOTE_HINT);
    expect(c.statusIcon().icon).toBe("check");
    // No settings button: the typings have no public way to open it.
    expect(all(c.section, "gp-note-setup")).toEqual([]);
  });

  it("gives every card its own title id, so a second panel or the dialog names its own", () => {
    const store = new FocusNoteStore(host().h);
    const a = mount(store);
    const b = mount(store, "modal");
    expect(a.section.attrs["aria-labelledby"]).not.toBe(b.section.attrs["aria-labelledby"]);
    expect(one(b.section, "gp-note-title").attrs.id).toBe(b.section.attrs["aria-labelledby"]);
  });
});

describe("the panel card's ✕ (0.7.3)", () => {
  it("is an icon button at the end of the title row, in the panel only", () => {
    const store = new FocusNoteStore(host().h);
    const panel = mount(store);
    const close = one(panel.section, "gp-note-close");
    expect(close.tag).toBe("button");
    expect(close.attrs).toEqual({ type: "button", "aria-label": "Close" });
    expect(close.icon).toBe("x");
    // Last in the title row, after the status.
    const row = one(panel.section, "gp-note-title-row");
    expect(row.children[row.children.length - 1]).toBe(close);
    // The dialog has its own close.
    const modal = mount(store, "modal");
    expect(all(modal.section, "gp-note-close")).toEqual([]);
  });

  it("closes the card, keeping its words, and tells the panel first", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    const order: string[] = [];
    store.onChange(() => order.push("store"));
    const p = mount(store, "panel", quietApp(), () => order.push("onClose"));
    store.ended(target());
    p.type("not saved yet");
    order.length = 0;
    p.click(one(p.section, "gp-note-close"));
    expect(store.cardOpen).toBe(false);
    expect(p.shown()).toBe(false);
    expect(store.draft.text).toBe("not saved yet");
    expect(c.writes).toEqual([]);
    // onClose before the store moves: the row may show within closeCard.
    expect(order).toEqual(["onClose", "store"]);
  });

  it("a click on its svg closes too (delegated, by contains)", () => {
    const store = new FocusNoteStore(host().h);
    const p = mount(store);
    store.ended(target());
    const close = one(p.section, "gp-note-close");
    const svg = close.createEl("svg", { cls: "svg-icon" });
    p.click(svg);
    expect(store.cardOpen).toBe(false);
  });
});

describe("focusText — the pencil reopened the card (0.7.3)", () => {
  it("puts the caret in the box of a card that shows", () => {
    const store = new FocusNoteStore(host().h);
    const p = mount(store);
    store.ended(target());
    store.closeCard();
    store.openCard();
    p.card.focusText();
    expect(stubFocus.el).toBe(p.textarea);
  });

  it("takes no focus for a card that does not show", () => {
    const store = new FocusNoteStore(host().h);
    const p = mount(store);
    store.ended(target());
    store.closeCard();
    p.card.focusText();
    expect(stubFocus.el).toBeNull();
    enabled = false;
    store.openCard();
    p.card.focusText();
    expect(stubFocus.el).toBeNull();
  });
});

describe("focusText in the panel's note slot: review round 1 (0.7.3)", () => {
  /** A slot whose moves are instant: show and hide land at once. */
  const instantSlot = () =>
    ({ add: () => undefined, instant: () => true, settle: () => undefined }) as never;
  function slotted(store: FocusNoteStore) {
    const parent = stubEl("gp-controls");
    const card = new FocusNoteCard(parent as unknown as HTMLElement, store, {
      surface: "panel",
      app: quietApp() as never,
      moment,
      enabled: () => enabled,
      slot: instantSlot(),
    });
    card.load();
    return { card, textarea: one(parent.children[0], "gp-note-text") };
  }
  /** The card open in the store, its part still hidden in the slot. */
  function hiddenButWanted() {
    const store = new FocusNoteStore(host().h);
    const p = slotted(store);
    store.ended(target());
    enabled = false;
    store.openCard();
    p.card.sync();
    enabled = true;
    return { store, ...p };
  }

  it("focuses the box once the card has started to show", async () => {
    const { card, textarea } = hiddenButWanted();
    card.focusText();
    expect(stubFocus.el).toBeNull();
    await Promise.resolve();
    expect(stubFocus.el).toBe(textarea);
  });

  it("takes no focus when the card is hidden again first", async () => {
    const { card } = hiddenButWanted();
    card.focusText();
    // Its part in the slot hides again before the microtask runs.
    (card as unknown as { slotPart: { hide(): void } }).slotPart.hide();
    await Promise.resolve();
    expect(stubFocus.el).toBeNull();
  });
});

describe("when the panel shows the card", () => {
  it("shows it from a counted focus end until the next focus starts, while the setting is on", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    expect(c.shown()).toBe(false);
    store.ended(target());
    expect(c.shown()).toBe(true);
    // A pause, a break, a reload: the card stays. A focus start closes it.
    store.focusStarted(openFocus());
    expect(c.shown()).toBe(false);
  });

  it("hides with the setting and comes back with it, through sync()", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target());
    enabled = false;
    c.card.sync();
    expect(c.shown()).toBe(false);
    enabled = true;
    c.card.sync();
    expect(c.shown()).toBe(true);
  });

  it("is always shown in the dialog, for the store's session", () => {
    const store = new FocusNoteStore(host().h);
    store.ended(target());
    store.focusStarted(openFocus());
    enabled = false;
    const c = mount(store, "modal");
    expect(c.section.classes).toContain("gp-note-in-modal");
    expect(c.shown()).toBe(true);
  });

  it("shows the hint and no form when the session was not logged (no folder)", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target({ logged: "none", path: null }));
    expect(one(c.section, "gp-note-form").classes).toContain("gp-hidden");
    expect(one(c.section, "gp-note-empty").classes).not.toContain("gp-hidden");
    store.ended(target({ sessionId: "s000000002" }));
    expect(one(c.section, "gp-note-form").classes).not.toContain("gp-hidden");
    expect(one(c.section, "gp-note-empty").classes).toContain("gp-hidden");
  });
});

describe("the card's states", () => {
  it("A — fresh: both buttons inactive, the session line and the open question", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target());
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.clear.attrs["aria-disabled"]).toBe("true");
    expect(c.section.classes).not.toContain("can-save");
    expect(c.status()).toBe("");
    expect(c.statusIcon().classes).toContain("gp-hidden");
    expect(c.textarea.attrs.placeholder).toBe(FOCUS_NOTE_PROMPTS.none);
    const line = `${moment(at(10, 0)).format("LT")}–${moment(at(10, 25)).format("LT")} · Write docs`;
    expect(c.session().text).toBe(line);
    expect(c.session().attrs.title).toBe(line);
  });

  it("E/F — a face pressed, the box empty: Save active, Clear not; pressed again, off", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target());
    c.click(c.face("frown"));
    expect(c.pressed()).toEqual(["frown"]);
    expect(c.textarea.attrs.placeholder).toBe(FOCUS_NOTE_PROMPTS.frown);
    expect(c.save.attrs["aria-disabled"]).toBe("false");
    expect(c.section.classes).toContain("can-save");
    expect(c.clear.attrs["aria-disabled"]).toBe("true");
    expect(c.status()).toBe("Not saved");
    // At most one: another face moves the press.
    c.click(c.face("smile"));
    expect(c.pressed()).toEqual(["smile"]);
    c.click(c.face("smile"));
    expect(c.pressed()).toEqual([]);
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.section.classes).not.toContain("can-save");
  });

  it("B — face and words typed: Save and Clear active, the store's draft is the card's", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target());
    c.click(c.face("meh"));
    c.type("stuck on the second paragraph");
    expect(store.draft).toEqual({ face: "meh", text: "stuck on the second paragraph" });
    expect(c.save.attrs["aria-disabled"]).toBe("false");
    expect(c.clear.attrs["aria-disabled"]).toBe("false");
    expect(c.status()).toBe("Not saved");
  });

  it("G — saving: both inactive and no accent, focus left on Save; C — saved: Update, quiet", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.click(c.face("smile"));
    c.type("went fine");
    c.save.focus();
    c.click(c.save);
    expect(hs.writes).toEqual([{ target: target(), note: { face: "smile", text: "went fine" } }]);
    expect(c.status()).toBe("Saving…");
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.clear.attrs["aria-disabled"]).toBe("true");
    expect(c.section.classes).not.toContain("can-save");
    await hs.settle("saved");
    expect(c.save.text).toBe("Update");
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.clear.attrs["aria-disabled"]).toBe("false");
    expect(c.status()).toBe(`Saved ${moment(at(10, 27)).format("LT")}`);
    expect(c.statusIcon().classes).not.toContain("gp-hidden");
    // Inactive by aria-disabled, never disabled: focus stays where it was.
    expect(stubFocus.el).toBe(c.save);
    expect(stubFocus.dropped).toBe(0);
    expect(c.save.attrs.disabled).toBeUndefined();
  });

  it("H — saved, then emptied: dirty but Save inactive (both empty never saves), Clear active", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.type("went fine");
    c.click(c.save);
    await hs.settle("saved");
    c.type("");
    expect(c.status()).toBe("Not saved");
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.section.classes).not.toContain("can-save");
    expect(c.clear.attrs["aria-disabled"]).toBe("false");
  });

  it("does nothing on an inactive Save", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.click(c.save);
    expect(hs.writes).toEqual([]);
  });
});

describe("Save with Mod+Enter (Ctrl on Windows and Linux, Cmd on macOS)", () => {
  const ctrl = { ctrlKey: true };
  const cmd = { metaKey: true };

  /** A card with a note typed, Save active. */
  function ready(surface: "panel" | "modal" = "panel") {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store, surface);
    store.ended(target());
    c.click(c.face("smile"));
    c.type("went fine");
    return { hs, store, c };
  }

  it("saves what a click on Save saves, and types no newline", () => {
    const { hs, c } = ready();
    expect(c.key(ctrl)).toBe(true);
    expect(hs.writes).toEqual([{ target: target(), note: { face: "smile", text: "went fine" } }]);
    expect(c.status()).toBe("Saving…");
  });

  it("cleans the words as the click does: a face typed as a word is the face", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.type("smile");
    c.key(ctrl);
    expect(hs.writes).toEqual([{ target: target(), note: { face: "smile", text: "" } }]);
  });

  it("is Cmd+Enter on macOS, and Ctrl+Enter there is not it", () => {
    Platform.isMacOS = true;
    const { hs, c } = ready();
    expect(c.key(ctrl)).toBe(false);
    expect(hs.writes).toEqual([]);
    expect(c.key({ ...cmd, ctrlKey: true })).toBe(false);
    expect(c.key({ ...cmd, shiftKey: true })).toBe(false);
    expect(hs.writes).toEqual([]);
    expect(c.key(cmd)).toBe(true);
    expect(hs.writes).toHaveLength(1);
  });

  it("is Ctrl+Enter elsewhere, and Meta+Enter (the Windows key) there is not it", () => {
    const { hs, c } = ready();
    expect(c.key(cmd)).toBe(false);
    expect(hs.writes).toEqual([]);
  });

  it("leaves Enter, Shift+Enter and the other chords to the box: new lines, no save", () => {
    const { hs, c } = ready();
    for (const init of [
      {},
      { shiftKey: true },
      { ...ctrl, shiftKey: true },
      { ...ctrl, altKey: true },
      { ...ctrl, metaKey: true },
      { ...ctrl, key: "s" },
    ]) {
      expect(c.key(init), JSON.stringify(init)).toBe(false);
    }
    expect(hs.writes).toEqual([]);
  });

  it("does nothing a click could not: no write while Save is inactive, nor while saving", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    // Fresh and empty: Save is inactive. The chord still types no newline.
    expect(c.key(ctrl)).toBe(true);
    expect(hs.writes).toEqual([]);
    c.type("went fine");
    c.key(ctrl);
    expect(hs.writes).toHaveLength(1);
    // Saving: inactive again, so a second press writes nothing.
    c.key(ctrl);
    expect(hs.writes).toHaveLength(1);
    await hs.settle("saved");
    // Saved and unchanged: Update is inactive.
    c.key(ctrl);
    expect(hs.writes).toHaveLength(1);
    expect(c.save.text).toBe("Update");
  });

  it("does nothing with no session (the target is gone)", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    c.type("words with nowhere to go");
    c.key(ctrl);
    expect(hs.writes).toEqual([]);
  });

  it("keeps the Enter of a composing input method: no save, nothing prevented", () => {
    const { hs, c } = ready();
    expect(c.key({ ...ctrl, isComposing: true })).toBe(false);
    // WebKit's commit Enter: isComposing false, keyCode 229.
    expect(c.key({ ...ctrl, keyCode: 229 })).toBe(false);
    expect(hs.writes).toEqual([]);
  });

  it("saves once for a held chord: a repeat types no newline and writes nothing", () => {
    const { hs, c } = ready();
    expect(c.key({ ...ctrl, repeat: true })).toBe(true);
    expect(hs.writes).toEqual([]);
  });

  it("works in the dialog too", () => {
    const { hs, c } = ready("modal");
    expect(c.key(ctrl)).toBe(true);
    expect(hs.writes).toHaveLength(1);
  });

  it("isSaveShortcut reads Obsidian's Mod from Platform.isMacOS", () => {
    const e = (init: Partial<KeyboardEvent>) =>
      isSaveShortcut({
        key: "Enter",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        ...init,
      });
    expect([e(ctrl), e(cmd)]).toEqual([true, false]);
    Platform.isMacOS = true;
    expect([e(ctrl), e(cmd)]).toEqual([false, true]);
  });
});

describe("the shortcut is named without taking Save's name", () => {
  it("puts it in Save's title, following the label, and in the box's aria-keyshortcuts", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    expect(c.save.attrs.title).toBe("Save (Ctrl+Enter)");
    expect(c.textarea.attrs["aria-keyshortcuts"]).toBe("Control+Enter");
    c.type("went fine");
    c.click(c.save);
    await hs.settle("saved");
    expect(c.save.attrs.title).toBe("Update (Ctrl+Enter)");
    // The button's name stays its text: no aria-label, no tooltip.
    expect(c.save.attrs["aria-label"]).toBeUndefined();
    expect(c.save.text).toBe("Update");
  });

  it("says ⌘ Enter on macOS", () => {
    Platform.isMacOS = true;
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target());
    expect(c.save.attrs.title).toBe("Save (⌘ Enter)");
    expect(c.textarea.attrs["aria-keyshortcuts"]).toBe("Meta+Enter");
  });
});

/**
 * Obsidian's keymap, as far as a key in the box is concerned (app.js 1.15.0,
 * Keymap.onKeyEvent and Scope.handleKey): the top scope's keys in order, a
 * match ends the walk — returning what its handler returned when the key or
 * the modifiers are set, as every handler here has — else the parent. False
 * means preventDefault and stopPropagation: the box never sees the key.
 */
function keymapWalk(scope: Scope | undefined, modifiers: string, key: string): unknown {
  for (; scope; scope = scope.parent) {
    for (const k of scope.keys) {
      const mods = k.modifiers === null ? null : k.modifiers.join(",");
      if (mods !== null && mods !== modifiers) continue;
      if (k.key !== null && k.key !== key) continue;
      const result = k.func({} as never, {} as never);
      if (result !== undefined || k.key !== null || k.modifiers !== null) return result;
    }
  }
  return undefined;
}

describe("in the timer panel, the box shields Mod+Enter from Obsidian's hotkeys", () => {
  function app() {
    const appScope = new Scope();
    // The HotkeyManager's catch-all: Mod+Enter is "Open link under cursor in
    // new tab" by default, and a command that ran answers false.
    const ran: string[] = [];
    appScope.register(null, null, () => {
      ran.push("editor:open-link-in-new-leaf");
      return false;
    });
    const stack: Scope[] = [];
    const keymap = {
      pushScope: (s: Scope) => {
        if (stack[stack.length - 1] !== s) stack.push(s);
      },
      popScope: (s: Scope) => {
        const at = stack.lastIndexOf(s);
        if (at !== -1) stack.splice(at, 1);
      },
    };
    const top = () => stack[stack.length - 1] ?? appScope;
    return { scope: appScope, keymap, stack, ran, top };
  }

  it("pushes a scope on focus that lets Mod+Enter through to the box, and only that", () => {
    const a = app();
    const c = mount(new FocusNoteStore(host().h), "panel", a);
    // Without it, the hotkey takes the key: the box would never see it.
    expect(keymapWalk(a.top(), "Mod", "Enter")).toBe(false);
    a.ran.length = 0;

    c.fire("focus");
    expect(a.stack).toHaveLength(1);
    const shield = a.stack[0];
    expect(shield.parent).toBe(a.scope);
    expect(shield.keys.map((k) => [k.modifiers, k.key])).toEqual([[["Mod"], "Enter"]]);
    // Mod+Enter: no hotkey runs, nothing is prevented.
    expect(keymapWalk(a.top(), "Mod", "Enter")).not.toBe(false);
    expect(a.ran).toEqual([]);
    // Any other key still reaches the hotkeys.
    expect(keymapWalk(a.top(), "Mod", "s")).toBe(false);
    expect(keymapWalk(a.top(), "Mod,Shift", "Enter")).toBe(false);
    expect(a.ran).toHaveLength(2);
  });

  it("takes it off on blur, and at unload while the box still has the caret", () => {
    const a = app();
    const c = mount(new FocusNoteStore(host().h), "panel", a);
    c.fire("focus");
    c.fire("blur");
    expect(a.stack).toEqual([]);
    c.fire("focus");
    c.card.unload();
    expect(a.stack).toEqual([]);
    expect(c.textarea.listeners.focus ?? []).toEqual([]);
    expect(c.textarea.listeners.blur ?? []).toEqual([]);
    expect(c.textarea.listeners.keydown ?? []).toEqual([]);
  });

  it("takes it off when the card hides with the caret still in the box, blur or no blur", () => {
    const a = app();
    const store = new FocusNoteStore(host().h);
    const c = mount(store, "panel", a);
    store.ended(target());
    expect(c.shown()).toBe(true);
    c.fire("focus");
    expect(a.stack).toHaveLength(1);
    // The next focus starts on its own while the user types: the card hides,
    // and a browser may drop the caret without a blur event.
    store.focusStarted(openFocus());
    expect(c.shown()).toBe(false);
    expect(a.stack).toEqual([]);
    expect(keymapWalk(a.top(), "Mod", "Enter")).toBe(false);
  });

  it("is not used in the dialog: a Modal's own scope already runs no hotkey, and keeps Escape", () => {
    const a = app();
    const c = mount(new FocusNoteStore(host().h), "modal", a);
    expect(c.textarea.listeners.focus ?? []).toEqual([]);
    c.fire("focus");
    expect(a.stack).toEqual([]);
  });
});

describe("a save re-seeds every card from what the line stores", () => {
  it("shows a face typed as words pressed, and the box cleaned", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.type("smile");
    c.click(c.save);
    expect(hs.writes[0].note).toEqual({ face: "smile", text: "" });
    await hs.settle("saved");
    expect(c.pressed()).toEqual(["smile"]);
    expect(c.textarea.value).toBe("");
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.status()).toMatch(/^Saved /);
  });

  it("re-seeds a second card even while its box has the caret", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const a = mount(store);
    const b = mount(store);
    store.ended(target());
    a.type("one\ntwo  [x]");
    // The other panel's box holds the same words, and the caret.
    expect(b.textarea.value).toBe("one\ntwo  [x]");
    b.textarea.focus();
    a.click(a.save);
    await hs.settle("saved");
    expect(a.textarea.value).toBe("one / two (x)");
    expect(b.textarea.value).toBe("one / two (x)");
  });

  it("spares words typed during the save: they stay, and the card is dirty again", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.type("first");
    c.click(c.save);
    c.textarea.focus();
    c.type("first and more");
    await hs.settle("saved");
    expect(c.textarea.value).toBe("first and more");
    expect(c.status()).toBe("Not saved");
    expect(c.save.attrs["aria-disabled"]).toBe("false");
  });

  it("leaves a box with the caret alone on an ordinary change, and re-seeds one without", () => {
    const store = new FocusNoteStore(host().h);
    const a = mount(store);
    const b = mount(store);
    store.ended(target());
    b.textarea.focus();
    b.textarea.value = "half a wor";
    a.type("typed in a");
    expect(b.textarea.value).toBe("half a wor");
    // The caret gone, the next change reaches it.
    stubFocus.el = null;
    a.type("typed in a again");
    expect(b.textarea.value).toBe("typed in a again");
  });
});

describe("Clear", () => {
  it("with nothing saved, empties the card at once: no question, no write", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.click(c.face("meh"));
    c.type("not worth keeping");
    c.click(c.clear);
    expect(Modal.opened).toBeNull();
    expect(hs.writes).toEqual([]);
    expect(c.textarea.value).toBe("");
    expect(c.pressed()).toEqual([]);
    expect(c.clear.attrs["aria-disabled"]).toBe("true");
  });

  it("with a saved note, asks first; Cancel writes nothing, Clear takes the note off", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.click(c.face("meh"));
    c.type("stuck");
    c.click(c.save);
    await hs.settle("saved");

    const answer = async (button: 0 | 1) => {
      c.click(c.clear);
      const modal = Modal.opened as unknown as {
        titleEl: StubEl;
        contentEl: { settings: { components: { click?: () => void; destructive: boolean }[] }[] };
        close(): void;
      };
      expect(modal.titleEl.text).toBe(CLEAR_NOTE_TITLE);
      const buttons = modal.contentEl.settings[0].components;
      expect(buttons[1].destructive).toBe(true);
      buttons[button].click?.();
      await flush();
    };

    await answer(0);
    expect(hs.writes).toHaveLength(1);
    expect(c.pressed()).toEqual(["meh"]);

    await answer(1);
    expect(hs.writes[1]).toEqual({ target: target(), note: null });
    await hs.settle("saved");
    expect(c.pressed()).toEqual([]);
    expect(c.textarea.value).toBe("");
    expect(c.status()).toBe("");
    expect(c.save.text).toBe("Save");
  });

  it("writes nothing when the next session ended while the question was open", async () => {
    // The answer was about the note the card showed when it asked; the card
    // now shows another session, so no line is touched.
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.type("stuck");
    c.click(c.save);
    await hs.settle("saved");
    c.click(c.clear);
    const modal = Modal.opened as unknown as {
      contentEl: { settings: { components: { click?: () => void }[] }[] };
    };
    store.ended(target({ sessionId: "s000000002" }));
    modal.contentEl.settings[0].components[1].click?.();
    await flush();
    expect(hs.writes).toHaveLength(1);
    expect(store.target?.sessionId).toBe("s000000002");
  });
});

describe("the card's sync", () => {
  it("touches the DOM only when what it shows has moved (the 50ms tick calls it)", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target());
    c.type("words");
    const status = one(c.section, "gp-note-status-text");
    status.setText("scribbled over");
    for (let i = 0; i < 3; i++) c.card.sync();
    expect(status.text).toBe("scribbled over");
    c.type("words and more");
    expect(status.text).toBe("Not saved");
  });

  it("takes its store listener and its DOM listeners with it when unloaded", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    c.card.unload();
    store.ended(target());
    expect(c.shown()).toBe(false);
    expect(c.section.listeners.click ?? []).toEqual([]);
    expect(c.textarea.listeners.input ?? []).toEqual([]);
  });
});

describe("during a focus (0.7.5)", () => {
  const RUN = "s000000009";
  /** The focus that ends: the target the log manager hands `ended`. */
  const runTarget = (overrides: Partial<FocusNoteTarget> = {}): FocusNoteTarget =>
    target({ sessionId: RUN, startMs: at(10, 35), endMs: at(11, 0), ...overrides });
  const status = (c: ReturnType<typeof mount>) => one(c.section, "gp-note-status");
  // No Notice during a focus (section 4): every test here, pencil to end,
  // must leave the store's notices empty.
  afterEach(() => {
    expect(noticesSeen).toEqual([]);
  });

  it("the pencil opens the running focus's box, never the last session's card", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.ended(target());
    c.type("about the last session");
    store.focusStarted(openFocus());
    // A start closes the session's card, and opens nothing by itself.
    expect(c.shown()).toBe(false);
    store.openCard();
    expect(c.shown()).toBe(true);
    expect(c.session().text).toBe(`This focus · from ${moment(at(10, 35)).format("LT")}`);
    // The box is the focus's own, empty: the session's words went to its line.
    expect(c.textarea.value).toBe("");
    expect(store.cardOpen).toBe(false);
    // The focus writes no line: the box closes with it, and the session's
    // card does not come back on its own.
    store.focusClosed(RUN);
    expect(c.shown()).toBe(false);
    expect(store.cardOpen).toBe(false);
  });

  it("fresh: nothing to save or clear, no status, no ✓; typed: kept for the end, still no ✓", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.focusStarted(openFocus());
    store.openCard();
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.clear.attrs["aria-disabled"]).toBe("true");
    expect(c.status()).toBe("");
    expect(status(c).attrs.title).toBeUndefined();
    expect(c.statusIcon().classes).toContain("gp-hidden");

    c.click(c.face("meh"));
    c.type("refs are a mess");
    expect(c.status()).toBe("Kept for the end");
    expect(status(c).attrs.title).toBe("Saved when this focus ends");
    expect(c.statusIcon().classes).toContain("gp-hidden");
    expect(c.save.attrs["aria-disabled"]).toBe("false");
    expect(c.clear.attrs["aria-disabled"]).toBe("false");
    expect(c.save.text).toBe("Save");
    expect(hs.writes).toEqual([]);
  });

  it("Save and Mod+Enter keep the words for the end: no write, Update, still no ✓", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.focusStarted(openFocus());
    store.openCard();
    c.type("one  [x]");
    c.click(c.save);
    expect(hs.writes).toEqual([]);
    // Cleaned as the line will store it, and the box re-seeded.
    expect(store.saved).toMatchObject({ face: null, text: "one (x)" });
    expect(c.textarea.value).toBe("one (x)");
    expect(c.save.text).toBe("Update");
    expect(c.save.attrs["aria-disabled"]).toBe("true");
    expect(c.status()).toBe("Kept for the end");
    expect(c.statusIcon().classes).toContain("gp-hidden");

    c.type("one (x) and two");
    expect(c.key({ ctrlKey: true })).toBe(true);
    expect(hs.writes).toEqual([]);
    expect(store.saved).toMatchObject({ text: "one (x) and two" });
    expect(c.save.attrs["aria-disabled"]).toBe("true");
  });

  it("Clear empties the box at once, a Saved note too: no question, no write", () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.focusStarted(openFocus());
    store.openCard();
    c.click(c.face("smile"));
    c.type("going well");
    c.click(c.save);
    c.click(c.clear);
    expect(Modal.opened).toBeNull();
    expect(hs.writes).toEqual([]);
    expect(store.saved).toBeNull();
    expect(store.draft).toEqual({ face: null, text: "" });
    expect(c.textarea.value).toBe("");
    expect(c.pressed()).toEqual([]);
    expect(c.status()).toBe("");
  });

  it("shows the hint, not the form, for a focus with no log folder", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.focusStarted({ ...openFocus(), logs: false });
    store.openCard();
    expect(c.shown()).toBe(true);
    expect(one(c.section, "gp-note-form").classes).toContain("gp-hidden");
    expect(one(c.section, "gp-note-empty").classes).not.toContain("gp-hidden");
  });

  it("waits for its line without the ✓, and draws it only once the note is in the log", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.focusStarted(openFocus());
    store.openCard();
    c.type("queued words");
    store.ended(runTarget({ logged: "queued" }));
    expect(hs.writes).toEqual([
      { target: runTarget({ logged: "queued" }), note: { face: null, text: "queued words" } },
    ]);
    expect(c.status()).toBe("Saving…");
    expect(c.statusIcon().classes).toContain("gp-hidden");
    await hs.settle("waiting");
    expect(c.status()).toBe("Waiting for its line");
    expect(status(c).attrs.title).toBe("Saved when its line is in the log");
    expect(c.statusIcon().classes).toContain("gp-hidden");
    store.linesWritten([RUN]);
    await hs.settle("saved");
    expect(c.status()).toMatch(/^Saved /);
    expect(status(c).attrs.title).toBe(c.status());
    expect(c.statusIcon().classes).not.toContain("gp-hidden");
  });

  it("asks nothing and writes nothing for a Clear answered after a focus started", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store, "modal");
    store.ended(target());
    c.type("stuck");
    c.click(c.save);
    await hs.settle("saved");
    c.click(c.clear);
    const modal = Modal.opened as unknown as {
      contentEl: { settings: { components: { click?: () => void }[] }[] };
    };
    store.focusStarted(openFocus());
    modal.contentEl.settings[0].components[1].click?.();
    await flush();
    expect(hs.writes).toHaveLength(1);
    expect(store.target?.sessionId).toBe(ID);
  });

  it("the dialog shows the running focus's box even with no session logged before", () => {
    const store = new FocusNoteStore(host().h);
    store.focusStarted(openFocus());
    enabled = false;
    const c = mount(store, "modal");
    expect(store.target).toBeNull();
    expect(c.shown()).toBe(true);
    expect(c.session().text).toBe(`This focus · from ${moment(at(10, 35)).format("LT")}`);
    c.type("first ever");
    c.click(c.save);
    expect(store.saved).toMatchObject({ text: "first ever" });
    c.click(c.clear);
    expect(store.draft).toEqual({ face: null, text: "" });
    // The focus writes no line: nothing left to show.
    store.focusClosed(RUN);
    expect(c.shown()).toBe(false);
  });

  it("the dialog follows the subject across a focus start and its end (Q7)", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    store.ended(target());
    store.focusStarted(openFocus());
    store.focusClosed(RUN);
    const c = mount(store, "modal");
    // No focus: the last session's card.
    expect(c.session().text).toContain("Write docs");
    c.type("half a thought");
    store.focusStarted(openFocus());
    // The new focus's box; the session's words written to its own line.
    expect(c.shown()).toBe(true);
    expect(c.session().text).toBe(`This focus · from ${moment(at(10, 35)).format("LT")}`);
    expect(c.textarea.value).toBe("");
    expect(hs.writes).toEqual([{ target: target(), note: { face: null, text: "half a thought" } }]);
    await hs.settle("saved");
    c.type("during the focus");
    store.ended(runTarget());
    // The focus's own card now, its words being written.
    expect(c.session().text).toContain("Write docs");
    expect(c.session().text).toContain(moment(at(11, 0)).format("LT"));
    expect(c.textarea.value).toBe("during the focus");
    expect(hs.writes[1]).toEqual({
      target: runTarget(),
      note: { face: null, text: "during the focus" },
    });
    await hs.settle("saved");
    expect(c.status()).toMatch(/^Saved /);
    expect(c.statusIcon().classes).not.toContain("gp-hidden");
  });

  it("repaints when only the subject moves: a focus closing, the next one starting, its folder", () => {
    const store = new FocusNoteStore(host().h);
    store.ended(target());
    store.focusStarted(openFocus());
    const c = mount(store, "modal");
    const line = (ms: number) => `This focus · from ${moment(ms).format("LT")}`;
    expect(c.session().text).toBe(line(at(10, 35)));
    // Empty boxes on both sides: only the subject differs.
    store.focusClosed(RUN);
    expect(c.session().text).toContain("Write docs");
    store.focusStarted({ sessionId: "s00000000a", startMs: at(10, 40), logs: true });
    expect(c.session().text).toBe(line(at(10, 40)));
    store.focusClosed("s00000000a");
    store.focusStarted({ sessionId: "s00000000b", startMs: at(10, 45), logs: true });
    store.focusClosed("s00000000b");
    store.focusStarted({ sessionId: "s00000000c", startMs: at(10, 45), logs: false });
    expect(one(c.section, "gp-note-empty").classes).not.toContain("gp-hidden");
  });

  it("repaints when only the owed note moves: a waiting note taken back by a Fix", async () => {
    const hs = host();
    const store = new FocusNoteStore(hs.h);
    const c = mount(store);
    store.focusStarted(openFocus());
    store.openCard();
    c.type("queued words");
    store.ended(runTarget({ logged: "queued" }));
    await hs.settle("waiting");
    expect(c.status()).toBe("Waiting for its line");
    // Review or Fix decided the line has no note: nothing is owed now.
    store.lineEdited(RUN, null);
    expect(c.status()).toBe("Not saved");
  });

  it("touches no DOM across a running focus's ticks: nothing in the key moves with the clock", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(at(10, 36));
      const store = new FocusNoteStore(host().h);
      const c = mount(store);
      store.focusStarted(openFocus());
      store.openCard();
      c.type("words");
      const text = one(c.section, "gp-note-status-text");
      text.setText("scribbled over");
      c.session().setText("scribbled too");
      for (let i = 0; i < 50; i++) {
        vi.setSystemTime(at(10, 36) + i * 50);
        c.card.sync();
      }
      vi.setSystemTime(at(11, 30));
      c.card.sync();
      expect(text.text).toBe("scribbled over");
      expect(c.session().text).toBe("scribbled too");
      // What it shows moved: painted again.
      c.type("words and more");
      expect(text.text).toBe("Kept for the end");
    } finally {
      vi.useRealTimers();
    }
  });

  it("never takes focus on its own, at a start, an end or a re-seed", () => {
    const store = new FocusNoteStore(host().h);
    const c = mount(store);
    store.ended(target());
    store.focusStarted(openFocus());
    store.openCard();
    c.type("x");
    store.ended(runTarget());
    store.focusStarted({ ...openFocus(), sessionId: "s00000000a" });
    expect(stubFocus.el).toBeNull();
    // Only the pencil's focusText does.
    store.openCard();
    c.card.focusText();
    expect(stubFocus.el).toBe(c.textarea);
  });
});

describe("the note slot at a time-up end (0.7.5): no new motion at the zero crossing", () => {
  /** A slot armed for motion, and the card's section able to animate. */
  function slotted(store: FocusNoteStore) {
    const group = new SlotGroup({
      reduceMotion: () => false,
      measure: () => ({
        height: 120,
        marginTop: 0,
        marginBottom: 0,
        paddingTop: 12,
        paddingBottom: 12,
        borderTop: 1,
        borderBottom: 1,
        opacity: 1,
      }),
      rowGap: () => 12,
    });
    const parent = stubEl("gp-controls");
    const card = new FocusNoteCard(parent as unknown as HTMLElement, store, {
      surface: "panel",
      app: quietApp() as never,
      moment,
      enabled: () => enabled,
      slot: group,
    });
    card.load();
    group.arm();
    const section = parent.children[0];
    const moves: { keyframes: Keyframe[]; duration: number; land(): Promise<void> }[] = [];
    (section as unknown as { animate: unknown }).animate = (
      keyframes: Keyframe[],
      options: { duration: number }
    ) => {
      let land: () => void = () => undefined;
      const finished = new Promise<void>((resolve) => (land = resolve));
      moves.push({
        keyframes,
        duration: options.duration,
        land: async () => {
          land();
          await flush();
        },
      });
      return { finished, cancel: () => undefined };
    };
    return { section, moves, shown: () => !section.classes.includes("gp-hidden") };
  }
  const RUN = "s000000009";
  const runTarget = () => target({ sessionId: RUN, startMs: at(10, 35), endMs: at(11, 0) });

  it("the box open at the end: the card stays as it is, no fold and no unfold", async () => {
    const store = new FocusNoteStore(host().h);
    const p = slotted(store);
    store.focusStarted(openFocus());
    store.openCard();
    expect(p.moves).toHaveLength(1);
    await p.moves[0].land();
    store.setDraft("smile", "went well");
    store.ended(runTarget());
    expect(store.cardShown).toBe(true);
    expect(p.shown()).toBe(true);
    expect(p.moves).toHaveLength(1);
  });

  it("the box closed at the end: the card unfolds exactly as 0.7.4's does", async () => {
    const old = new FocusNoteStore(host().h);
    const before = slotted(old);
    old.ended(runTarget());

    const store = new FocusNoteStore(host().h);
    const now = slotted(store);
    store.focusStarted(openFocus());
    store.setDraft("meh", "kept, box closed");
    expect(now.moves).toHaveLength(0);
    store.ended(runTarget());
    expect(now.moves).toHaveLength(1);
    expect(before.moves).toHaveLength(1);
    expect(now.moves[0].keyframes).toEqual(before.moves[0].keyframes);
    expect(now.moves[0].duration).toBe(before.moves[0].duration);
  });
});

describe("FocusNoteModal", () => {
  it("builds the card in the dialog on open, and unloads it on close", () => {
    const store = new FocusNoteStore(host().h);
    store.ended(target());
    const modal = new FocusNoteModal({} as never, store);
    modal.open();
    // The modal's content records every element made in it (the mock's
    // ModalContent), the section among them.
    const made = (modal.contentEl as unknown as { elements: StubEl[] }).elements;
    const sections = made.filter((e) => e.classes.includes("gp-note"));
    expect(sections).toHaveLength(1);
    const section = sections[0];
    expect(section.classes).toEqual(["gp-note", "gp-note-in-modal"]);
    expect((modal.modalEl as unknown as StubEl).classes).toContain("gp-note-modal");
    expect(section.listeners.click).toHaveLength(1);
    modal.close();
    expect(section.listeners.click).toEqual([]);
    // No listener left on the store for the dialog's card.
    expect((store as unknown as { listeners: Set<unknown> }).listeners.size).toBe(0);
  });

  it("closes itself when its subject goes: a first focus that writes no line (review round 1)", async () => {
    const store = new FocusNoteStore(host().h);
    store.focusStarted(openFocus());
    const closed = vi.fn();
    const modal = new FocusNoteModal({} as never, store, undefined, closed);
    modal.open();
    expect(closed).not.toHaveBeenCalled();
    store.focusClosed(openFocus().sessionId);
    // Review round 2: once the current call stack is done, so a subject that
    // comes back in the same call (a Reset) keeps the dialog.
    await Promise.resolve();
    expect(closed).toHaveBeenCalledTimes(1);
    expect((store as unknown as { listeners: Set<unknown> }).listeners.size).toBe(0);
    // A later change reaches no card and closes nothing twice.
    store.focusStarted(openFocus());
    await Promise.resolve();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("stays open through a Reset with no earlier session: the next focus is its subject in the same call (review round 2)", async () => {
    const store = new FocusNoteStore(host().h);
    store.focusStarted(openFocus());
    const closed = vi.fn();
    const modal = new FocusNoteModal({} as never, store, undefined, closed);
    modal.open();
    store.setDraft("meh", "typing");
    // TimerEngine.reset(): discardSession, then startSession, in one call.
    store.focusClosed(openFocus().sessionId);
    store.focusStarted({ ...openFocus(), sessionId: "s00000000a" });
    await Promise.resolve();
    await Promise.resolve();
    expect(closed).not.toHaveBeenCalled();
    expect(store.subject).toBe("focus");
    expect(store.draft).toEqual({ face: "meh", text: "typing" });
    expect((store as unknown as { listeners: Set<unknown> }).listeners.size).toBe(1);
    modal.close();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("does not close after it was closed by hand while a close was due (review round 2)", async () => {
    const store = new FocusNoteStore(host().h);
    store.focusStarted(openFocus());
    const closed = vi.fn();
    const modal = new FocusNoteModal({} as never, store, undefined, closed);
    const close = vi.spyOn(modal, "close");
    modal.open();
    store.focusClosed(openFocus().sessionId);
    modal.close();
    await Promise.resolve();
    await Promise.resolve();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("the card's source", () => {
  const card = readFileSync(resolve(__dirname, "..", "focusNoteCard.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("goes inactive by aria-disabled only, never by disabling the button", () => {
    expect(card).not.toMatch(/\.disabled\s*=/);
    expect(card).not.toMatch(/setAttr(?:ibute)?\(\s*"disabled"/);
    expect(card).not.toMatch(/toggleAttribute\(\s*"disabled"/);
    expect(card).toContain('setAttr("aria-disabled", view.saveActive ? "false" : "true")');
    expect(card).toContain('setAttr("aria-disabled", view.clearActive ? "false" : "true")');
  });

  it("sets can-save from saveActive, never from dirty", () => {
    expect(card).toContain('this.sectionEl.toggleClass("can-save", view.saveActive);');
    expect(card).not.toContain("is-dirty");
  });

  it("re-seeds on a store change, forced when the change says so", () => {
    expect(card).toMatch(/this\.seed\(change\.reseed\);\s*this\.sync\(\);/);
  });

  it("never moves focus on its own: only focusText does, which the pencil calls", () => {
    expect(card.match(/\.focus\(/g)).toHaveLength(2);
    const focusText = callbackBody(card, "\n  focusText(): void {");
    expect(focusText.match(/\.focus\(/g)).toHaveLength(2);
  });
});

describe("the view holds one card", () => {
  const view = readFileSync(resolve(__dirname, "..", "GentlePomoView.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("adds it once, in onOpen, between the task list and the music rule", () => {
    const onOpen = callbackBody(view, "override onOpen(): Promise<void> {");
    expect(view.match(/new FocusNoteCard\(/g)).toHaveLength(1);
    const list = onOpen.indexOf('this.taskListContainer = controls.createDiv("gp-task-list"');
    const card = onOpen.indexOf("this.focusNoteCard = this.addChild(");
    const rule = onOpen.indexOf('this.musicDivider = controls.createDiv("gp-music-divider")');
    expect(list).toBeGreaterThan(-1);
    expect(card).toBeGreaterThan(list);
    expect(rule).toBeGreaterThan(card);
    expect(onOpen.slice(card, rule)).toMatch(
      /new FocusNoteCard\(controls, this\.plugin\.focusNotes,/
    );
    expect(onOpen.slice(card, rule)).toContain('surface: "panel"');
    expect(onOpen.slice(card, rule)).toContain(
      "enabled: () => this.plugin.settings.focusNoteEnabled"
    );
    // A reopened view unloads the card it had first, or that card's store
    // listener stays on for a section that is gone.
    const removed = onOpen.indexOf("if (this.focusNoteCard) this.removeChild(this.focusNoteCard);");
    expect(removed).toBeGreaterThan(list);
    expect(removed).toBeLessThan(card);
  });

  it("syncs it from applySettings, behind the card's key, and nowhere else", () => {
    expect(view.match(/focusNoteCard\?\.sync\(\)/g)).toHaveLength(1);
    const apply = callbackBody(view, "\n  applySettings() {");
    expect(apply).toContain("this.focusNoteCard?.sync();");
  });
});
