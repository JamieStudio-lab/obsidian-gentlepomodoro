import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DROPPED_NOTE_NOTICE,
  EARLIER_CLEAR_FAILED_NOTICE,
  EARLIER_NOTE_FAILED_NOTICE,
  EARLIER_NOTE_KEPT_NOTICE,
  FOCUS_NOTE_COMMAND_NAME,
  FOCUS_NOTE_EDIT_LABEL,
  FOCUS_NOTE_RUNNING_TITLE,
  FOCUS_SAVED_STATUS,
  FOCUS_SAVED_TITLE,
  FOCUS_SESSION_LINE,
  NOTE_WAITING_STATUS,
  NOTE_WAITING_TITLE,
  FOCUS_NOTE_HINT,
  FOCUS_NOTE_KEY,
  FOCUS_NOTE_PROMPTS,
  FocusNoteStore,
  NOTE_CLEAR_MESSAGES,
  NOTE_DRAFT_MAX,
  NOTE_WRITE_MESSAGES,
  cardView,
  chooseLastSession,
  noteFromInput,
  noteIsDirty,
  noteTime,
  readFocusNoteState,
  FOCUS_NOTE_CLOSE_LABEL,
  LAST_NOTE_EDIT_LABEL,
  LAST_NOTE_EMPTY_LABEL,
  LAST_NOTE_REVIEW_LABEL,
  type FileNoteLine,
  type FocusNoteHost,
  type FocusNoteTarget,
  type NoteWriteResult,
  type OpenFocus,
} from "../focusNote";
import { FocusNoteModal } from "../focusNoteCard";
import {
  NOTE_FACES,
  NOTE_TEXT_MAX,
  formatNoteValue,
  parseNoteValue,
  type FocusNote,
} from "../logLine";
import type { MomentFactory } from "../momentTypes";
import { memoryStorage } from "./memoryStorage";
import { callbackBody } from "./sourceText";

const moment = createRequire(import.meta.url)("moment") as MomentFactory;

const ID = "s000000001";
const OTHER = "s000000002";
const at = (h: number, m: number, day = 3) => new Date(2026, 10, day, h, m).getTime();

const target = (overrides: Partial<FocusNoteTarget> = {}): FocusNoteTarget => ({
  sessionId: ID,
  path: "Logs/2026-11-03-gentle-pomodoro-log.md",
  logged: "file",
  startMs: at(10, 0),
  endMs: at(10, 25),
  taskName: "Write docs #task/research/paper",
  ...overrides,
});

const EMPTY: FocusNote = { face: null, text: "" };

/** What the store has kept on this device, as a reload reads it. */
const stored = (storage: { load(key: string): unknown }) =>
  readFocusNoteState(storage.load(FOCUS_NOTE_KEY));
/** The parked notes as stored now (a reload would add a running focus's). */
const rawParked = (storage: { load(key: string): unknown }) =>
  (storage.load(FOCUS_NOTE_KEY) as { parked: unknown[] } | null)?.parked ?? [];

/** The focus that opens next: its own Session ID, after the target's end. */
const NEXT = "s000000009";
const open = (overrides: Partial<OpenFocus> = {}): OpenFocus => ({
  sessionId: NEXT,
  startMs: at(10, 35),
  logs: true,
  ...overrides,
});

describe("noteFromInput", () => {
  it("cleans the words as the line will store them, and says when the cap cut them", () => {
    expect(noteFromInput("meh", "stuck on\n[refs]")).toEqual({
      face: "meh",
      text: "stuck on / (refs)",
      cut: false,
    });
    const long = noteFromInput(null, "a".repeat(NOTE_TEXT_MAX + 1));
    expect(long.text).toBe("a".repeat(NOTE_TEXT_MAX));
    expect(long.cut).toBe(true);
    expect(noteFromInput(null, "a".repeat(NOTE_TEXT_MAX)).cut).toBe(false);
  });

  it("takes a face out of words typed without one", () => {
    expect(noteFromInput(null, "smile")).toEqual({ face: "smile", text: "", cut: false });
    expect(noteFromInput(null, "meh · went fine")).toEqual({
      face: "meh",
      text: "went fine",
      cut: false,
    });
    // Pressed, a face is the face, and words that start with one are words.
    expect(noteFromInput("frown", "smile · x")).toEqual({
      face: "frown",
      text: "smile · x",
      cut: false,
    });
    // Not a face unless the grammar says so.
    expect(noteFromInput(null, "Smile · x").face).toBeNull();
    expect(noteFromInput(null, "meh·x").face).toBeNull();
  });

  it("reads back from the line as it was made, whatever is typed (seeded fuzz)", () => {
    // mulberry32, as tests/logLine.test.ts: its low bits vary too.
    let seed = 7101;
    const next = (n: number) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) % n;
    };
    const pieces = [
      "[",
      "]",
      "[[",
      "]]",
      "|",
      "\\",
      "::",
      "#",
      "%%",
      "🍅",
      "☕",
      "\n",
      "\r\n",
      " ",
      "  ",
      "·",
      " · ",
      " ·",
      "· ",
      "meh",
      "smile",
      "frown",
      "Meh",
      "x",
      "🎧",
      "y".repeat(80),
    ];
    const faces = [...NOTE_FACES, null];
    for (let n = 0; n < 20_000; n++) {
      let text = "";
      const count = next(30);
      for (let i = 0; i < count; i++) text += pieces[next(pieces.length)];
      const face = faces[next(faces.length)];
      const note = noteFromInput(face, text);
      const value = formatNoteValue(note);
      const back = value === null ? null : parseNoteValue(value);
      const want =
        note.face === null && note.text === "" ? null : { face: note.face, text: note.text };
      if (JSON.stringify(back) !== JSON.stringify(want)) {
        expect({ face, text, back }).toEqual({ face, text, back: want });
      }
      // Made once, a note is made: a second Save of it is the same note.
      const again = noteFromInput(note.face, note.text);
      if (again.face !== note.face || again.text !== note.text || again.cut) {
        expect({ face, text, again }).toEqual({ face, text, again: { ...note, cut: false } });
      }
    }
  });
});

describe("cardView — the card's states (A–H of the design)", () => {
  const view = (
    state: Partial<{
      target: FocusNoteTarget;
      saved: { face: FocusNote["face"]; text: string; at: number | null } | null;
      draft: FocusNote;
      busy: boolean;
    }> = {}
  ) => cardView({ target: target(), saved: null, draft: EMPTY, busy: false, ...state }, moment);

  it("A — fresh: nothing to save or clear, and the open question", () => {
    expect(view()).toEqual({
      mode: "form",
      dirty: false,
      saveLabel: "Save",
      saveActive: false,
      clearActive: false,
      status: "",
      statusTitle: "",
      written: false,
      placeholder: FOCUS_NOTE_PROMPTS.none,
      sessionLine: `${moment(at(10, 0)).format("LT")}–${moment(at(10, 25)).format("LT")} · Write docs`,
    });
  });

  it("B — a face and words, not saved", () => {
    const v = view({ draft: { face: "meh", text: "stuck on refs" } });
    expect(v).toMatchObject({
      dirty: true,
      saveActive: true,
      clearActive: true,
      status: "Not saved",
      placeholder: FOCUS_NOTE_PROMPTS.meh,
    });
  });

  it("E/F — a face with an empty box saves, and Clear stays off (deselect the face instead)", () => {
    for (const face of NOTE_FACES) {
      const v = view({ draft: { face, text: "" } });
      expect(v.saveActive, face).toBe(true);
      expect(v.clearActive, face).toBe(false);
      expect(v.placeholder).toBe(FOCUS_NOTE_PROMPTS[face]);
    }
  });

  it("C — saved: Update, quiet, and the time it was saved in the app's format", () => {
    const saved = { face: "meh" as const, text: "stuck", at: at(10, 27) };
    const v = view({ saved, draft: { face: "meh", text: "stuck" } });
    expect(v).toMatchObject({
      dirty: false,
      saveLabel: "Update",
      saveActive: false,
      clearActive: true,
      status: `Saved ${moment(at(10, 27)).format("LT")}`,
    });
    // One time format for both lines.
    expect(v.status).toBe(`Saved ${noteTime(moment, at(10, 27))}`);
    // Read from the file, the note has no time.
    expect(view({ saved: { ...saved, at: null }, draft: saved }).status).toBe("Saved");
  });

  it("D — no log folder: the hint instead of the form", () => {
    expect(view({ target: target({ logged: "none", path: null }) }).mode).toBe("hint");
    expect(FOCUS_NOTE_HINT).toBe("Set a log folder to keep a short note after each focus session.");
    expect(view({ target: target({ logged: "queued" }) }).mode).toBe("form");
  });

  it("G — saving: dirty, yet neither Save nor Clear", () => {
    const v = view({ draft: { face: "smile", text: "x" }, busy: true });
    expect(v).toMatchObject({
      dirty: true,
      saveActive: false,
      clearActive: false,
      status: "Saving…",
    });
  });

  it("H — saved, then emptied: dirty, but both empty never saves", () => {
    const v = view({ saved: { face: "meh", text: "x", at: 1 }, draft: EMPTY });
    expect(v).toMatchObject({
      dirty: true,
      saveLabel: "Update",
      saveActive: false,
      clearActive: true,
      status: "Not saved",
    });
  });

  it("never saves both empty — words that clean to nothing included", () => {
    expect(view({ draft: { face: null, text: "  " } }).saveActive).toBe(false);
    expect(view({ draft: { face: null, text: "🍅☕" } }).saveActive).toBe(false);
  });

  it("is dirty when the cap cut the words, saved or not", () => {
    const long = "b".repeat(NOTE_TEXT_MAX + 3);
    const kept = { face: null, text: "b".repeat(NOTE_TEXT_MAX), at: 1 };
    expect(noteIsDirty({ face: null, text: long }, kept)).toBe(true);
    expect(view({ saved: kept, draft: { face: null, text: long } }).saveActive).toBe(true);
    expect(noteIsDirty({ face: null, text: kept.text }, kept)).toBe(false);
  });

  it("compares what the line would store, not what is typed", () => {
    const saved = { face: "smile" as const, text: "", at: 1 };
    expect(noteIsDirty({ face: null, text: "smile" }, saved)).toBe(false);
    expect(noteIsDirty({ face: "smile", text: " " }, saved)).toBe(false);
  });

  it("names the task as the task button does, and No Task as it is", () => {
    expect(view({ target: target({ taskName: "No Task" }) }).sessionLine).toMatch(/ · No Task$/);
  });
});

/** A host whose write waits for the test to settle it. */
function host(enabled = true) {
  const storage = memoryStorage();
  const notices: string[] = [];
  const writes: { target: FocusNoteTarget; note: FocusNote | null }[] = [];
  let settle: ((result: NoteWriteResult) => void) | null = null;
  let moved: ((path: string) => void) | null = null;
  const h: FocusNoteHost = {
    storage,
    enabled: () => enabled,
    write: (t, note, onMoved) => {
      writes.push({ target: t, note });
      moved = onMoved;
      return new Promise((resolveWrite) => {
        settle = resolveWrite;
      });
    },
    notice: (message) => {
      notices.push(message);
    },
    now: () => at(10, 30),
  };
  return {
    h,
    storage,
    notices,
    writes,
    /** Settle the write in flight, and let the store take the result. */
    async settle(result: NoteWriteResult) {
      expect(settle, "no write in flight").not.toBeNull();
      settle?.(result);
      settle = null;
      await Promise.resolve();
      await Promise.resolve();
    },
    move(path: string) {
      moved?.(path);
    },
  };
}

describe("FocusNoteStore.closeCard / openCard — the panel's ✕ and pencil (0.7.3)", () => {
  it("closes the card and keeps the session, the draft and the saved note", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("smile", "went well");
    void store.save(target(), { face: "smile", text: "went well" });
    await c.settle("saved");
    store.setDraft("smile", "went well, and more typed");
    const saved = store.saved;
    store.closeCard();
    expect(store.cardOpen).toBe(false);
    expect(store.target).toEqual(target());
    expect(store.draft).toEqual({ face: "smile", text: "went well, and more typed" });
    expect(store.saved).toEqual(saved);
    // Words not saved, and still nothing said: the pencil brings them back.
    expect(c.notices).toEqual([]);
  });

  it("is kept on this device, and tells the cards without a reseed", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    const changes: boolean[] = [];
    store.onChange((change) => changes.push(change.reseed));
    store.closeCard();
    expect(changes).toEqual([false]);
    expect(readFocusNoteState(c.storage.load(FOCUS_NOTE_KEY)).cardOpen).toBe(false);
    store.openCard();
    expect(changes).toEqual([false, false]);
    expect(readFocusNoteState(c.storage.load(FOCUS_NOTE_KEY)).cardOpen).toBe(true);
    // A reload shows what was left.
    expect(new FocusNoteStore(c.h).cardOpen).toBe(true);
  });

  it("does nothing when the card is closed already, or there is no session", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    const changes: boolean[] = [];
    store.onChange((change) => changes.push(change.reseed));
    store.closeCard();
    store.openCard();
    expect(store.cardOpen).toBe(false);
    expect(c.storage.load(FOCUS_NOTE_KEY)).toBeNull();
    expect(changes).toEqual([]);
    store.ended(target());
    store.closeCard();
    changes.length = 0;
    store.closeCard();
    expect(changes).toEqual([]);
    store.openCard();
    changes.length = 0;
    store.openCard();
    expect(changes).toEqual([]);
  });

  it("opens again on the draft as it was, which it never touches", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "half a thought");
    store.closeCard();
    store.openCard();
    expect(store.cardOpen).toBe(true);
    expect(store.draft).toEqual({ face: "meh", text: "half a thought" });
    expect(store.target).toEqual(target());
  });

  it("a close then a focus start says nothing, and writes the closed card's words (0.7.5)", async () => {
    // Reversed in 0.7.5 (the maintainer's call, 2026-12-09): the ✕-closed
    // card's unsaved words are written to their line at the next start,
    // silently — no longer kept as a draft to be dropped at the next end.
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft(null, "unsaved words");
    store.closeCard();
    store.focusStarted(open());
    expect(c.notices).toEqual([]);
    expect(c.writes).toEqual([{ target: target(), note: { face: null, text: "unsaved words" } }]);
    // The draft stays, and takes the note once it lands.
    expect(stored(c.storage).draft).toEqual({ face: null, text: "unsaved words" });
    await c.settle("saved");
    // The focus writes nothing (under a minute): the session is the subject again.
    store.focusClosed(NEXT);
    expect(store.draft).toEqual({ face: null, text: "unsaved words" });
    expect(store.saved).toMatchObject({ face: null, text: "unsaved words" });
    // Reopened and then a start: the words are in the log, so nothing more.
    store.openCard();
    store.focusStarted(open({ sessionId: "s00000000a" }));
    expect(c.notices).toEqual([]);
    expect(c.writes).toHaveLength(1);
  });

  it("an end still opens the card for the new session after a close", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.closeCard();
    store.ended(target({ sessionId: OTHER }));
    expect(store.cardOpen).toBe(true);
    expect(store.target?.sessionId).toBe(OTHER);
  });

  it("names its buttons and the row's label", () => {
    expect(FOCUS_NOTE_CLOSE_LABEL).toBe("Close");
    expect(LAST_NOTE_EDIT_LABEL).toBe("Note for the last session");
    expect(LAST_NOTE_REVIEW_LABEL).toBe("Review sessions");
    expect(LAST_NOTE_EMPTY_LABEL).toBe("Focus notes");
  });
});

describe("FocusNoteStore", () => {
  it("opens an empty card on a counted focus end, and keeps it until a focus starts", () => {
    const { h } = host();
    const store = new FocusNoteStore(h);
    expect(store.target).toBeNull();
    expect(store.cardOpen).toBe(false);
    store.ended(target());
    expect(store.target).toEqual(target());
    expect(store.cardOpen).toBe(true);
    expect(store.draft).toEqual(EMPTY);
    store.focusStarted(open());
    expect(store.cardOpen).toBe(false);
    // The target stays: the command still reaches it during the next focus.
    expect(store.target?.sessionId).toBe(ID);
  });

  it("a focus that writes nothing leaves the card closed and the target as it was", () => {
    // focusStarted, then a Stop under a minute: LogManager never calls ended.
    const { h } = host();
    const store = new FocusNoteStore(h);
    store.ended(target());
    store.focusStarted(open());
    expect(store.cardOpen).toBe(false);
    expect(store.target).toEqual(target());
  });

  it("writes a showing card's unsaved words to their line when a focus starts, quietly (0.7.5)", async () => {
    // Reversed in 0.7.5: no "isn't saved yet" Notice; one automatic write.
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "half a thought");
    store.focusStarted(open());
    expect(c.notices).toEqual([]);
    const note = { face: "meh" as const, text: "half a thought" };
    expect(c.writes).toEqual([{ target: target(), note }]);
    expect(note).toEqual(
      (({ face, text }) => ({ face, text }))(noteFromInput("meh", "half a thought"))
    );
    // The owed note holds it until it settles.
    expect(stored(c.storage).owed).toEqual([{ target: target(), note, waiting: false, tried: 0 }]);
    // The draft stays for the command (the session's, not the focus's box).
    expect(stored(c.storage).draft).toEqual(note);
    expect(store.draft).toEqual(EMPTY);
    // Owed, so clean: a second start writes nothing more and says nothing.
    store.focusStarted(open({ sessionId: "s00000000a" }));
    expect(c.writes).toHaveLength(1);
    await c.settle("saved");
    expect(stored(c.storage).owed).toEqual([]);
    expect(stored(c.storage).saved).toMatchObject(note);
    expect(stored(c.storage).draft).toEqual(note);
    expect(c.notices).toEqual([]);
  });

  it("says nothing of unsaved words when the card was not showing (the setting off)", () => {
    const c = host(false);
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft(null, "words");
    store.focusStarted(open());
    expect(c.notices).toEqual([]);
    expect(store.cardOpen).toBe(false);
    // The setting off writes nothing, and the draft stays.
    expect(c.writes).toEqual([]);
    expect(stored(c.storage).draft).toEqual({ face: null, text: "words" });
    expect(stored(c.storage).owed).toEqual([]);
  });

  it("with the setting off, an end opens no card and drops a draft quietly", () => {
    let enabled = true;
    const c = host();
    const h = { ...c.h, enabled: () => enabled };
    const store = new FocusNoteStore(h);
    store.ended(target());
    store.setDraft(null, "typed, then the setting turned off");
    enabled = false;
    store.focusStarted(open());
    store.ended(target({ sessionId: OTHER }));
    expect(c.notices).toEqual([]);
    expect(c.writes).toEqual([]);
    // The session is the target (the command, once on, finds it), but no card
    // waits to appear for it the moment the setting is turned back on.
    expect(store.target?.sessionId).toBe(OTHER);
    expect(store.cardOpen).toBe(false);
    enabled = true;
    expect(store.cardOpen).toBe(false);
  });

  it("says nothing when the words match what is saved", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("smile", "");
    const saving = store.save(target(), noteFromInput("smile", ""));
    await c.settle("saved");
    await saving;
    store.focusStarted(open());
    expect(c.notices).toEqual([]);
  });

  it("drops an unsaved draft when the next counted end replaces its session, and says so", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft(null, "never saved");
    store.ended(target({ sessionId: OTHER }));
    expect(c.notices).toEqual([DROPPED_NOTE_NOTICE]);
    expect(store.draft).toEqual(EMPTY);
    expect(store.saved).toBeNull();
    // A clean one goes quietly.
    store.ended(target({ sessionId: ID }));
    expect(c.notices).toHaveLength(1);
  });

  it("saves the note captured at the click, then re-seeds every card with it", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    const changes: boolean[] = [];
    store.onChange((change) => changes.push(change.reseed));
    store.ended(target());
    store.setDraft(null, "smile");
    const note = noteFromInput(store.draft.face, store.draft.text);
    const saving = store.save(target(), note);
    expect(store.busy).toBe(true);
    expect(store.view(moment)?.status).toBe("Saving…");
    await c.settle("saved");
    expect(await saving).toBe("saved");
    expect(c.writes).toEqual([{ target: target(), note: { face: "smile", text: "" } }]);
    // The face taken out of the words shows pressed, and nothing is dirty.
    expect(store.draft).toEqual({ face: "smile", text: "" });
    expect(store.saved).toEqual({ face: "smile", text: "", at: at(10, 30) });
    const v = store.view(moment);
    expect(v).toMatchObject({ dirty: false, saveLabel: "Update", saveActive: false });
    expect(changes[changes.length - 1]).toBe(true);
    expect(store.busy).toBe(false);
  });

  it("re-seeds an unchanged note too", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "x");
    const saving = store.save(target(), noteFromInput("meh", "x"));
    await c.settle("unchanged");
    expect(await saving).toBe("unchanged");
    expect(store.saved).toMatchObject({ face: "meh", text: "x" });
    expect(c.notices).toEqual([]);
  });

  it("after saving a cut note, shows what was kept and is no longer dirty", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft(null, "c".repeat(NOTE_TEXT_MAX + 10));
    expect(store.view(moment)?.saveActive).toBe(true);
    const saving = store.save(target(), noteFromInput(store.draft.face, store.draft.text));
    await c.settle("saved");
    await saving;
    expect(store.draft.text).toBe("c".repeat(NOTE_TEXT_MAX));
    expect(store.view(moment)?.dirty).toBe(false);
  });

  it("keeps words typed while the save ran: the card is dirty again", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "first");
    const saving = store.save(target(), noteFromInput("meh", "first"));
    store.setDraft("meh", "first and more");
    await c.settle("saved");
    await saving;
    expect(store.saved).toMatchObject({ face: "meh", text: "first" });
    expect(store.draft).toEqual({ face: "meh", text: "first and more" });
    expect(store.view(moment)?.status).toBe("Not saved");
  });

  it("never runs two writes at once", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    const first = store.save(target(), { face: "meh", text: "" });
    expect(await store.save(target(), { face: "smile", text: "" })).toBeNull();
    expect(await store.clear(target())).toBeNull();
    expect(c.writes).toHaveLength(1);
    await c.settle("saved");
    await first;
  });

  it("applies a result only to its own session", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    const saving = store.save(target(), { face: "meh", text: "old" });
    // The next focus ended while the write ran.
    store.ended(target({ sessionId: OTHER }));
    await c.settle("saved");
    expect(await saving).toBe("saved");
    expect(store.target?.sessionId).toBe(OTHER);
    expect(store.saved).toBeNull();
    expect(store.draft).toEqual(EMPTY);
    // Nor its refusals: the card has moved on, so the words are owed to their
    // own session (0.7.5, check after review round 2; 0.7.4 lost them) and
    // the Notice says the session before's note is kept.
    const second = store.save(target({ sessionId: OTHER }), { face: "meh", text: "" });
    store.ended(target());
    await c.settle("waiting");
    await second;
    expect(c.notices).toEqual([EARLIER_NOTE_KEPT_NOTICE]);
    expect(store.target?.sessionId).not.toBe(OTHER);
    expect(stored(c.storage).owed).toEqual([
      expect.objectContaining({ note: { face: "meh", text: "" }, waiting: true }),
    ]);
  });

  it("does not call a note being written unsaved or dropped (review round 1)", async () => {
    // The next focus starts while the save runs: the words are being written.
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "words");
    const saving = store.save(target(), noteFromInput("meh", "words"));
    store.focusStarted(open());
    expect(c.notices).toEqual([]);
    await c.settle("saved");
    await saving;
    expect(c.notices).toEqual([]);
    // The next focus ends while the save runs: nothing was dropped.
    const d = host();
    const next = new FocusNoteStore(d.h);
    next.ended(target());
    next.setDraft("meh", "words");
    const writing = next.save(target(), noteFromInput("meh", "words"));
    next.ended(target({ sessionId: OTHER }));
    expect(d.notices).toEqual([]);
    await d.settle("saved");
    await writing;
    expect(d.notices).toEqual([]);
    // A clear in flight is not unsaved words either.
    const e = host();
    const cleared = new FocusNoteStore(e.h);
    cleared.ended(target());
    cleared.setDraft("meh", "words");
    const first = cleared.save(target(), noteFromInput("meh", "words"));
    await e.settle("saved");
    await first;
    const clearing = cleared.clear(target());
    cleared.focusStarted(open());
    expect(e.notices).toEqual([]);
    await e.settle("saved");
    await clearing;
  });

  it("owes words typed after the click, and writes them once the Save lands (0.7.5)", async () => {
    // Reversed in 0.7.5: no Notice. No second write starts while the Save
    // runs; the words are owed, and the follow-on writes them when it lands.
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "words");
    const saving = store.save(target(), noteFromInput("meh", "words"));
    store.setDraft("meh", "words, and more");
    store.focusStarted(open());
    expect(c.notices).toEqual([]);
    expect(c.writes).toHaveLength(1);
    const more = { face: "meh" as const, text: "words, and more" };
    expect(stored(c.storage).owed).toEqual([
      { target: target(), note: more, waiting: false, tried: 0 },
    ]);
    await c.settle("saved");
    await saving;
    expect(c.writes).toHaveLength(2);
    expect(c.writes[1]).toEqual({ target: target(), note: more });
    await c.settle("saved");
    expect(stored(c.storage).saved).toMatchObject(more);
    expect(stored(c.storage).draft).toEqual(more);
    expect(stored(c.storage).owed).toEqual([]);
    expect(c.notices).toEqual([]);
    // Typed after the click, then back to what is being written: not dirty.
    const d = host();
    const back = new FocusNoteStore(d.h);
    back.ended(target());
    back.setDraft("meh", "words");
    const again = back.save(target(), noteFromInput("meh", "words"));
    back.setDraft("meh", "words!");
    back.setDraft("meh", "words");
    back.ended(target({ sessionId: OTHER }));
    expect(d.notices).toEqual([]);
    await d.settle("saved");
    await again;
    // And no write at a start: those words are the ones being written.
    const e = host();
    const start = new FocusNoteStore(e.h);
    start.ended(target());
    start.setDraft("meh", "words");
    const third = start.save(target(), noteFromInput("meh", "words"));
    start.setDraft("meh", "words!");
    start.setDraft("meh", "words");
    start.focusStarted(open());
    expect(e.writes).toHaveLength(1);
    expect(stored(e.storage).owed).toEqual([]);
    await e.settle("saved");
    await third;
    expect(e.writes).toHaveLength(1);
  });

  it("does not show the next session's card as saving while an earlier write runs", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    const first = store.save(target(), { face: "meh", text: "old" });
    store.ended(target({ sessionId: OTHER }));
    expect(store.busy).toBe(false);
    store.setDraft("smile", "new");
    const view = store.view(moment);
    expect(view?.status).toBe("Not saved");
    expect(view?.saveActive).toBe(true);
    expect(view?.clearActive).toBe(true);
    // Its save waits for the first write, and runs after it: never two at once.
    const second = store.save(target({ sessionId: OTHER }), { face: "smile", text: "new" });
    expect(store.busy).toBe(true);
    expect(c.writes).toHaveLength(1);
    await c.settle("saved");
    expect(await first).toBe("saved");
    expect(c.writes).toHaveLength(2);
    expect(c.writes[1]).toMatchObject({
      target: { sessionId: OTHER },
      note: { face: "smile", text: "new" },
    });
    // A second click on the waiting card writes nothing more.
    expect(
      await store.save(target({ sessionId: OTHER }), { face: "smile", text: "new" })
    ).toBeNull();
    await c.settle("saved");
    expect(await second).toBe("saved");
    expect(store.saved).toMatchObject({ face: "smile", text: "new" });
    expect(store.busy).toBe(false);
    expect(c.notices).toEqual([]);
  });

  it("says a failed Clear left the note in the log, never that it wasn't saved (round 2)", async () => {
    for (const result of ["waiting", "no-file", "missing", "failed"] as const) {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      const first = store.save(target(), { face: "meh", text: "a" });
      await c.settle("saved");
      await first;
      const clearing = store.clear(target());
      await c.settle(result);
      await clearing;
      expect(c.notices, result).toEqual([NOTE_CLEAR_MESSAGES[result]]);
      // And for the session before, once the card has moved on.
      const d = host();
      const moved = new FocusNoteStore(d.h);
      moved.ended(target());
      const saved = moved.save(target(), { face: "meh", text: "a" });
      await d.settle("saved");
      await saved;
      const clear = moved.clear(target());
      moved.ended(target({ sessionId: OTHER }));
      await d.settle(result);
      await clear;
      expect(d.notices, result).toEqual([EARLIER_CLEAR_FAILED_NOTICE]);
    }
  });

  it("does not let a read of the line overwrite what this device wrote since (round 2)", async () => {
    // A read that lands while the session's write runs is dropped.
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "");
    const saving = store.save(target(), { face: "meh", text: "" });
    store.setDraft(null, "");
    store.knowSaved(ID, { face: "smile", text: "from the file" });
    expect(store.saved).toBeNull();
    expect(store.draft).toEqual(EMPTY);
    await c.settle("saved");
    await saving;
    // A read begun before this device's Clear, landing after it, is too.
    const d = host();
    const cleared = new FocusNoteStore(d.h);
    cleared.ended(target());
    const first = cleared.save(target(), { face: "meh", text: "a" });
    await d.settle("saved");
    await first;
    const clearing = cleared.clear(target());
    await d.settle("saved");
    await clearing;
    expect(cleared.saved).toBeNull();
    cleared.knowSaved(ID, { face: "meh", text: "a" });
    expect(cleared.saved).toBeNull();
    expect(cleared.draft).toEqual(EMPTY);
    // A session this device never wrote still takes what the file holds.
    const e = host();
    const fresh = new FocusNoteStore(e.h);
    fresh.ended(target());
    fresh.knowSaved(ID, { face: "meh", text: "a" });
    expect(fresh.saved).toMatchObject({ face: "meh", text: "a" });
  });

  it("judges a draft by its words while a cut note is written, not by which object it is (round 2)", async () => {
    const long = "a ".repeat(600);
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", long);
    const note = noteFromInput("meh", long);
    expect(note.cut).toBe(true);
    const saving = store.save(target(), { face: note.face, text: note.text });
    // The face pressed off and on: a new draft object with the same words.
    store.setDraft(null, long);
    store.setDraft("meh", long);
    store.focusStarted(open());
    expect(c.notices).toEqual([]);
    await c.settle("saved");
    await saving;
    // The focus writes nothing: the session's card is the subject again.
    store.focusClosed(NEXT);
    expect(store.view(moment)).toMatchObject({ dirty: false, saveActive: false });
    expect(store.draft).toEqual({ face: "meh", text: note.text });
  });

  it("says nothing when an emptied card leaves a saved note in the log (round 2)", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    const saving = store.save(target(), { face: "smile", text: "good" });
    await c.settle("saved");
    await saving;
    store.setDraft(null, "");
    expect(store.view(moment)?.dirty).toBe(true);
    store.focusStarted(open());
    store.ended(target({ sessionId: OTHER }));
    expect(c.notices).toEqual([]);
    // A face alone is something to save, and is still told about.
    store.setDraft("frown", "");
    store.ended(target());
    expect(c.notices).toEqual([DROPPED_NOTE_NOTICE]);
  });

  it("holds a draft to NOTE_DRAFT_MAX, typed or read back", () => {
    const { h, storage } = host();
    const store = new FocusNoteStore(h);
    store.ended(target());
    store.setDraft(null, "[[".repeat(5000) + "x" + "]]".repeat(5000));
    expect(store.draft.text).toHaveLength(NOTE_DRAFT_MAX);
    expect(NOTE_DRAFT_MAX).toBeGreaterThanOrEqual(2 * 500);
    // A long draft still says it was cut: the cap keeps more than Save keeps.
    store.setDraft(null, "a".repeat(NOTE_DRAFT_MAX + 10));
    expect(store.view(moment)?.dirty).toBe(true);
    const stored = storage.load(FOCUS_NOTE_KEY) as { draft: { text: string } };
    expect(stored.draft.text).toHaveLength(NOTE_DRAFT_MAX);
    const big = { ...stored, draft: { face: null, text: "b".repeat(NOTE_DRAFT_MAX * 3) } };
    expect(readFocusNoteState(big).draft.text).toHaveLength(NOTE_DRAFT_MAX);
    // In UTF-16 units, as the box's maxlength counts: astral characters are two.
    store.setDraft(null, "😀".repeat(NOTE_DRAFT_MAX));
    expect(store.draft.text).toHaveLength(NOTE_DRAFT_MAX);
  });

  it("keeps the words on a refusal, and says why", async () => {
    for (const result of ["waiting", "no-file", "missing", "failed"] as const) {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      store.setDraft("frown", "kept");
      const saving = store.save(target(), noteFromInput("frown", "kept"));
      await c.settle(result);
      expect(await saving).toBe(result);
      expect(c.notices, result).toEqual([NOTE_WRITE_MESSAGES[result]]);
      expect(store.draft).toEqual({ face: "frown", text: "kept" });
      expect(store.saved).toBeNull();
      // Review round 2: with no focus running nothing is owed (0.7.4): the
      // words stay a dirty draft, "Not saved", the queued line's included.
      expect(store.view(moment)?.status).toBe("Not saved");
      expect(stored(c.storage).owed, result).toEqual([]);
    }
  });

  it("calls a write that throws failed", async () => {
    const c = host();
    const store = new FocusNoteStore({ ...c.h, write: () => Promise.reject(new Error("x")) });
    store.ended(target());
    expect(await store.save(target(), { face: "meh", text: "" })).toBe("failed");
    expect(c.notices).toEqual([NOTE_WRITE_MESSAGES.failed]);
    expect(store.busy).toBe(false);
  });

  it("clears a saved note off the line, and empties the card", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    const saving = store.save(target(), { face: "meh", text: "x" });
    await c.settle("saved");
    await saving;
    const clearing = store.clear(target());
    expect(c.writes[1]).toEqual({ target: target(), note: null });
    await c.settle("saved");
    await clearing;
    expect(store.saved).toBeNull();
    expect(store.draft).toEqual(EMPTY);
    expect(store.view(moment)?.status).toBe("");
  });

  it("clears unsaved words without a write", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "typed");
    store.clearDraft();
    expect(store.draft).toEqual(EMPTY);
    expect(c.writes).toEqual([]);
  });

  it("follows the line to the file it was found in", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target({ logged: "queued" }));
    const saving = store.save(target(), { face: "meh", text: "" });
    c.move("Renamed/2026-11-03-gentle-pomodoro-log.md");
    await c.settle("saved");
    await saving;
    expect(store.target).toMatchObject({
      path: "Renamed/2026-11-03-gentle-pomodoro-log.md",
      logged: "file",
    });
  });

  it("shares one draft between every card, and tells each of a change", () => {
    const { h } = host();
    const store = new FocusNoteStore(h);
    const a = vi.fn();
    const b = vi.fn();
    store.onChange(a);
    store.onChange(b);
    store.ended(target());
    store.setDraft("smile", "x");
    expect(store.draft).toEqual({ face: "smile", text: "x" });
    expect(a).toHaveBeenLastCalledWith({ reseed: false });
    expect(b).toHaveBeenLastCalledWith({ reseed: false });
    store.offChange(b);
    store.setDraft("smile", "xy");
    expect(b).toHaveBeenCalledTimes(2);
    // No session, no draft.
    const empty = new FocusNoteStore(host().h);
    empty.setDraft("meh", "x");
    expect(empty.draft).toEqual(EMPTY);
  });

  it("is kept on this device, and a reload shows a card that was open open again", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "unsaved");
    const again = new FocusNoteStore(c.h);
    expect(again.target).toEqual(target());
    expect(again.cardOpen).toBe(true);
    expect(again.draft).toEqual({ face: "meh", text: "unsaved" });
    again.focusStarted(open());
    expect(new FocusNoteStore(c.h).cardOpen).toBe(false);
    // Stored under its own key, never in data.json.
    expect(c.storage.values.has(FOCUS_NOTE_KEY)).toBe(true);
  });

  it("takes the session the command chose from the log, with the note its line has", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft(null, "unsaved");
    store.adopt(target({ sessionId: OTHER }), { face: "smile", text: "from the file" });
    expect(c.notices).toEqual([DROPPED_NOTE_NOTICE]);
    expect(store.target?.sessionId).toBe(OTHER);
    expect(store.cardOpen).toBe(true);
    expect(store.saved).toEqual({ face: "smile", text: "from the file", at: null });
    expect(store.view(moment)).toMatchObject({ dirty: false, status: "Saved" });
  });

  it("keeps what it has when the command chooses the session it already holds", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "typed here");
    store.adopt(target(), { face: "smile", text: "from the file" });
    expect(c.notices).toEqual([]);
    expect(store.draft).toEqual({ face: "meh", text: "typed here" });
    expect(store.saved).toBeNull();
  });

  it("learns a note from the file only when it knows none and nothing is typed", () => {
    const { h } = host();
    const store = new FocusNoteStore(h);
    store.ended(target());
    store.knowSaved(OTHER, { face: "meh", text: "x" });
    expect(store.saved).toBeNull();
    store.setDraft(null, "typing");
    store.knowSaved(ID, { face: "meh", text: "x" });
    expect(store.saved).toBeNull();
    store.clearDraft();
    store.knowSaved(ID, { face: "meh", text: "x" });
    expect(store.saved).toEqual({ face: "meh", text: "x", at: null });
    expect(store.draft).toEqual({ face: "meh", text: "x" });
  });
});

describe("a Note typed by hand, read back raw, is nothing the user typed", () => {
  // The cleaner would change each of these, and the line keeps them as written.
  const RAW: FocusNote[] = [
    { face: null, text: "a#b" },
    { face: "meh", text: "x".repeat(501) },
  ];

  for (const raw of RAW) {
    const name = `${raw.text.slice(0, 3)} (${String(raw.text.length)})`;

    it(`after a Fix: not dirty, Save inactive, and no notice at the next Start or end: ${name}`, () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      store.lineEdited(ID, raw);
      expect(store.draft).toEqual(raw);
      expect(store.isDirty()).toBe(false);
      expect(store.view(moment)?.dirty).toBe(false);
      expect(store.view(moment)?.saveActive).toBe(false);
      store.focusStarted(open());
      store.ended(target({ sessionId: "s0000000002" }));
      expect(c.notices).toEqual([]);
    });

    it(`adopted from the log: not dirty either: ${name}`, () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.adopt(target(), raw);
      expect(store.isDirty()).toBe(false);
      expect(noteIsDirty(raw, raw)).toBe(false);
    });

    it(`an edit to it is dirty again: ${name}`, () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.adopt(target(), raw);
      store.setDraft(raw.face, `${raw.text}!`);
      expect(store.isDirty()).toBe(true);
    });
  }

  it("a draft over the cap that is not the saved note is still dirty, so Save shows the cut", () => {
    const long = { face: null, text: "x".repeat(501) };
    expect(noteIsDirty(long, null)).toBe(true);
    expect(noteIsDirty(long, { face: null, text: "x".repeat(500) })).toBe(true);
  });
});

describe("FocusNoteStore.lineEdited — Fix a logged session rewrote a line", () => {
  const SAVED: FocusNote = { face: "meh", text: "stuck on refs" };
  const NEW: FocusNote = { face: "smile", text: "fixed it" };
  /** A store on the target, with `saved` in the log and the draft on it. */
  const on = (saved: FocusNote | null) => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.adopt(target(), saved);
    const changes: boolean[] = [];
    store.onChange(({ reseed }) => changes.push(reseed));
    return { c, store, changes };
  };

  it("takes the new note: read from the file, so with no time, and the draft follows", () => {
    const { store, changes } = on(SAVED);
    const revision = store.revision;
    store.lineEdited(ID, NEW);
    expect(store.saved).toEqual({ ...NEW, at: null });
    expect(store.draft).toEqual(NEW);
    expect(store.revision).toBe(revision + 1);
    expect(changes).toEqual([true]);
  });

  it("clears the note when the line has none now, and for a note with nothing in it", () => {
    const gone = on(SAVED);
    gone.store.lineEdited(ID, null);
    expect(gone.store.saved).toBeNull();
    expect(gone.store.draft).toEqual(EMPTY);
    expect(gone.changes).toEqual([true]);
    const empty = on(SAVED);
    empty.store.lineEdited(ID, EMPTY);
    expect(empty.store.saved).toBeNull();
    expect(empty.store.draft).toEqual(EMPTY);
  });

  it("does nothing for another session, or when the note is the one it knows", () => {
    const { store, changes } = on(SAVED);
    const revision = store.revision;
    store.lineEdited(OTHER, NEW);
    store.lineEdited(ID, { ...SAVED });
    expect(store.saved).toEqual({ ...SAVED, at: null });
    expect(store.revision).toBe(revision);
    expect(changes).toEqual([]);
    // Nothing known and nothing there.
    const none = on(null);
    none.store.lineEdited(ID, null);
    none.store.lineEdited(ID, EMPTY);
    expect(none.changes).toEqual([]);
    expect(none.store.revision).toBe(0);
    // No target at all.
    const c = host();
    const bare = new FocusNoteStore(c.h);
    bare.lineEdited(ID, NEW);
    expect(bare.saved).toBeNull();
    expect(bare.revision).toBe(0);
  });

  it("leaves the door open to the file when the fix changed no note", () => {
    // A fix of the time alone is no write of the note: another device's still shows.
    const { store } = on(null);
    store.lineEdited(ID, null);
    store.knowSaved(ID, NEW);
    expect(store.saved).toEqual({ ...NEW, at: null });
  });

  it("keeps a saved note's time when the line reads the same, and drops it when it changed", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft(SAVED.face, SAVED.text);
    void store.save(target(), SAVED);
    await c.settle("saved");
    const when = store.saved?.at;
    expect(typeof when).toBe("number");
    store.lineEdited(ID, SAVED);
    expect(store.saved?.at).toBe(when);
    store.lineEdited(ID, NEW);
    expect(store.saved?.at).toBeNull();
  });

  it("keeps the user's typed words when they differ from the old note", () => {
    const { store, changes } = on(SAVED);
    store.setDraft("frown", "half a thought");
    changes.length = 0;
    store.lineEdited(ID, NEW);
    expect(store.saved).toEqual({ ...NEW, at: null });
    expect(store.draft).toEqual({ face: "frown", text: "half a thought" });
    // The box keeps its words, so no card is reseeded.
    expect(changes).toEqual([false]);
  });

  it("keeps an emptied box over a saved note: emptying it was the user's", () => {
    const { store, changes } = on(SAVED);
    store.setDraft(null, "");
    changes.length = 0;
    store.lineEdited(ID, NEW);
    expect(store.draft).toEqual(EMPTY);
    expect(store.saved).toEqual({ ...NEW, at: null });
    expect(changes).toEqual([false]);
  });

  it("reads a draft through the cleaner, as a dirty check does", () => {
    // Stored as "stuck on (refs)", typed with the brackets: not dirty.
    const { store } = on({ face: "meh", text: "stuck on (refs)" });
    store.setDraft("meh", "stuck on [refs]");
    store.lineEdited(ID, NEW);
    expect(store.draft).toEqual(NEW);
  });

  it("moves a draft that is the old note as written, even one the cleaner would change", () => {
    // A Note typed by hand: the store read it from the log, nobody typed it here.
    const hand = on({ face: null, text: "#tag and 🍅" });
    hand.store.lineEdited(ID, NEW);
    expect(hand.store.draft).toEqual(NEW);
    expect(hand.changes).toEqual([true]);
    const long = on({ face: null, text: "x".repeat(600) });
    long.store.lineEdited(ID, null);
    expect(long.store.draft).toEqual({ face: null, text: "" });
  });

  it("waits while a write for that session is pending", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.adopt(target(), SAVED);
    void store.save(target(), NEW);
    const revision = store.revision;
    store.lineEdited(ID, null);
    expect(store.saved).toEqual({ ...SAVED, at: null });
    expect(store.revision).toBe(revision);
    await c.settle("saved");
    expect(store.saved).toMatchObject(NEW);
    // Settled: it listens again.
    store.lineEdited(ID, null);
    expect(store.saved).toBeNull();
  });

  it("stops a read begun before the fix from putting the old note back", () => {
    const { store } = on(SAVED);
    store.lineEdited(ID, null);
    store.knowSaved(ID, SAVED);
    expect(store.saved).toBeNull();
    expect(store.draft).toEqual(EMPTY);
  });

  it("keeps what it took on this device", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.adopt(target(), SAVED);
    store.lineEdited(ID, NEW);
    const again = new FocusNoteStore(c.h);
    expect(again.saved).toEqual({ ...NEW, at: null });
    expect(again.draft).toEqual(NEW);
  });
});

describe("readFocusNoteState", () => {
  const good = {
    target: target(),
    cardOpen: true,
    draft: { face: "meh", text: "x" },
    saved: { face: "smile", text: "", at: 5 },
    kept: null,
    parked: [],
    owed: [],
  };

  it("reads back what the store keeps", () => {
    expect(readFocusNoteState(JSON.parse(JSON.stringify(good)))).toEqual(good);
    // A 0.7.4 state, with none of 0.7.5's notes, reads as it did.
    const { kept: _k, parked: _p, owed: _o, ...old } = good;
    expect(readFocusNoteState(JSON.parse(JSON.stringify(old)))).toEqual(good);
    expect(
      readFocusNoteState({ ...good, saved: { face: null, text: "y", at: null } }).saved
    ).toEqual({ face: null, text: "y", at: null });
  });

  it("refuses anything else", () => {
    const empty = {
      target: null,
      cardOpen: false,
      draft: EMPTY,
      saved: null,
      kept: null,
      parked: [],
      owed: [],
    };
    for (const raw of [null, 7, "x", [], {}]) expect(readFocusNoteState(raw)).toEqual(empty);
    for (const bad of [
      { sessionId: "not-an-id" },
      { path: 3 },
      { logged: "maybe" },
      { startMs: Number.NaN },
      { endMs: "10" },
      { taskName: null },
      { taskPath: 1 },
    ]) {
      const raw = { ...good, target: { ...target(), ...bad } };
      expect(readFocusNoteState(raw), JSON.stringify(bad)).toEqual(empty);
    }
    expect(readFocusNoteState({ ...good, cardOpen: "yes" }).cardOpen).toBe(false);
    expect(readFocusNoteState({ ...good, draft: { face: "grin", text: "" } }).draft).toEqual(EMPTY);
    expect(readFocusNoteState({ ...good, draft: { face: null } }).draft).toEqual(EMPTY);
    for (const saved of [
      { face: "smile", text: "", at: "5" },
      { face: null, text: "", at: 1 },
      { face: "Smile", text: "x", at: 1 },
      "smile",
    ]) {
      expect(readFocusNoteState({ ...good, saved }).saved, JSON.stringify(saved)).toBeNull();
    }
  });
});

describe("cardView — a running focus's box and an owed note (0.7.5)", () => {
  const focus = { startMs: at(10, 35), logs: true };
  const view = (
    state: Partial<{
      saved: { face: FocusNote["face"]; text: string; at: number | null } | null;
      draft: FocusNote;
      logs: boolean;
    }> = {}
  ) =>
    cardView(
      {
        focus: { ...focus, logs: state.logs ?? true },
        saved: state.saved ?? null,
        draft: state.draft ?? EMPTY,
        busy: false,
      },
      moment
    );

  it("names its words", () => {
    expect(FOCUS_SAVED_STATUS).toBe("Kept for the end");
    expect(FOCUS_SAVED_TITLE).toBe("Saved when this focus ends");
    expect(NOTE_WAITING_STATUS).toBe("Waiting for its line");
    expect(NOTE_WAITING_TITLE).toBe("Saved when its line is in the log");
    expect(FOCUS_SESSION_LINE("10:35")).toBe("This focus · from 10:35");
    expect(FOCUS_NOTE_EDIT_LABEL).toBe("Note for this focus");
    expect(FOCUS_NOTE_RUNNING_TITLE).toBe("Note for this focus");
  });

  it("fresh: nothing to save or clear, no status, and the focus's start only", () => {
    expect(view()).toEqual({
      mode: "form",
      dirty: false,
      saveLabel: "Save",
      saveActive: false,
      clearActive: false,
      status: "",
      statusTitle: "",
      written: false,
      placeholder: FOCUS_NOTE_PROMPTS.none,
      sessionLine: FOCUS_SESSION_LINE(noteTime(moment, at(10, 35))),
    });
  });

  it("typed: kept for the end, never “Not saved”, and no ✓", () => {
    const v = view({ draft: { face: "meh", text: "stuck on refs" } });
    expect(v).toMatchObject({
      dirty: true,
      saveActive: true,
      clearActive: true,
      status: FOCUS_SAVED_STATUS,
      statusTitle: FOCUS_SAVED_TITLE,
      written: false,
      placeholder: FOCUS_NOTE_PROMPTS.meh,
    });
    // A face alone is kept too; words that clean to nothing are not.
    expect(view({ draft: { face: "smile", text: "" } }).status).toBe(FOCUS_SAVED_STATUS);
    expect(view({ draft: { face: null, text: "  " } }).status).toBe("");
  });

  it("Saved during the focus: Update, quiet, still only kept, and no ✓", () => {
    const saved = { face: "meh" as const, text: "stuck", at: at(10, 40) };
    const v = view({ saved, draft: { face: "meh", text: "stuck" } });
    expect(v).toMatchObject({
      dirty: false,
      saveLabel: "Update",
      saveActive: false,
      clearActive: true,
      status: FOCUS_SAVED_STATUS,
      written: false,
    });
    // Saved, then emptied: no note kept, Clear still there for the Saved one.
    expect(view({ saved, draft: EMPTY })).toMatchObject({
      status: "",
      saveActive: false,
      clearActive: true,
    });
  });

  it("no log folder: the hint, as after a session", () => {
    expect(view({ logs: false }).mode).toBe("hint");
  });

  it("no log folder: carried words are not called kept for the end, which writes nothing (review round 1)", () => {
    const v = view({
      logs: false,
      saved: { face: "meh", text: "x", at: at(10, 40) },
      draft: { face: "meh", text: "x" },
    });
    expect(v).toMatchObject({ mode: "hint", status: "", statusTitle: "", written: false });
  });

  it("says an owed note waits for its line, and only the log's note draws the ✓", () => {
    const t = target();
    const note = { face: "meh" as const, text: "kept" };
    const owed = { target: t, note, waiting: true, tried: 1 };
    const base = { target: t, saved: null, draft: note, busy: false };
    expect(cardView({ ...base, owed }, moment)).toMatchObject({
      status: NOTE_WAITING_STATUS,
      statusTitle: NOTE_WAITING_TITLE,
      written: false,
      // Still dirty against the log: Save is the user's retry.
      dirty: true,
      saveActive: true,
    });
    // Its last try did not say "waiting": not saved, as today.
    expect(cardView({ ...base, owed: { ...owed, waiting: false } }, moment).status).toBe(
      "Not saved"
    );
    // Words other than the owed note's: not saved.
    expect(cardView({ ...base, draft: { face: "meh", text: "other" }, owed }, moment).status).toBe(
      "Not saved"
    );
    // A write running says so first.
    expect(cardView({ ...base, busy: true, owed }, moment).status).toBe("Saving…");
    // The log's note: the ✓, and the status's own words as its title.
    const saved = cardView({ ...base, saved: { ...note, at: at(10, 30) }, owed: null }, moment);
    expect(saved).toMatchObject({ written: true, statusTitle: saved.status });
    expect(cardView({ ...base, saved: { ...note, at: null } }, moment).written).toBe(true);
    expect(cardView({ ...base, busy: true }, moment).written).toBe(false);
  });
});

describe("FocusNoteStore — the running focus's note (0.7.5)", () => {
  const A = "s0000000a1";
  const B = "s0000000b2";
  const C = "s0000000c3";
  const focusA = open({ sessionId: A, startMs: at(11, 0) });
  const focusB = open({ sessionId: B, startMs: at(11, 30) });
  const focusC = open({ sessionId: C, startMs: at(12, 0) });

  it("makes the running focus the subject; the target stays the last logged session", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    expect(store.subject).toBeNull();
    expect(store.running).toBeNull();
    store.ended(target());
    expect(store.subject).toBe("session");
    store.focusStarted(focusA);
    expect(store.subject).toBe("focus");
    expect(store.running).toEqual(focusA);
    expect(store.target).toEqual(target());
    // No session yet: a focus is still a subject.
    const fresh = new FocusNoteStore(host().h);
    fresh.focusStarted(focusA);
    expect(fresh.subject).toBe("focus");
    expect(fresh.view(moment)?.sessionLine).toBe(FOCUS_SESSION_LINE(noteTime(moment, at(11, 0))));
  });

  it("keeps the words typed during a focus in its own note, never the session's draft", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("smile", "the session's words");
    store.focusStarted(focusA);
    expect(store.draft).toEqual(EMPTY);
    expect(store.saved).toBeNull();
    // Nothing kept before a word is typed: no kept note, nothing parked.
    expect((c.storage.load(FOCUS_NOTE_KEY) as { kept: unknown }).kept).toBeNull();
    expect(rawParked(c.storage)).toEqual([]);
    store.setDraft("meh", "mid-focus thought");
    expect(store.draft).toEqual({ face: "meh", text: "mid-focus thought" });
    expect(store.view(moment)).toMatchObject({ status: FOCUS_SAVED_STATUS });
    // Kept on this device, stamped with its focus; the session's draft untouched.
    const raw = c.storage.load(FOCUS_NOTE_KEY) as { kept: unknown; draft: FocusNote };
    expect(raw.kept).toEqual({
      sessionId: A,
      startMs: at(11, 0),
      draft: { face: "meh", text: "mid-focus thought" },
      saved: null,
      free: false,
    });
    expect(raw.draft).toEqual({ face: "smile", text: "the session's words" });
    // Held to NOTE_DRAFT_MAX, as a session's draft is.
    store.setDraft(null, "a".repeat(NOTE_DRAFT_MAX + 5));
    expect(store.draft.text).toHaveLength(NOTE_DRAFT_MAX);
    // Emptied: nothing left to keep.
    store.setDraft(null, "");
    expect((c.storage.load(FOCUS_NOTE_KEY) as { kept: unknown }).kept).toBeNull();
  });

  it("is never busy, and never writes during a focus: Save and Clear on the session are refused", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.focusStarted(focusA);
    store.setDraft("meh", "words");
    expect(store.busy).toBe(false);
    expect(await store.save(target(), { face: "meh", text: "words" })).toBeNull();
    expect(await store.clear(target())).toBeNull();
    store.clearDraft();
    expect(store.draft).toEqual({ face: "meh", text: "words" });
    expect(c.writes).toEqual([]);
    expect(c.notices).toEqual([]);
  });

  it("Save marks the words kept for the end, and Clear empties the box, writing nothing", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.focusStarted(focusA);
    const changes: boolean[] = [];
    store.onChange((change) => changes.push(change.reseed));
    store.setDraft("frown", "stuck");
    store.saveKept(noteFromInput("frown", "stuck"));
    expect(store.saved).toEqual({ face: "frown", text: "stuck", at: at(10, 30) });
    expect(store.view(moment)).toMatchObject({
      dirty: false,
      saveLabel: "Update",
      status: FOCUS_SAVED_STATUS,
      written: false,
    });
    expect(changes).toEqual([false, true]);
    store.clearKept();
    expect(store.draft).toEqual(EMPTY);
    expect(store.saved).toBeNull();
    expect(changes).toEqual([false, true, true]);
    expect(c.writes).toEqual([]);
    expect(c.notices).toEqual([]);
    // Neither does anything outside a focus.
    const idle = new FocusNoteStore(host().h);
    idle.ended(target());
    idle.saveKept({ face: "meh", text: "x" });
    idle.clearKept();
    expect(idle.saved).toBeNull();
    expect(idle.draft).toEqual(EMPTY);
  });

  it("opens the box only when asked, never at a start, and keeps two open flags apart", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    expect(store.cardShown).toBe(true);
    store.focusStarted(focusA);
    expect(store.cardShown).toBe(false);
    expect(store.cardOpen).toBe(false);
    store.openCard();
    expect(store.cardShown).toBe(true);
    // The pencil opened the focus's box, not the session's card.
    expect(store.cardOpen).toBe(false);
    expect(readFocusNoteState(c.storage.load(FOCUS_NOTE_KEY)).cardOpen).toBe(false);
    store.setDraft(null, "typed");
    store.closeCard();
    expect(store.cardShown).toBe(false);
    expect(store.draft).toEqual({ face: null, text: "typed" });
    store.openCard();
    // The next focus starts closed, whatever the last one's box was.
    store.focusClosed(A);
    expect(store.cardShown).toBe(false);
    store.focusStarted(focusB);
    expect(store.cardShown).toBe(false);
    // A reload starts with no focus running and the box closed.
    store.openCard();
    const again = new FocusNoteStore(c.h);
    expect(again.running).toBeNull();
    expect(again.cardShown).toBe(false);
  });

  it("carries the words of a focus that writes no line into the next one, re-stamped", () => {
    // Reset while running, a Skip under a minute, a sleep discard: focusClosed, then a start.
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.focusStarted(focusA);
    store.setDraft("meh", "carried");
    store.saveKept(noteFromInput("meh", "carried"));
    store.focusClosed(A);
    expect(store.running).toBeNull();
    expect(store.subject).toBe("session");
    // Parked and free, out of sight: the session's card is back for the pencil.
    expect(store.draft).toEqual(EMPTY);
    expect(stored(c.storage).parked).toEqual([
      expect.objectContaining({ sessionId: A, free: true }),
    ]);
    store.focusStarted(focusB);
    expect(store.draft).toEqual({ face: "meh", text: "carried" });
    expect(store.saved).toEqual({ face: "meh", text: "carried", at: at(10, 30) });
    const raw = c.storage.load(FOCUS_NOTE_KEY) as { kept: { sessionId: string; startMs: number } };
    expect(raw.kept).toMatchObject({ sessionId: B, startMs: at(11, 30), free: false });
    expect(rawParked(c.storage)).toEqual([]);
    // Then B's end takes them, and writes them to B's line.
    store.ended(target({ sessionId: B }));
    expect(store.draft).toEqual({ face: "meh", text: "carried" });
    expect(c.notices).toEqual([]);
  });

  // A pause or a resume calls no hook, so the store has nothing to test there:
  // "leaves the running box alone across a pause and a resume" in
  // tests/logManager.test.ts drives a real store through the manager's hooks.

  it("drops a session's parked note when its line is edited, target or not", () => {
    const c = host();
    const first = new FocusNoteStore(c.h);
    first.focusStarted(focusA);
    first.setDraft("smile", "A's words");
    first.focusStarted(focusB);
    first.setDraft(null, "B's words");
    // Reloaded mid-focus: A and B are parked, not free; no target.
    const store = new FocusNoteStore(c.h);
    expect(stored(c.storage).parked.map((p) => p.sessionId)).toEqual([A, B]);
    expect(store.target).toBeNull();
    const changes: boolean[] = [];
    store.onChange(({ reseed }) => changes.push(reseed));
    store.lineEdited(A, { face: null, text: "fixed" });
    expect(rawParked(c.storage)).toEqual([expect.objectContaining({ sessionId: B, free: false })]);
    expect(changes).toEqual([false]);
    // A session with no parked note changes nothing and tells no one.
    store.lineEdited(C, null);
    expect(changes).toEqual([false]);
    // Freed later, A's words would have carried into C's box: they are gone.
    store.focusClosed(A);
    store.focusStarted(focusC);
    expect(store.draft).toEqual(EMPTY);
  });

  it("frees only its own session: a focusClosed for another one moves nothing", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.focusStarted(focusA);
    store.setDraft(null, "A's words");
    const changes: boolean[] = [];
    store.onChange((change) => changes.push(change.reseed));
    store.focusClosed(B);
    expect(store.running).toEqual(focusA);
    expect(store.draft).toEqual({ face: null, text: "A's words" });
    expect(changes).toEqual([]);
  });

  it("never carries a note whose session may still write a line", () => {
    // The run unloaded mid-focus: A is LogManager's unfinished session now.
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.focusStarted(focusA);
    store.setDraft("smile", "A's words");
    const reloaded = new FocusNoteStore(c.h);
    expect(reloaded.running).toBeNull();
    expect(stored(c.storage).parked).toEqual([
      {
        sessionId: A,
        startMs: at(11, 0),
        draft: { face: "smile", text: "A's words" },
        saved: null,
        free: false,
      },
    ]);
    // The recovery dialog closed ("later"): a new focus starts with an empty box.
    reloaded.focusStarted(focusB);
    expect(reloaded.draft).toEqual(EMPTY);
    reloaded.setDraft(null, "B's own");
    reloaded.ended(target({ sessionId: B }));
    expect(reloaded.draft).toEqual({ face: null, text: "B's own" });
    expect(stored(c.storage).parked).toEqual([
      expect.objectContaining({ sessionId: A, free: false }),
    ]);
    // Discard at a later start frees it, and the next focus takes it.
    reloaded.focusClosed(A);
    expect(stored(c.storage).parked).toEqual([
      expect.objectContaining({ sessionId: A, free: true }),
    ]);
    reloaded.focusStarted(focusC);
    expect(reloaded.draft).toEqual({ face: "smile", text: "A's words" });
    expect(rawParked(c.storage)).toEqual([]);
  });

  it("joins two notes free at one start: older words, a blank line, newer words, the newer face", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    // A was running at a reload: parked, not free.
    store.focusStarted(focusA);
    store.setDraft("frown", "  A's words ");
    const again = new FocusNoteStore(c.h);
    // B runs and is Reset; then the recovery Discard frees A.
    again.focusStarted(focusB);
    again.setDraft("smile", "B's words");
    again.saveKept(noteFromInput("smile", "B's words"));
    again.focusClosed(B);
    again.focusClosed(A);
    again.focusStarted(focusC);
    expect(again.draft).toEqual({ face: "smile", text: "A's words\n\nB's words" });
    // Nobody Saved the joined words.
    expect(again.saved).toBeNull();
    expect(again.view(moment)?.status).toBe(FOCUS_SAVED_STATUS);
    expect(c.notices).toEqual([]);
    const raw = c.storage.load(FOCUS_NOTE_KEY) as { kept: unknown };
    expect(raw.kept).toMatchObject({ sessionId: C, startMs: at(12, 0), free: false });
    expect(rawParked(c.storage)).toEqual([]);
  });

  /** A store whose storage holds free parked notes, read back as a reload would. */
  function withFree(
    notes: { id: string; startMs: number; face: FocusNote["face"]; text: string }[]
  ) {
    const c = host();
    c.storage.save(FOCUS_NOTE_KEY, {
      target: null,
      parked: notes.map((n) => ({
        sessionId: n.id,
        startMs: n.startMs,
        draft: { face: n.face, text: n.text },
        saved: null,
        free: true,
      })),
    });
    return { c, store: new FocusNoteStore(c.h) };
  }

  it("joins by start, oldest first, whatever order they were freed in, and keeps the older face when the newer has none", () => {
    const { store } = withFree([
      { id: B, startMs: at(11, 30), face: null, text: "second" },
      { id: A, startMs: at(11, 0), face: "meh", text: "first" },
      { id: "s0000000d4", startMs: at(11, 45), face: null, text: "third" },
    ]);
    store.focusStarted(focusC);
    expect(store.draft).toEqual({ face: "meh", text: "first\n\nsecond\n\nthird" });
  });

  it("leaves an empty text out of the join, with no stray blank line", () => {
    const { store } = withFree([
      { id: A, startMs: at(11, 0), face: null, text: "first" },
      { id: B, startMs: at(11, 30), face: "frown", text: "   " },
    ]);
    store.focusStarted(focusC);
    expect(store.draft).toEqual({ face: "frown", text: "first" });
  });

  it("holds the joined words to NOTE_DRAFT_MAX", () => {
    const { store } = withFree([
      { id: A, startMs: at(11, 0), face: null, text: "a".repeat(NOTE_DRAFT_MAX) },
      { id: B, startMs: at(11, 30), face: null, text: "b".repeat(NOTE_DRAFT_MAX) },
    ]);
    store.focusStarted(focusC);
    expect(store.draft.text).toHaveLength(NOTE_DRAFT_MAX);
    expect(store.draft.text.startsWith("a")).toBe(true);
  });

  it("parks a kept note of another session at an end, and never takes it as the session's", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.focusStarted(focusA);
    store.setDraft(null, "A's words");
    // An end for some other session (A never closed: normally impossible).
    store.ended(target({ sessionId: B }));
    expect(store.draft).toEqual(EMPTY);
    expect(store.running).toBeNull();
    expect(stored(c.storage).parked).toEqual([
      expect.objectContaining({
        sessionId: A,
        free: false,
        draft: { face: null, text: "A's words" },
      }),
    ]);
    // Not free, so not carried either.
    store.focusStarted(focusC);
    expect(store.draft).toEqual(EMPTY);
  });

  it("parks, never carries, a kept note left over at a new start", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.focusStarted(focusA);
    store.setDraft(null, "A's words");
    // A second start with no close between (normally impossible).
    store.focusStarted(focusB);
    expect(store.draft).toEqual(EMPTY);
    expect(stored(c.storage).parked).toEqual([
      expect.objectContaining({ sessionId: A, free: false }),
    ]);
  });

  it("gives the running focus's words to its own session at its end", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.focusStarted(focusA);
    store.openCard();
    store.setDraft("meh", "A's words");
    store.ended(target({ sessionId: A }));
    expect(store.running).toBeNull();
    expect(store.subject).toBe("session");
    expect(store.target?.sessionId).toBe(A);
    expect(store.cardShown).toBe(true);
    expect(store.draft).toEqual({ face: "meh", text: "A's words" });
    expect((c.storage.load(FOCUS_NOTE_KEY) as { kept: unknown }).kept).toBeNull();
    expect(c.writes).toEqual([
      { target: target({ sessionId: A }), note: { face: "meh", text: "A's words" } },
    ]);
  });

  it("keeps the session's card for the setting off, and the box still edits the focus", () => {
    const c = host(false);
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.focusStarted(focusA);
    store.setDraft(null, "typed with the setting off");
    store.ended(target({ sessionId: A }));
    expect(store.cardOpen).toBe(false);
    expect(store.draft).toEqual({ face: null, text: "typed with the setting off" });
    expect(c.writes).toEqual([]);
    expect(c.notices).toEqual([]);
  });

  it("stores nothing only when it holds nothing at all", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.focusStarted(focusA);
    store.setDraft(null, "x");
    expect(c.storage.load(FOCUS_NOTE_KEY)).not.toBeNull();
    store.focusClosed(A);
    expect(c.storage.load(FOCUS_NOTE_KEY)).not.toBeNull();
    store.focusStarted(focusB);
    store.clearKept();
    expect(c.storage.load(FOCUS_NOTE_KEY)).toBeNull();
    // Never the running focus itself: it is in memory only.
    store.setDraft(null, "y");
    expect(Object.keys(c.storage.load(FOCUS_NOTE_KEY) as object).sort()).toEqual([
      "cardOpen",
      "draft",
      "kept",
      "owed",
      "parked",
      "saved",
      "target",
    ]);
  });

  it("judges the session's words against the note it owes: owed words are not unsaved", () => {
    const c = host();
    c.storage.save(FOCUS_NOTE_KEY, {
      target: target(),
      cardOpen: true,
      draft: { face: "meh", text: "owed words" },
      saved: null,
      owed: [
        { target: target(), note: { face: "meh", text: "owed words" }, waiting: true, tried: 1 },
      ],
    });
    const store = new FocusNoteStore(c.h);
    expect(store.isDirty()).toBe(false);
    expect(store.view(moment)?.status).toBe(NOTE_WAITING_STATUS);
    store.setDraft("meh", "owed words, and more");
    expect(store.isDirty()).toBe(true);
  });

  it("goes quiet once disposed: nothing stored, said or told, and a write in flight settles silently", async () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft("meh", "x");
    const saving = store.save(target(), noteFromInput("meh", "x"));
    const listener = vi.fn();
    store.onChange(listener);
    const before = c.storage.load(FOCUS_NOTE_KEY);
    store.dispose();
    await c.settle("failed");
    expect(await saving).toBe("failed");
    store.focusStarted(focusA);
    store.setDraft(null, "after unload");
    store.ended(target({ sessionId: A }));
    expect(c.notices).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    expect(c.storage.load(FOCUS_NOTE_KEY)).toEqual(before);
  });

  it("a recovered focus takes its own parked note — and only its own — and writes it, with no card", async () => {
    // "Log it" after a reload: the words become the recovered session's
    // draft, its card closed, and are written to its line automatically.
    const c = host();
    const first = new FocusNoteStore(c.h);
    first.focusStarted(focusA);
    first.setDraft("meh", "A's words");
    const reloaded = new FocusNoteStore(c.h);
    expect(stored(c.storage).parked).toHaveLength(1);
    const changes: boolean[] = [];
    reloaded.onChange((change) => changes.push(change.reseed));
    // Another session recovered: nothing moves (a recovered session gets no card).
    reloaded.recovered(target({ sessionId: B }));
    expect(reloaded.target).toBeNull();
    expect(changes).toEqual([]);
    expect(stored(c.storage).parked).toHaveLength(1);
    // Its own.
    const mine = target({ sessionId: A, startMs: at(11, 0), endMs: at(11, 25) });
    reloaded.recovered(mine);
    expect(reloaded.target).toEqual(mine);
    expect(reloaded.cardOpen).toBe(false);
    expect(reloaded.cardShown).toBe(false);
    expect(reloaded.draft).toEqual({ face: "meh", text: "A's words" });
    expect(reloaded.saved).toBeNull();
    expect(rawParked(c.storage)).toEqual([]);
    expect(changes[0]).toBe(true);
    expect(c.writes).toEqual([{ target: mine, note: { face: "meh", text: "A's words" } }]);
    expect(reloaded.busy).toBe(true);
    // Recovered again (a second answer): no parked note of it, nothing happens.
    const count = changes.length;
    reloaded.recovered(mine);
    expect(changes).toHaveLength(count);
    expect(c.writes).toHaveLength(1);
    await c.settle("saved");
    expect(reloaded.saved).toMatchObject({ face: "meh", text: "A's words" });
    expect(reloaded.cardShown).toBe(false);
    expect(stored(c.storage).owed).toEqual([]);
    expect(c.notices).toEqual([]);
  });

  it("a recovered focus says once that a session's unsaved words are dropped, as adopt does", () => {
    const c = host();
    const first = new FocusNoteStore(c.h);
    first.focusStarted(focusA);
    first.setDraft(null, "A's words");
    const reloaded = new FocusNoteStore(c.h);
    reloaded.ended(target({ sessionId: B }));
    reloaded.setDraft(null, "B's unsaved");
    reloaded.recovered(target({ sessionId: A }));
    expect(c.notices).toEqual([DROPPED_NOTE_NOTICE]);
    expect(reloaded.draft).toEqual({ face: null, text: "A's words" });
  });

  it("hears that the retry wrote lines, and with nothing owed writes nothing", () => {
    const c = host();
    const store = new FocusNoteStore(c.h);
    store.ended(target());
    store.setDraft(null, "words");
    const before = c.storage.load(FOCUS_NOTE_KEY);
    const listener = vi.fn();
    store.onChange(listener);
    store.linesWritten([target().sessionId]);
    expect(listener).not.toHaveBeenCalled();
    expect(c.writes).toEqual([]);
    expect(c.storage.load(FOCUS_NOTE_KEY)).toEqual(before);
  });
});

describe("FocusNoteStore — the automatic writes (0.7.5)", () => {
  const A = "s0000000a1";
  const B = "s0000000b2";
  const focusA = open({ sessionId: A, startMs: at(11, 0) });
  const focusB = open({ sessionId: B, startMs: at(11, 30) });
  const endA = target({ sessionId: A, startMs: at(11, 0), endMs: at(11, 25) });
  const endB = target({ sessionId: B, startMs: at(11, 30), endMs: at(11, 55) });
  const words = (face: FocusNote["face"], text: string): FocusNote => ({ face, text });
  /** Let queued writes and follow-ons start. */
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  /** A host that records what the store had kept on this device at each write. */
  function watched(enabled = true) {
    const c = host(enabled);
    const owedAtWrite: unknown[] = [];
    const h: FocusNoteHost = {
      ...c.h,
      write: (t, note, moved) => {
        owedAtWrite.push(stored(c.storage).owed);
        return c.h.write(t, note, moved);
      },
    };
    return { ...c, h, owedAtWrite };
  }
  const RESULTS: NoteWriteResult[] = [
    "saved",
    "unchanged",
    "waiting",
    "no-file",
    "missing",
    "failed",
  ];

  describe("at a counted end", () => {
    it("writes the box's words, Saved or not, inside ended, owed first; the card shows Saving… then Saved", async () => {
      const c = watched();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "stuck on\nrefs");
      store.ended(endA);
      // Started inside ended, before it returned: nothing can land in between.
      const note = words("meh", "stuck on / refs");
      expect(c.writes).toEqual([{ target: endA, note }]);
      // The owed note was on this device before the write began.
      expect(c.owedAtWrite).toEqual([[{ target: endA, note, waiting: false, tried: 0 }]]);
      expect(store.cardShown).toBe(true);
      expect(store.view(moment)?.status).toBe("Saving…");
      await c.settle("saved");
      expect(store.view(moment)).toMatchObject({
        status: `Saved ${noteTime(moment, at(10, 30))}`,
        written: true,
        dirty: false,
      });
      expect(store.saved).toMatchObject(note);
      expect(store.draft).toEqual(note);
      expect(stored(c.storage).owed).toEqual([]);
      expect(c.notices).toEqual([]);
    });

    it("writes what is in the box at the end, not what Save kept, and nothing for a box emptied after a Save", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("smile", "first");
      store.saveKept({ face: "smile", text: "first" });
      store.setDraft("smile", "first, then more");
      store.ended(endA);
      expect(c.writes).toEqual([{ target: endA, note: words("smile", "first, then more") }]);
      await c.settle("saved");
      const d = host();
      const emptied = new FocusNoteStore(d.h);
      emptied.focusStarted(focusA);
      emptied.setDraft("smile", "first");
      emptied.saveKept({ face: "smile", text: "first" });
      emptied.setDraft(null, "");
      emptied.ended(endA);
      expect(d.writes).toEqual([]);
      expect(stored(d.storage).owed).toEqual([]);
    });

    it("never writes a kept note of another session: it is parked, untouched", () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "A's words");
      store.ended(endB);
      expect(c.writes).toEqual([]);
      expect(stored(c.storage).owed).toEqual([]);
      expect(stored(c.storage).parked).toEqual([
        expect.objectContaining({ sessionId: A, draft: words("meh", "A's words"), free: false }),
      ]);
      expect(store.draft).toEqual(EMPTY);
    });

    it("writes nothing with the setting off, or with no log folder", () => {
      const off = host(false);
      const quiet = new FocusNoteStore(off.h);
      quiet.focusStarted(focusA);
      quiet.setDraft(null, "words");
      quiet.ended(endA);
      expect(off.writes).toEqual([]);
      expect(quiet.draft).toEqual(words(null, "words"));
      const none = host();
      const noFolder = new FocusNoteStore(none.h);
      noFolder.focusStarted(open({ sessionId: A, logs: false }));
      noFolder.setDraft(null, "words");
      noFolder.ended(target({ sessionId: A, path: null, logged: "none" }));
      expect(none.writes).toEqual([]);
      expect(stored(none.storage).owed).toEqual([]);
    });

    it("says nothing for any result; keeps the note owed until one of its writes lands", async () => {
      for (const result of RESULTS) {
        const c = host();
        const store = new FocusNoteStore(c.h);
        store.focusStarted(focusA);
        store.setDraft(null, "words");
        store.ended(endA);
        await c.settle(result);
        expect(c.notices, result).toEqual([]);
        const owed = stored(c.storage).owed;
        if (result === "saved" || result === "unchanged" || result === "missing") {
          expect(owed, result).toEqual([]);
        } else {
          expect(owed, result).toEqual([
            {
              target: endA,
              note: words(null, "words"),
              waiting: result === "waiting",
              tried: at(10, 30),
            },
          ]);
        }
      }
    });

    it("shows an owed note waiting for its line, and a failed one as not saved", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "words");
      store.ended(endA);
      await c.settle("waiting");
      expect(store.view(moment)).toMatchObject({
        status: NOTE_WAITING_STATUS,
        statusTitle: NOTE_WAITING_TITLE,
        written: false,
      });
      const d = host();
      const failed = new FocusNoteStore(d.h);
      failed.focusStarted(focusA);
      failed.setDraft(null, "words");
      failed.ended(endA);
      await d.settle("failed");
      expect(failed.view(moment)).toMatchObject({ status: "Not saved", saveActive: true });
    });

    it("keeps an earlier write's failure quiet after the card moved on, when it was automatic", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "words");
      store.ended(endA);
      store.focusStarted(focusB);
      store.ended(endB);
      await c.settle("failed");
      expect(c.notices).toEqual([]);
      expect(stored(c.storage).owed).toEqual([
        expect.objectContaining({ target: endA, waiting: false, tried: at(10, 30) }),
      ]);
    });

    it("tries a failed note again at the next end and the next start, never a waiting one", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "A's words");
      store.ended(endA);
      await c.settle("failed");
      store.focusStarted(focusB);
      expect(c.writes).toHaveLength(2);
      expect(c.writes[1]).toEqual({ target: endA, note: words(null, "A's words") });
      await c.settle("no-file");
      store.ended(endB);
      expect(c.writes).toHaveLength(3);
      expect(c.writes[2]).toEqual({ target: endA, note: words(null, "A's words") });
      await c.settle("waiting");
      // Waiting: only linesWritten or flushOwed try it again.
      store.focusStarted(open({ sessionId: "s0000000c3" }));
      store.ended(target({ sessionId: "s0000000c3" }));
      expect(c.writes).toHaveLength(3);
      store.linesWritten([A]);
      expect(c.writes).toHaveLength(4);
      await c.settle("saved");
      expect(stored(c.storage).owed).toEqual([]);
    });
  });

  describe("owed notes", () => {
    it("writes a waiting note once its line lands, and only for its own session", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "words");
      store.ended(endA);
      await c.settle("waiting");
      store.linesWritten([B]);
      expect(c.writes).toHaveLength(1);
      store.linesWritten([A, B]);
      expect(c.writes).toHaveLength(2);
      // A second batch while it runs starts nothing more.
      store.linesWritten([A]);
      store.flushOwed();
      expect(c.writes).toHaveLength(2);
      await c.settle("saved");
      expect(store.saved).toMatchObject(words(null, "words"));
      expect(store.view(moment)?.written).toBe(true);
      expect(stored(c.storage).owed).toEqual([]);
    });

    it("stops waiting when the retry after its line landed fails, so ends and starts try it again", async () => {
      for (const result of ["failed", "no-file"] as const) {
        const c = host();
        const store = new FocusNoteStore(c.h);
        store.focusStarted(focusA);
        store.setDraft(null, "words");
        store.ended(endA);
        await c.settle("waiting");
        expect(stored(c.storage).owed, result).toEqual([
          expect.objectContaining({ waiting: true }),
        ]);
        store.linesWritten([A]);
        expect(c.writes, result).toHaveLength(2);
        await c.settle(result);
        expect(stored(c.storage).owed, result).toEqual([
          expect.objectContaining({ target: endA, waiting: false }),
        ]);
        // No longer waiting: the next start tries it again.
        store.focusStarted(focusB);
        expect(c.writes, result).toHaveLength(3);
        expect(c.writes[2], result).toEqual({ target: endA, note: words(null, "words") });
      }
    });

    it("never lets a retried note replace words the user changed after the end", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "at the end");
      store.ended(endA);
      await c.settle("waiting");
      store.setDraft(null, "changed since");
      store.linesWritten([A]);
      await c.settle("saved");
      expect(store.saved).toMatchObject(words(null, "at the end"));
      expect(store.draft).toEqual(words(null, "changed since"));
      expect(store.view(moment)?.status).toBe("Not saved");
      // Untouched words are the note, and take it.
      const d = host();
      const same = new FocusNoteStore(d.h);
      same.focusStarted(focusA);
      same.setDraft(null, "at the end");
      same.ended(endA);
      await d.settle("waiting");
      same.linesWritten([A]);
      await d.settle("saved");
      expect(same.draft).toEqual(words(null, "at the end"));
      expect(same.view(moment)?.dirty).toBe(false);
    });

    it("a user Save replaces the owed note: a Save while the line is queued is written when it lands", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "at the end");
      store.ended(endA);
      await c.settle("waiting");
      store.setDraft("smile", "better words");
      const saving = store.save(endA, words("smile", "better words"));
      expect(stored(c.storage).owed).toEqual([
        expect.objectContaining({ note: words("smile", "better words"), waiting: true }),
      ]);
      await c.settle("waiting");
      await saving;
      expect(stored(c.storage).owed).toEqual([
        expect.objectContaining({ note: words("smile", "better words"), waiting: true }),
      ]);
      store.linesWritten([A]);
      expect(c.writes[2]).toEqual({ target: endA, note: words("smile", "better words") });
      await c.settle("saved");
      expect(stored(c.storage).owed).toEqual([]);
      expect(store.saved).toMatchObject(words("smile", "better words"));
    });

    it("a user Save of an empty note takes the owed note away: an owed note is never empty", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "at the end");
      store.ended(endA);
      await c.settle("waiting");
      store.setDraft(null, "");
      const saving = store.save(endA, EMPTY);
      expect(stored(c.storage).owed).toEqual([]);
      await c.settle("waiting");
      await saving;
      expect(stored(c.storage).owed).toEqual([]);
      // The line lands later: nothing is written over the empty Save.
      store.linesWritten([A]);
      store.flushOwed();
      expect(c.writes).toHaveLength(2);
    });

    it("a Clear, a Clear of typed words, and a Fix take the owed note away, so no retry writes it back", async () => {
      // Clear with a note in the log (asked first): gone at the click.
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "words");
      store.ended(endA);
      await c.settle("waiting");
      const clearing = store.clear(endA);
      expect(stored(c.storage).owed).toEqual([]);
      await c.settle("waiting");
      await clearing;
      store.linesWritten([A]);
      store.flushOwed();
      expect(c.writes).toHaveLength(2);
      // Clear with nothing in the log: only the draft, and the owed note.
      const d = host();
      const typed = new FocusNoteStore(d.h);
      typed.focusStarted(focusA);
      typed.setDraft(null, "words");
      typed.ended(endA);
      await d.settle("failed");
      typed.clearDraft();
      expect(stored(d.storage).owed).toEqual([]);
      expect(typed.draft).toEqual(EMPTY);
      typed.flushOwed();
      expect(d.writes).toHaveLength(1);
      // A Fix of the line, of the target's session or another's.
      const e = host();
      const fixed = new FocusNoteStore(e.h);
      fixed.focusStarted(focusA);
      fixed.setDraft(null, "A's words");
      fixed.ended(endA);
      await e.settle("failed");
      fixed.focusStarted(focusB);
      await e.settle("failed");
      // B's end tries A's failed note again (a third write, in flight).
      fixed.ended(endB);
      expect(e.writes).toHaveLength(3);
      fixed.lineEdited(B, null);
      fixed.lineEdited(A, words("frown", "fixed by hand"));
      expect(stored(e.storage).owed).toEqual([]);
      await e.settle("failed");
      fixed.flushOwed();
      fixed.focusStarted(open({ sessionId: "s0000000c3" }));
      expect(stored(e.storage).owed).toEqual([]);
      expect(e.writes).toHaveLength(3);
    });

    it("removes an owed note only when the note that landed is the one owed", async () => {
      // The follow-on runs after "unchanged" as after "saved": both mean the
      // line holds a note now.
      for (const result of ["saved", "unchanged"] as const) {
        const c = host();
        const store = new FocusNoteStore(c.h);
        store.focusStarted(focusA);
        store.setDraft(null, "first");
        store.ended(endA);
        // A Save of other words while the automatic write runs is refused (one
        // write per session) but replaces the owed note: the follow-on writes it.
        store.setDraft(null, "second");
        expect(await store.save(endA, words(null, "second")), result).toBeNull();
        await c.settle(result);
        expect(stored(c.storage).owed, result).toEqual([
          expect.objectContaining({ note: words(null, "second") }),
        ]);
        await flush();
        expect(c.writes[1], result).toEqual({ target: endA, note: words(null, "second") });
        await c.settle("saved");
        expect(stored(c.storage).owed, result).toEqual([]);
      }
    });

    it("a write that lands ends the wait: newer words owed while it ran are written by the follow-on", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "first");
      store.ended(endA);
      await c.settle("waiting");
      // A Save while the line is queued: written now, still owed and waiting.
      store.setDraft(null, "second");
      const saving = store.save(endA, words(null, "second"));
      // A second Save while that one runs is refused, and replaces the owed note.
      store.setDraft(null, "third");
      expect(await store.save(endA, words(null, "third"))).toBeNull();
      expect(stored(c.storage).owed).toEqual([
        expect.objectContaining({ note: words(null, "third"), waiting: true }),
      ]);
      // "second" landed: the line is in its file, so "third" waits for nothing.
      await c.settle("saved");
      await saving;
      await flush();
      expect(c.writes[2]).toEqual({ target: endA, note: words(null, "third") });
      // Stored as no longer waiting: an unload now leaves it to the day window.
      expect(stored(c.storage).owed).toEqual([
        expect.objectContaining({ note: words(null, "third"), waiting: false }),
      ]);
      expect(store.view(moment)?.status).not.toBe(NOTE_WAITING_STATUS);
      await c.settle("saved");
      expect(stored(c.storage).owed).toEqual([]);
      expect(store.saved).toMatchObject(words(null, "third"));
    });

    it("never lets the follow-on replace words the user typed after the note it writes", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "first");
      store.ended(endA);
      store.setDraft(null, "second");
      expect(await store.save(endA, words(null, "second"))).toBeNull();
      // Typed while the first write runs, after the refused Save.
      store.setDraft(null, "third");
      await c.settle("saved");
      await flush();
      expect(c.writes[1]).toEqual({ target: endA, note: words(null, "second") });
      await c.settle("saved");
      expect(store.saved).toMatchObject(words(null, "second"));
      expect(store.draft).toEqual(words(null, "third"));
      expect(store.view(moment)?.dirty).toBe(true);
    });

    it("writes every owed note again at layout-ready, and drops a failed one past the day window, never a waiting one", async () => {
      const c = host();
      const recent = vi.fn((ms: number) => ms >= at(0, 0, 3));
      const h: FocusNoteHost = { ...c.h, recentDay: recent };
      const old = target({ sessionId: "s0000000d4", startMs: at(9, 0, 1), endMs: at(9, 25, 1) });
      const late = target({ sessionId: "s0000000e5", startMs: at(9, 0, 1), endMs: at(9, 25, 1) });
      c.storage.save(FOCUS_NOTE_KEY, {
        target: null,
        cardOpen: false,
        draft: EMPTY,
        saved: null,
        owed: [
          { target: old, note: words(null, "old, failed"), waiting: false, tried: at(9, 30, 1) },
          { target: late, note: words(null, "old, waiting"), waiting: true, tried: at(9, 30, 1) },
          { target: endA, note: words(null, "never tried"), waiting: false, tried: 0 },
        ],
      });
      const store = new FocusNoteStore(h);
      store.flushOwed();
      // The failed one went; the waiting one and the one never tried (its end
      // is today) are written.
      expect(stored(c.storage).owed.map((o) => o.target.sessionId)).toEqual(["s0000000e5", A]);
      expect(recent).toHaveBeenCalledWith(at(9, 30, 1));
      expect(recent).toHaveBeenCalledWith(endA.endMs);
      expect(c.writes.map((w) => w.note)).toEqual([words(null, "old, waiting")]);
      await c.settle("saved");
      await flush();
      expect(c.writes.map((w) => w.note)).toEqual([
        words(null, "old, waiting"),
        words(null, "never tried"),
      ]);
      await c.settle("saved");
      expect(stored(c.storage).owed).toEqual([]);
      expect(c.notices).toEqual([]);
    });

    it("stores the drop at layout-ready, also when nothing is written after it", () => {
      const c = host();
      const h: FocusNoteHost = { ...c.h, recentDay: (ms) => ms >= at(0, 0, 3) };
      const old = target({ sessionId: "s0000000d4", startMs: at(9, 0, 1), endMs: at(9, 25, 1) });
      c.storage.save(FOCUS_NOTE_KEY, {
        target: null,
        cardOpen: false,
        draft: EMPTY,
        saved: null,
        owed: [{ target: old, note: words(null, "old"), waiting: false, tried: at(9, 30, 1) }],
      });
      const store = new FocusNoteStore(h);
      store.flushOwed();
      expect(c.writes).toEqual([]);
      // A reload reads it gone.
      expect(stored(c.storage).owed).toEqual([]);
    });

    it("writes an owed note again after a reload mid-write: it was stored before the write began", async () => {
      const c = host();
      const first = new FocusNoteStore(c.h);
      first.focusStarted(focusA);
      first.setDraft(null, "words");
      first.ended(endA);
      expect(c.writes).toHaveLength(1);
      first.dispose();
      const reloaded = new FocusNoteStore(c.h);
      // The old write settles late, silently, and stores nothing.
      await c.settle("saved");
      expect(stored(c.storage).owed).toHaveLength(1);
      reloaded.flushOwed();
      expect(c.writes).toHaveLength(2);
      await c.settle("unchanged");
      expect(stored(c.storage).owed).toEqual([]);
      expect(c.notices).toEqual([]);
    });

    it("starts nothing once disposed: no follow-on, no retry", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      store.setDraft(null, "words");
      const saving = store.save(target(), words(null, "words"));
      store.setDraft(null, "words, more");
      store.focusStarted(focusA);
      store.dispose();
      await c.settle("saved");
      await saving;
      await flush();
      store.flushOwed();
      store.linesWritten([ID]);
      expect(c.writes).toHaveLength(1);
    });

    it("starts no write from a hook called after dispose: a focus start or an end", () => {
      // The session before's unsaved words, at a start after unload.
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      store.setDraft(null, "unsaved words");
      store.dispose();
      store.focusStarted(focusA);
      expect(c.writes).toEqual([]);
      // A running focus's box, at an end after unload.
      const d = host();
      const running = new FocusNoteStore(d.h);
      running.focusStarted(focusA);
      running.setDraft(null, "box words");
      running.dispose();
      running.ended(endA);
      expect(d.writes).toEqual([]);
    });
  });

  describe("the session before's unsaved words, at a focus start", () => {
    it("are owed before the write starts, and written with the session's own draft as what was typed", async () => {
      const c = watched();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      store.setDraft("meh", "half a thought");
      store.focusStarted(focusA);
      const note = words("meh", "half a thought");
      expect(c.owedAtWrite).toEqual([[{ target: target(), note, waiting: false, tried: 0 }]]);
      // Typed into the running box while the write runs: untouched when it lands.
      store.setDraft("smile", "the focus's own words");
      await c.settle("saved");
      expect(store.draft).toEqual(words("smile", "the focus's own words"));
      expect(stored(c.storage).draft).toEqual(note);
      expect(stored(c.storage).saved).toMatchObject(note);
      expect(stored(c.storage).kept).toBeNull(); // read back parked
      expect(stored(c.storage).parked).toEqual([
        expect.objectContaining({ sessionId: A, draft: words("smile", "the focus's own words") }),
      ]);
    });

    it("say nothing for any result, and a failure keeps the words as the session's draft", async () => {
      for (const result of RESULTS) {
        const c = host();
        const store = new FocusNoteStore(c.h);
        store.ended(target());
        store.setDraft(null, "words");
        store.focusStarted(focusA);
        await c.settle(result);
        expect(c.notices, result).toEqual([]);
        expect(stored(c.storage).draft, result).toEqual(words(null, "words"));
        // The focus writes no line: the session's card holds the words still.
        store.focusClosed(A);
        expect(store.draft, result).toEqual(words(null, "words"));
        // Its next end says nothing of them either: they are written or owed —
        // except when the line was gone ("missing"): then they are dropped.
        store.ended(target({ sessionId: OTHER }));
        expect(c.notices, result).toEqual(result === "missing" ? [DROPPED_NOTE_NOTICE] : []);
      }
    });

    it("are not written when they are the note being written, or the note owed, or with the setting off", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      store.setDraft(null, "words");
      const saving = store.save(target(), words(null, "words"));
      store.focusStarted(focusA);
      expect(c.writes).toHaveLength(1);
      await c.settle("saved");
      await saving;
      expect(c.writes).toHaveLength(1);
      const off = host(false);
      const quiet = new FocusNoteStore(off.h);
      quiet.ended(target());
      quiet.setDraft(null, "words");
      quiet.focusStarted(focusA);
      expect(off.writes).toEqual([]);
      expect(stored(off.storage).draft).toEqual(words(null, "words"));
      // A session with no log folder has no line to write to.
      const none = host();
      const unlogged = new FocusNoteStore(none.h);
      unlogged.ended(target({ logged: "none" }));
      unlogged.setDraft(null, "words");
      unlogged.focusStarted(focusA);
      expect(none.writes).toEqual([]);
      expect(stored(none.storage).owed).toEqual([]);
      expect(stored(none.storage).draft).toEqual(words(null, "words"));
    });

    it("wait behind a Save in flight: left owed after a failure, marked waiting after waiting", async () => {
      for (const result of ["failed", "waiting"] as const) {
        const c = host();
        const store = new FocusNoteStore(c.h);
        store.ended(target());
        store.setDraft(null, "words");
        const saving = store.save(target(), words(null, "words"));
        store.setDraft(null, "words, and more");
        store.focusStarted(focusA);
        expect(c.writes, result).toHaveLength(1);
        await c.settle(result);
        await saving;
        await flush();
        expect(c.writes, result).toHaveLength(1);
        expect(stored(c.storage).owed, result).toEqual([
          {
            target: target(),
            note: words(null, "words, and more"),
            waiting: result === "waiting",
            tried: at(10, 30),
          },
        ]);
        // Nothing is said during a focus, a user Save's failure included
        // (review round 1): the words are owed and tried again.
        expect(c.notices, result).toEqual([]);
      }
    });

    it("replace an older owed note of that session", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft(null, "at the end");
      store.ended(endA);
      await c.settle("failed");
      store.setDraft(null, "at the end, and later");
      store.focusStarted(focusB);
      expect(stored(c.storage).owed).toEqual([
        { target: endA, note: words(null, "at the end, and later"), waiting: false, tried: 0 },
      ]);
      expect(c.writes[1]).toEqual({ target: endA, note: words(null, "at the end, and later") });
      // (f) started no second write for it.
      expect(c.writes).toHaveLength(2);
      await c.settle("saved");
      expect(stored(c.storage).owed).toEqual([]);
    });

    it("never touch a parked or kept note, and a free note still carries at the same start", () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(target());
      store.setDraft(null, "the session's words");
      store.focusStarted(focusA);
      store.setDraft("frown", "A's words");
      store.focusClosed(A);
      store.setDraft(null, "the session's words, more");
      store.focusStarted(focusB);
      expect(c.writes.map((w) => w.note)).toEqual([words(null, "the session's words")]);
      // The first write runs; the newer words are owed behind it.
      expect(stored(c.storage).owed).toEqual([
        expect.objectContaining({ note: words(null, "the session's words, more") }),
      ]);
      expect(store.draft).toEqual(words("frown", "A's words"));
      expect(store.running?.sessionId).toBe(B);
    });
  });

  describe("notes of focuses that wrote no line", () => {
    it("carry into the next focus and are written at its end (Reset, Skip under a minute, a sleep discard, a recovery Discard)", async () => {
      // Reset running / Skip under a minute / sleep discard: focusClosed(A), then B.
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "A's words");
      store.focusClosed(A);
      store.focusStarted(focusB);
      store.ended(endB);
      expect(c.writes).toEqual([{ target: endB, note: words("meh", "A's words") }]);
      // A recovery Discard after a reload: the parked note is freed, then carried.
      const d = host();
      const first = new FocusNoteStore(d.h);
      first.focusStarted(focusA);
      first.setDraft("meh", "A's words");
      const reloaded = new FocusNoteStore(d.h);
      reloaded.focusClosed(A);
      reloaded.focusStarted(focusB);
      reloaded.ended(endB);
      expect(d.writes).toEqual([{ target: endB, note: words("meh", "A's words") }]);
    });

    it("joined at one start, are written as one note at the end", () => {
      // A's note parked at a reload, freed by the dialog's Discard, beside C's
      // freed by a focus under a minute: two free at B's start.
      const c = host();
      const first = new FocusNoteStore(c.h);
      first.focusStarted(focusA);
      first.setDraft("meh", "A's words");
      const reloaded = new FocusNoteStore(c.h);
      reloaded.focusStarted(open({ sessionId: "s0000000c3", startMs: at(11, 10) }));
      reloaded.setDraft("smile", "C's words");
      reloaded.focusClosed("s0000000c3");
      reloaded.focusClosed(A);
      reloaded.focusStarted(focusB);
      reloaded.ended(endB);
      expect(c.writes).toEqual([{ target: endB, note: words("smile", "A's words / C's words") }]);
    });

    it("a dialog closed with no answer: the next focus starts empty, and Log it later writes A's note on A's line", async () => {
      const c = host();
      const first = new FocusNoteStore(c.h);
      first.focusStarted(focusA);
      first.setDraft("meh", "A's words");
      // Reload; "later"; a new focus.
      const reloaded = new FocusNoteStore(c.h);
      reloaded.focusStarted(focusB);
      expect(reloaded.draft).toEqual(EMPTY);
      reloaded.ended(endB);
      expect(c.writes).toEqual([]);
      // At a later start, Log it.
      reloaded.recovered(endA);
      expect(c.writes).toEqual([{ target: endA, note: words("meh", "A's words") }]);
      expect(reloaded.cardShown).toBe(false);
      await c.settle("saved");
      expect(stored(c.storage).parked).toEqual([]);
    });

    it("a recovered session with the setting off, or under a folder-less line, writes nothing", () => {
      const c = host(false);
      const first = new FocusNoteStore(c.h);
      first.focusStarted(focusA);
      first.setDraft(null, "words");
      const reloaded = new FocusNoteStore(c.h);
      reloaded.recovered(endA);
      expect(c.writes).toEqual([]);
      expect(reloaded.draft).toEqual(words(null, "words"));
    });
  });

  describe("the startup look (settleParked)", () => {
    /** No line of the session anywhere: the look may free its note. */
    const noLine = () => Promise.resolve(false);
    function reloadWithParked(sessionIds: string[]) {
      const c = host();
      for (const id of sessionIds) {
        const run = new FocusNoteStore(c.h);
        run.focusStarted(open({ sessionId: id, startMs: at(11, 0) }));
        run.setDraft(null, `${id}'s words`);
        run.dispose();
      }
      return { c, store: new FocusNoteStore(c.h) };
    }

    it("writes a found line's note there, with no card — unfinished or not, before the dialog", async () => {
      const { c, store } = reloadWithParked([A]);
      const find = vi.fn(() => Promise.resolve(endA));
      await store.settleParked({
        find,
        exists: noLine,
        unfinished: () => true,
        stillWanted: () => true,
      });
      expect(find).toHaveBeenCalledWith(A, at(11, 0));
      expect(c.writes).toEqual([{ target: endA, note: words(null, `${A}'s words`) }]);
      expect(store.target).toEqual(endA);
      expect(store.cardShown).toBe(false);
      expect(stored(c.storage).parked).toEqual([]);
      // The dialog asks again anyway (a line the look could not reach): its
      // Discard frees nothing, its Log it writes nothing more.
      store.focusClosed(A);
      store.recovered(endA);
      store.focusStarted(focusB);
      expect(store.draft).toEqual(EMPTY);
      expect(c.writes).toHaveLength(1);
    });

    it("writes to a queued line as owed, waiting for it", async () => {
      const { c, store } = reloadWithParked([A]);
      const queued = { ...endA, logged: "queued" as const };
      await store.settleParked({
        exists: noLine,
        find: () => Promise.resolve(queued),
        unfinished: () => false,
        stillWanted: () => true,
      });
      expect(c.writes).toEqual([{ target: queued, note: words(null, `${A}'s words`) }]);
      await c.settle("waiting");
      expect(stored(c.storage).owed).toEqual([expect.objectContaining({ waiting: true })]);
    });

    it("leaves an unfinished session's note for the dialog, frees one whose session writes no line, and keeps one whose search threw", async () => {
      const C = "s0000000c3";
      const { c, store } = reloadWithParked([A, B, C]);
      const failed = vi.fn();
      await store.settleParked({
        exists: noLine,
        find: (id) => (id === C ? Promise.reject(new Error("read")) : Promise.resolve(null)),
        unfinished: (id) => id === A,
        stillWanted: () => true,
        failed,
      });
      expect(failed).toHaveBeenCalledWith(C, expect.any(Error));
      expect(stored(c.storage).parked).toEqual([
        expect.objectContaining({ sessionId: A, free: false }),
        expect.objectContaining({ sessionId: B, free: true }),
        expect.objectContaining({ sessionId: C, free: false }),
      ]);
      expect(c.writes).toEqual([]);
      // Only B's words carry.
      store.focusStarted(open({ sessionId: "s0000000f6" }));
      expect(store.draft).toEqual(words(null, `${B}'s words`));
    });

    it("trusts a search's answer only for the session it asked about", async () => {
      const { c, store } = reloadWithParked([A, B]);
      // A's search answers with B's line; B's own search finds nothing.
      await store.settleParked({
        exists: noLine,
        find: (id) => Promise.resolve(id === A ? endB : null),
        unfinished: () => false,
        stillWanted: () => true,
      });
      expect(c.writes).toEqual([]);
      expect(stored(c.storage).parked).toEqual([
        expect.objectContaining({ sessionId: A, free: false }),
        expect.objectContaining({ sessionId: B, free: true }),
      ]);
    });

    it("never carries a note that is not free, so a focus started before the look carries nothing of it", () => {
      const { store } = reloadWithParked([A]);
      store.focusStarted(focusB);
      expect(store.draft).toEqual(EMPTY);
    });

    it("stops after unload", async () => {
      const { c, store } = reloadWithParked([A, B]);
      let wanted = true;
      const find = vi.fn(() => {
        wanted = false;
        return Promise.resolve(endA);
      });
      await store.settleParked({
        find,
        exists: noLine,
        unfinished: () => false,
        stillWanted: () => wanted,
      });
      expect(find).toHaveBeenCalledTimes(1);
      expect(c.writes).toEqual([]);
      expect(stored(c.storage).parked).toHaveLength(2);
    });

    it("searches nothing when unloaded before the first search", async () => {
      const { c, store } = reloadWithParked([A]);
      const find = vi.fn(() => Promise.resolve(endA));
      await store.settleParked({
        find,
        exists: noLine,
        unfinished: () => false,
        stillWanted: () => false,
      });
      expect(find).not.toHaveBeenCalled();
      expect(c.writes).toEqual([]);
    });

    it("never frees a note whose session has a line it cannot land on, across startups (review round 1)", async () => {
      // A's line is in the log but its times cannot be read: find says null,
      // exists says yes. Run 2: A is unfinished (the dialog's skip then
      // forgets it). Run 3: A is no longer unfinished.
      const { c, store } = reloadWithParked([A]);
      const look = (unfinished: boolean) => ({
        find: () => Promise.resolve(null),
        exists: () => Promise.resolve(true),
        unfinished: () => unfinished,
        stillWanted: () => true,
      });
      await store.settleParked(look(true));
      store.dispose();
      const run3 = new FocusNoteStore(c.h);
      await run3.settleParked(look(false));
      expect(stored(c.storage).parked).toEqual([
        expect.objectContaining({ sessionId: A, free: false }),
      ]);
      // B's box stays empty, and B's end writes nothing of A's.
      run3.focusStarted(focusB);
      expect(run3.draft).toEqual(EMPTY);
      run3.ended(endB);
      expect(c.writes).toEqual([]);
    });

    it("keeps a note parked when the line search that would free it throws", async () => {
      const { c, store } = reloadWithParked([A]);
      const failed = vi.fn();
      await store.settleParked({
        find: () => Promise.resolve(null),
        exists: () => Promise.reject(new Error("read")),
        unfinished: () => false,
        stillWanted: () => true,
        failed,
      });
      expect(failed).toHaveBeenCalledWith(A, expect.any(Error));
      expect(stored(c.storage).parked).toEqual([
        expect.objectContaining({ sessionId: A, free: false }),
      ]);
    });
  });

  describe("review round 1", () => {
    it("owes a user Save in flight at a focus start that then fails, says nothing during the focus, and writes it later", async () => {
      for (const result of ["failed", "no-file", "waiting"] as const) {
        const c = host();
        const store = new FocusNoteStore(c.h);
        store.focusStarted(focusA);
        store.ended(endA);
        store.setDraft("smile", "words");
        void store.save(endA, words("smile", "words"));
        expect(c.writes, result).toHaveLength(1);
        store.focusStarted(focusB);
        // (a) owes nothing: the Save is the write in flight.
        expect(c.writes, result).toHaveLength(1);
        await c.settle(result);
        expect(c.notices, result).toEqual([]);
        expect(stored(c.storage).owed, result).toEqual([
          {
            target: endA,
            note: words("smile", "words"),
            waiting: result === "waiting",
            tried: at(10, 30),
          },
        ]);
        store.ended(endB);
        // Owed, so not dropped; and tried again unless its line is queued.
        expect(c.notices, result).toEqual([]);
        expect(c.writes, result).toHaveLength(result === "waiting" ? 1 : 2);
        store.linesWritten([A]);
        expect(c.writes[c.writes.length - 1], result).toEqual({
          target: endA,
          note: words("smile", "words"),
        });
      }
    });

    it("still says a failed Save outside a focus, as 0.7.4 does, owes nothing, and the next start writes the dirty draft", async () => {
      // Review round 2 (direction A): with no focus running a failed Save is
      // 0.7.4 again. Round 1 owed its words here.
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.ended(endA);
      store.setDraft("meh", "stuck");
      void store.save(endA, words("meh", "stuck"));
      await c.settle("failed");
      expect(c.notices).toEqual([NOTE_WRITE_MESSAGES.failed]);
      expect(stored(c.storage).owed).toEqual([]);
      expect(store.view(moment)?.status).toBe("Not saved");
      // The next start writes the unsaved words, step (a), and says nothing.
      store.focusStarted(focusB);
      expect(c.writes).toHaveLength(2);
      expect(c.writes[1]).toEqual({ target: endA, note: words("meh", "stuck") });
      expect(c.notices).toHaveLength(1);
    });

    it("parks the box's words free when the end logs no line, so the next focus that logs carries them", () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "words for A");
      store.ended({ ...endA, logged: "none" });
      expect(c.writes).toEqual([]);
      // The session's card is the hint: no words held where nothing shows them.
      expect(store.draft).toEqual(EMPTY);
      store.focusStarted(focusB);
      expect(store.draft).toEqual(words("meh", "words for A"));
      store.ended(endB);
      expect(c.notices).toEqual([]);
      expect(c.writes).toEqual([{ target: endB, note: words("meh", "words for A") }]);
    });
  });

  describe("review round 2", () => {
    const C = "s0000000c3";
    const focusC = open({ sessionId: C, startMs: at(12, 0) });

    it("owes no failed Save outside a focus: the box put back to the saved note is never overwritten later", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.setDraft("smile", "first");
      void store.save(endA, words("smile", "first"));
      await c.settle("saved");
      store.setDraft("frown", "second");
      void store.save(endA, words("frown", "second"));
      await c.settle("failed");
      expect(c.notices).toEqual([NOTE_WRITE_MESSAGES.failed]);
      expect(stored(c.storage).owed).toEqual([]);
      store.setDraft("smile", "first");
      expect(store.view(moment)?.written).toBe(true);
      store.focusStarted(focusB);
      expect(c.writes.map((w) => w.note)).toEqual([
        words("smile", "first"),
        words("frown", "second"),
      ]);
    });

    it("owes no failed Save outside a focus: a box emptied afterwards writes nothing at the next start", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.setDraft("frown", "second");
      void store.save(endA, words("frown", "second"));
      await c.settle("failed");
      store.setDraft(null, "");
      expect(store.view(moment)?.clearActive).toBe(false);
      store.focusStarted(focusB);
      expect(c.writes).toHaveLength(1);
      expect(stored(c.storage).owed).toEqual([]);
    });

    it("never owes a Save that a Fix of its line overtook while it ran", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.setDraft("smile", "x");
      void store.save(endA, words("smile", "x"));
      store.focusStarted(focusB);
      store.lineEdited(A, words("meh", "Z from Fix"));
      await c.settle("failed");
      expect(stored(c.storage).owed).toEqual([]);
      store.ended(endB);
      await flush();
      expect(c.writes).toEqual([{ target: endA, note: words("smile", "x") }]);
    });

    it("still owes a Save that failed during a focus when the Fix came before the Save began", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.lineEdited(A, words("meh", "Z from Fix"));
      store.setDraft("smile", "x");
      void store.save(endA, words("smile", "x"));
      store.focusStarted(focusB);
      await c.settle("failed");
      expect(stored(c.storage).owed).toEqual([
        expect.objectContaining({ target: endA, note: words("smile", "x") }),
      ]);
    });

    it("drops, never writes, an owed end note whose box the user emptied", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "end words");
      store.ended(endA);
      expect(c.writes).toHaveLength(1);
      await c.settle("failed");
      expect(stored(c.storage).owed).toHaveLength(1);
      // The card now shows an empty box with Clear inactive: no note.
      store.setDraft(null, "");
      expect(store.view(moment)?.clearActive).toBe(false);
      store.focusStarted(focusB);
      await flush();
      expect(c.writes).toHaveLength(1);
      expect(stored(c.storage).owed).toEqual([]);
    });

    it("drops, never writes, an owed note whose card shows Saved for other words", async () => {
      // Round 2 reached this card through `adopt`; since the check after
      // round 2, `adopt` shows the owed words instead (see the test below),
      // so the card is put back to the saved note by hand here.
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.setDraft("smile", "on the line");
      void store.save(endA, words("smile", "on the line"));
      await c.settle("saved");
      store.setDraft("meh", "second");
      // (a) owes the unsaved words and writes them: it fails.
      store.focusStarted(focusB);
      expect(c.writes).toHaveLength(2);
      await c.settle("failed");
      expect(stored(c.storage).owed).toHaveLength(1);
      // B is discarded: A's card is back, and the user puts it back.
      store.focusClosed(B);
      expect(store.view(moment)?.status).toBe("Not saved");
      store.setDraft("smile", "on the line");
      expect(store.view(moment)?.written).toBe(true);
      store.linesWritten([A]);
      await flush();
      expect(c.writes).toHaveLength(2);
      expect(stored(c.storage).owed).toEqual([]);
    });

    it("says nothing for a failed Save of the session before while a later focus runs", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.setDraft("smile", "x");
      void store.save(endA, words("smile", "x"));
      store.focusStarted(focusB);
      store.ended(endB);
      store.focusStarted(focusC);
      await c.settle("failed");
      expect(c.notices).toEqual([]);
    });

    it("leaves another session's kept note unfree at an end that logs no line", () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "A box");
      store.ended({ ...endB, logged: "none" });
      expect(rawParked(c.storage)).toEqual([
        expect.objectContaining({ sessionId: A, free: false }),
      ]);
      store.focusStarted(focusC);
      expect(store.draft).toEqual(EMPTY);
    });

    it("follows the log folder setting during a focus", () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      const changes = vi.fn();
      store.focusStarted(focusA);
      store.saveKept(words("meh", "kept"));
      expect(store.view(moment)?.status).toBe(FOCUS_SAVED_STATUS);
      store.onChange(changes);
      store.setRunningLogs(false);
      expect(changes).toHaveBeenCalledTimes(1);
      expect(store.running?.logs).toBe(false);
      expect(store.view(moment)).toMatchObject({ mode: "hint", status: "" });
      store.setRunningLogs(false);
      expect(changes).toHaveBeenCalledTimes(1);
      store.setRunningLogs(true);
      expect(store.view(moment)).toMatchObject({ mode: "form", status: FOCUS_SAVED_STATUS });
      // Outside a focus there is nothing to follow.
      store.ended(endA);
      changes.mockClear();
      store.setRunningLogs(false);
      expect(changes).not.toHaveBeenCalled();
    });
  });

  describe("check after review round 2", () => {
    const C = "s0000000c3";
    const focusC = open({ sessionId: C, startMs: at(12, 0) });

    it("shows an adopted session the words it still owes, so the next retry writes them", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "end words");
      store.ended(endA);
      await c.settle("failed");
      store.focusStarted(focusB);
      expect(c.writes).toHaveLength(2);
      await c.settle("failed");
      store.ended(endB);
      expect(c.writes).toHaveLength(3);
      await c.settle("failed");
      // The command chose A again; its line has no note.
      store.adopt(endA, null);
      expect(store.draft).toEqual(words("meh", "end words"));
      expect(store.view(moment)?.status).toBe("Not saved");
      store.focusStarted(focusC);
      expect(c.writes).toHaveLength(4);
      expect(c.writes[3]).toEqual({ target: endA, note: words("meh", "end words") });
      expect(stored(c.storage).owed).toHaveLength(1);
      expect(c.notices).toEqual([]);
    });

    it("shows an adopted session's waiting words as waiting", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.focusStarted(focusA);
      store.setDraft("meh", "end words");
      store.ended(endA);
      await c.settle("waiting");
      store.focusStarted(focusB);
      store.ended(endB);
      store.adopt(endA, words("smile", "on the line"));
      expect(store.view(moment)?.status).toBe(NOTE_WAITING_STATUS);
      store.linesWritten([A]);
      expect(c.writes[c.writes.length - 1]).toEqual({
        target: endA,
        note: words("meh", "end words"),
      });
    });

    it("owes a Save whose card moved on to another session before it failed, with no focus running", async () => {
      for (const result of ["failed", "no-file", "waiting"] as const) {
        const c = host();
        const store = new FocusNoteStore(c.h);
        store.ended(endA);
        store.setDraft("smile", "words");
        void store.save(endA, words("smile", "words"));
        store.focusStarted(focusB);
        store.ended(endB);
        expect(store.running, result).toBeNull();
        await c.settle(result);
        expect(stored(c.storage).owed, result).toEqual([
          {
            target: endA,
            note: words("smile", "words"),
            waiting: result === "waiting",
            tried: at(10, 30),
          },
        ]);
        // Kept, and said so: not "couldn't save" alone, which reads as lost.
        expect(c.notices, result).toEqual([EARLIER_NOTE_KEPT_NOTICE]);
        store.linesWritten([A]);
        expect(c.writes[c.writes.length - 1], result).toEqual({
          target: endA,
          note: words("smile", "words"),
        });
      }
    });

    it("still owes nothing for a failed Save of the card's own session with no focus running", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.setDraft("smile", "words");
      void store.save(endA, words("smile", "words"));
      await c.settle("waiting");
      expect(stored(c.storage).owed).toEqual([]);
      expect(c.notices).toEqual([NOTE_WRITE_MESSAGES.waiting]);
      expect(store.view(moment)?.status).toBe("Not saved");
    });

    it("owes nothing for a Save of the session before that a Fix overtook", async () => {
      const c = host();
      const store = new FocusNoteStore(c.h);
      store.ended(endA);
      store.setDraft("smile", "words");
      void store.save(endA, words("smile", "words"));
      store.ended(endB);
      store.lineEdited(A, words("meh", "from Fix"));
      await c.settle("failed");
      expect(stored(c.storage).owed).toEqual([]);
      expect(c.notices).toEqual([EARLIER_NOTE_FAILED_NOTICE]);
    });
  });
});

describe("readFocusNoteState — 0.7.5's notes, each read on its own", () => {
  const kept = (overrides: Record<string, unknown> = {}) => ({
    sessionId: "s0000000a1",
    startMs: at(11, 0),
    draft: { face: "meh", text: "x" },
    saved: null,
    free: true,
    ...overrides,
  });
  const owed = (overrides: Record<string, unknown> = {}) => ({
    target: target(),
    note: { face: null, text: "owed" },
    waiting: true,
    tried: 5,
    ...overrides,
  });

  it("keeps a kept, parked or owed note with no target, and a closed, empty card", () => {
    const read = readFocusNoteState({
      target: null,
      cardOpen: true,
      draft: { face: "meh", text: "orphan" },
      saved: { face: "meh", text: "x", at: 1 },
      parked: [kept()],
      owed: [owed()],
    });
    expect(read).toEqual({
      target: null,
      cardOpen: false,
      draft: EMPTY,
      saved: null,
      kept: null,
      parked: [kept()],
      owed: [owed()],
    });
  });

  it("reads a stored kept note back parked, free as it was stored", () => {
    expect(readFocusNoteState({ kept: kept({ free: false }) }).parked).toEqual([
      kept({ free: false }),
    ]);
    expect(readFocusNoteState({ kept: kept(), parked: [] }).kept).toBeNull();
    expect(readFocusNoteState({ kept: kept({ free: "yes" }) }).parked[0].free).toBe(false);
    expect(readFocusNoteState({ kept: kept({ free: undefined }) }).parked[0].free).toBe(false);
  });

  it("drops a bad note alone, and the target with it never", () => {
    const read = readFocusNoteState({
      target: target(),
      cardOpen: true,
      draft: { face: null, text: "d" },
      saved: null,
      parked: [
        kept({ sessionId: "nope" }),
        kept({ sessionId: "s0000000b2", startMs: Number.NaN }),
        kept({ sessionId: "s0000000c3", draft: { face: null, text: "" }, saved: null }),
        "junk",
        kept({ sessionId: "s0000000d4" }),
      ],
      owed: [
        owed({ target: { ...target(), sessionId: "bad" } }),
        owed({ target: { ...target(), sessionId: "s0000000e5" }, note: { face: null, text: "" } }),
        owed({ target: { ...target(), sessionId: "s0000000f6" }, note: "words" }),
        owed({ target: { ...target(), sessionId: "s0000000g7" }, waiting: "yes", tried: "now" }),
      ],
    });
    expect(read.target).toEqual(target());
    expect(read.cardOpen).toBe(true);
    expect(read.parked.map((p) => p.sessionId)).toEqual(["s0000000d4"]);
    expect(read.owed).toEqual([
      owed({ target: { ...target(), sessionId: "s0000000g7" }, waiting: false, tried: 0 }),
    ]);
    // Not arrays: none.
    expect(readFocusNoteState({ target: target(), parked: {}, owed: "x" })).toMatchObject({
      parked: [],
      owed: [],
    });
  });

  it("reads a saved note on a kept note as a session's saved note is read", () => {
    const saved = { face: "smile", text: "", at: 3 };
    expect(readFocusNoteState({ parked: [kept({ saved })] }).parked[0].saved).toEqual(saved);
    expect(
      readFocusNoteState({ parked: [kept({ saved: { face: null, text: "", at: 3 } })] }).parked[0]
        .saved
    ).toBeNull();
    expect(
      readFocusNoteState({ parked: [kept({ saved: { face: "meh", text: "y", at: "3" } })] })
        .parked[0].saved
    ).toBeNull();
    // Only a Saved note, nothing typed: still kept.
    expect(
      readFocusNoteState({ parked: [kept({ draft: { face: null, text: "" }, saved })] }).parked
    ).toHaveLength(1);
  });

  it("keeps each session once, the first read, and at most 20 of each, the newest", () => {
    const ids = Array.from({ length: 25 }, (_, i) => `s${String(i).padStart(9, "0")}`);
    const read = readFocusNoteState({
      parked: [
        kept({ sessionId: ids[0], draft: { face: null, text: "first" } }),
        kept({ sessionId: ids[0], draft: { face: null, text: "second" } }),
      ],
      owed: [
        owed({ note: { face: null, text: "first" } }),
        owed({ note: { face: null, text: "second" } }),
      ],
    });
    expect(read.parked.map((p) => p.draft.text)).toEqual(["first"]);
    expect(read.owed.map((o) => o.note.text)).toEqual(["first"]);
    const many = readFocusNoteState({
      parked: ids.map((id) => kept({ sessionId: id })),
      owed: ids.map((id) => owed({ target: { ...target(), sessionId: id } })),
    });
    expect(many.parked.map((p) => p.sessionId)).toEqual(ids.slice(5));
    expect(many.owed.map((o) => o.target.sessionId)).toEqual(ids.slice(5));
  });

  it("puts a stored kept note after the parked ones, so it counts as the newest", () => {
    const read = readFocusNoteState({
      parked: [kept({ sessionId: "s0000000b2" })],
      kept: kept({ sessionId: "s0000000a1", free: false }),
    });
    expect(read.parked.map((p) => p.sessionId)).toEqual(["s0000000b2", "s0000000a1"]);
  });
});

describe("chooseLastSession — the command's last session", () => {
  const days = ["2026-11-03", "2026-11-02"];
  const dayOf = (ms: number) => moment(ms).format("YYYY-MM-DD");
  const file = (overrides: Partial<FileNoteLine["line"]> = {}, note: FocusNote | null = null) => ({
    path: "Logs/2026-11-03-gentle-pomodoro-log.md",
    line: {
      sessionId: OTHER,
      start: "2026-11-03 11:00:00",
      end: "2026-11-03 11:25:00",
      taskName: "Other device",
      ...overrides,
    },
    note,
  });

  it("takes this device's session while no newer focus line is in the log", () => {
    expect(chooseLastSession({ store: target(), file: null, days, dayOf })).toEqual({
      kind: "store",
    });
    // The same session's line.
    const same = file({ sessionId: ID, end: "2026-11-03 10:25:00" });
    expect(chooseLastSession({ store: target(), file: same, days, dayOf }).kind).toBe("store");
    // An older line — or one ending at the same second.
    const older = file({ end: "2026-11-03 09:25:00" });
    expect(chooseLastSession({ store: target(), file: older, days, dayOf }).kind).toBe("store");
    const tie = file({ end: "2026-11-03 10:25:00" });
    expect(chooseLastSession({ store: target(), file: tie, days, dayOf }).kind).toBe("store");
    // Logged with no folder, or still waiting: no line at all.
    const none = target({ logged: "none", path: null });
    expect(chooseLastSession({ store: none, file: null, days, dayOf }).kind).toBe("store");
    // Yesterday's still counts.
    const yesterday = target({ endMs: at(23, 0, 2) });
    expect(chooseLastSession({ store: yesterday, file: null, days, dayOf }).kind).toBe("store");
  });

  it("takes the log's newer line, with its note", () => {
    const note = { face: "meh" as const, text: "from the other device" };
    expect(chooseLastSession({ store: target(), file: file({}, note), days, dayOf })).toEqual({
      kind: "file",
      target: {
        sessionId: OTHER,
        path: "Logs/2026-11-03-gentle-pomodoro-log.md",
        logged: "file",
        startMs: at(11, 0),
        endMs: at(11, 25),
        taskName: "Other device",
      },
      saved: note,
    });
  });

  it("takes the log's line over a session from before yesterday", () => {
    const old = target({ endMs: at(10, 25, 1) });
    const older = file({ end: "2026-11-01 09:00:00", start: "2026-11-01 08:35:00" });
    expect(chooseLastSession({ store: old, file: older, days, dayOf }).kind).toBe("file");
    expect(chooseLastSession({ store: old, file: null, days, dayOf })).toEqual({ kind: "none" });
  });

  it("finds none with neither, nor on a line whose times cannot be read", () => {
    expect(chooseLastSession({ store: null, file: null, days, dayOf })).toEqual({ kind: "none" });
    const broken = file({ start: "", end: "" });
    expect(chooseLastSession({ store: null, file: broken, days, dayOf })).toEqual({ kind: "none" });
    // One readable time is enough to name it.
    const half = chooseLastSession({ store: null, file: file({ start: "" }), days, dayOf });
    expect(half).toMatchObject({
      kind: "file",
      target: { startMs: at(11, 25), endMs: at(11, 25) },
    });
  });
});

describe("FocusNoteModal", () => {
  it("is held in the plugin's open dialogs only while it is open, so unload can close it", () => {
    const open = new Set<{ close(): void }>();
    const closed = vi.fn();
    const store = new FocusNoteStore(host().h);
    // A subject to show: with none the dialog closes itself (review round 1).
    store.ended(target());
    // The card reads Obsidian's global moment when it draws a time.
    vi.stubGlobal("moment", moment);
    try {
      const modal = new FocusNoteModal({} as never, store, open, closed);
      modal.open();
      expect([...open]).toEqual([modal]);
      modal.close();
      expect(open.size).toBe(0);
      expect(closed).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("main.ts wires the focus note", () => {
  // main.ts cannot be imported by a test (vitest resolves it to the built
  // main.js), so the lines that matter are read as text, comments stripped.
  const main = readFileSync(resolve(__dirname, "..", "main.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s+/g, " ");
  const onload = callbackBody(main, "override async onload() {");
  const onunload = callbackBody(main, "override onunload() {");

  it("gives the log manager the store's five methods at load, and takes them back at unload", () => {
    expect(onload).toContain(
      "this.logManager.setFocusNoteHooks({ ended: (target) => { this.focusNotes.ended(target); }, focusStarted: (open) => { this.focusNotes.focusStarted(open); }, focusClosed: (sessionId) => { this.focusNotes.focusClosed(sessionId); }, recovered: (target) => { this.focusNotes.recovered(target); }, linesWritten: (sessionIds) => { this.focusNotes.linesWritten(sessionIds); }, });"
    );
    // After both exist.
    const hooks = onload.indexOf("this.logManager.setFocusNoteHooks(");
    expect(hooks).toBeGreaterThan(onload.indexOf("this.logManager = new LogManager("));
    expect(hooks).toBeGreaterThan(onload.indexOf("this.focusNotes = new FocusNoteStore("));
    expect(onunload).toContain("this.logManager.setFocusNoteHooks(null);");
    // Before the log manager is disposed, which an end still writing outlives.
    expect(onunload.indexOf("setFocusNoteHooks(null)")).toBeLessThan(
      onunload.indexOf("this.logManager.dispose();")
    );
    // 0.7.5: the store goes quiet right after, still before the dispose.
    const quiet = onunload.indexOf("if (this.focusNotes) this.focusNotes.dispose();");
    expect(quiet).toBeGreaterThan(onunload.indexOf("setFocusNoteHooks(null)"));
    expect(quiet).toBeLessThan(onunload.indexOf("this.logManager.dispose();"));
  });

  it("tells the running focus the log folder setting each time it changes (review round 2)", () => {
    const changed = callbackBody(main, "logFolderChanged(): void {");
    expect(changed).toContain("this.focusNotes.setRunningLogs(this.logManager.keepsLog());");
  });

  it("looks for parked notes' lines after the retry and the owed notes, before the dialog (0.7.5)", () => {
    const ready = onload.slice(onload.indexOf("this.app.workspace.onLayoutReady(() => {"));
    const retry = ready.indexOf(".retryUnwrittenLines()");
    const flush = ready.indexOf("this.focusNotes.flushOwed();");
    const look = ready.indexOf("return this.settleParkedNotes();");
    const offer = ready.indexOf(".then(() => this.offerUnfinishedSessions());");
    expect(retry).toBeGreaterThan(-1);
    expect(flush).toBeGreaterThan(retry);
    expect(look).toBeGreaterThan(flush);
    expect(offer).toBeGreaterThan(look);
    // A throw in the retry, flushOwed or the look still reaches the dialog.
    const caught = ready.indexOf(".catch((e: unknown) => logger.error(");
    expect(caught).toBeGreaterThan(look);
    expect(caught).toBeLessThan(offer);
    // Offered once, from the chain only.
    expect(ready.match(/this\.offerUnfinishedSessions\(\)/g)).toHaveLength(1);
    const settle = callbackBody(main, "private async settleParkedNotes(): Promise<void> {");
    expect(settle).toContain(
      "find: (sessionId, startMs) => this.logManager.findSessionLine(sessionId, startMs),"
    );
    // The recovery skip's own "the line exists" (review round 1).
    expect(settle).toContain(
      "exists: (sessionId, startMs) => this.logManager.hasSessionLine(sessionId, startMs),"
    );
    expect(settle).toContain(
      "unfinished: (sessionId) => this.logManager.unfinishedSessions().some((s) => s.sessionId === sessionId),"
    );
    expect(settle).toContain("stillWanted: () => !this.unloaded,");
  });

  it("drops owed notes by the log's own days (0.7.5)", () => {
    const store = onload.slice(onload.indexOf("this.focusNotes = new FocusNoteStore({"));
    expect(store).toContain(
      "recentDay: (ms) => { const { dayStartHour } = this.settings; const day = logicalDate(moment(ms), dayStartHour); return ( day === logicalDate(moment(), dayStartHour) || day === logicalDateBefore(moment(), dayStartHour, 1) ); },"
    );
  });

  it("keeps the store on this device and writes through the log manager", () => {
    const store = onload.slice(onload.indexOf("this.focusNotes = new FocusNoteStore({"));
    expect(store).toContain("storage: deviceStorage(this.app),");
    expect(store).toContain("enabled: () => this.settings.focusNoteEnabled,");
    expect(store).toContain(
      "write: (target, note, moved) => this.logManager.writeSessionNote(target, note, moved),"
    );
  });

  it("offers the command only while the note is offered", () => {
    const at = onload.indexOf('id: "add-focus-note"');
    expect(at).toBeGreaterThan(-1);
    const command = onload.slice(at, onload.indexOf("this.addCommand(", at));
    expect(command).toContain("name: FOCUS_NOTE_COMMAND_NAME,");
    expect(command).toContain(
      "checkCallback: (checking: boolean) => { if (!this.settings.focusNoteEnabled) return false; if (!checking) void this.openFocusNote(); return true; },"
    );
    expect(FOCUS_NOTE_COMMAND_NAME).toBe("Add a note to the last session");
    // Beside "Open today's log".
    expect(onload.indexOf('id: "open-todays-log"')).toBeLessThan(at);
  });

  const choose = callbackBody(
    main,
    "private async chooseFocusNoteSession(stillWanted: () => boolean): Promise<boolean> {"
  );

  it("opens one dialog at a time, held among the session dialogs unload closes", () => {
    const open = callbackBody(main, "async openFocusNote(): Promise<void> {");
    expect(open.trim().startsWith("if (this.focusNoteDialog) return;")).toBe(true);
    // During a focus (0.7.5) the dialog is that focus's box: no session is
    // chosen, so no read and no "no session" Notice.
    expect(open).toContain(
      "if (this.focusNotes.running === null) { const chosen = await this.chooseFocusNoteSession( () => !this.unloaded && !this.focusNoteDialog ); if (!chosen) return; }"
    );
    expect(open.indexOf("this.focusNotes.running === null")).toBeLessThan(
      open.indexOf("new FocusNoteModal(")
    );
    expect(open).toContain(
      "const dialog = new FocusNoteModal(this.app, this.focusNotes, this.sessionDialogs, () => { if (this.focusNoteDialog === dialog) this.focusNoteDialog = null; });"
    );
    expect(open.indexOf("this.focusNoteDialog = dialog;")).toBeLessThan(
      open.indexOf("dialog.open();")
    );
    expect(choose).toContain(
      'if (choice.kind === "none") { new Notice(NO_SESSION_NOTICE); return false; }'
    );
    expect(choose).toContain("store.adopt(choice.target, choice.saved);");
    // Asked after each read: a dialog opened, or the plugin unloaded, meanwhile.
    expect(choose.match(/if \(!stillWanted\(\)\) return false;/g)).toHaveLength(2);
  });

  it("reopens the panel card for the session the command would choose (0.7.3)", () => {
    const reopen = callbackBody(main, "async reopenFocusNoteCard(): Promise<boolean> {");
    expect(reopen).toContain(
      "if (!this.settings.focusNoteEnabled) { new Notice(FOCUS_NOTE_OFF_NOTICE); return false; }"
    );
    expect(reopen).toContain(
      "const chosen = await this.chooseFocusNoteSession(() => !this.unloaded); if (!chosen) return false; this.focusNotes.openCard(); return true;"
    );
    // During a focus (0.7.5) the pencil opens that focus's box: nothing chosen
    // first, so no read and no Notice. After the setting's own check.
    const running =
      "if (this.focusNotes.running !== null) { this.focusNotes.openCard(); return true; }";
    expect(reopen).toContain(running);
    expect(reopen.indexOf("FOCUS_NOTE_OFF_NOTICE")).toBeLessThan(reopen.indexOf(running));
    expect(reopen.indexOf(running)).toBeLessThan(reopen.indexOf("chooseFocusNoteSession"));
  });

  it("chooses among today's and yesterday's sessions, as the log names its days", () => {
    const open = choose;
    expect(open).toContain(
      "days: [logicalDate(moment(), dayStartHour), logicalDateBefore(moment(), dayStartHour, 1)], dayOf: (ms) => logicalDate(moment(ms), dayStartHour),"
    );
    expect(open).toContain("const dayStartHour = this.settings.dayStartHour;");
  });
});
