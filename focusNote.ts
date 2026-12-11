import type { DeviceStorage } from "./deviceStorage";
import {
  NOTE_FACES,
  NOTE_TEXT_MAX,
  cleanNoteText,
  isSessionId,
  parseNoteValue,
  readLogTime,
  type FocusNote,
  type NoteFace,
  type SessionNoteLine,
} from "./logLine";
import type { MomentFactory } from "./momentTypes";
import { linkedTaskDisplayName } from "./taskLoader";

/**
 * The focus note (0.7.1): after a focus session ends and its line is written
 * (Stop, Skip, time-up), a small card asks how it went and keeps a face and a
 * few words on that session's line, `[Note:: meh · stuck on refs]`
 * (logLine.ts). Off by default. The card stays until the next FOCUS session
 * starts.
 *
 * During a focus (0.7.5) the box belongs to the RUNNING session, and it opens
 * only when asked — the panel's pencil, the command, the status bar menu;
 * nothing shows or speaks on its own, and the zero crossing stays silent.
 * What is in the box when the focus ends is written to that session's line
 * automatically, Saved or not (Save during a focus only marks the words kept
 * for the end); the card then opens as after any end, showing it saved. A
 * focus that writes no line (under a minute, Reset, a discard) keeps its
 * words and carries them into the next focus. And words left unsaved in the
 * last session's card are written to its line, quietly, when the next focus
 * starts.
 *
 * This module holds what is shared by every card and the command: the store
 * (one per plugin, so every open panel, the modal and the command see one
 * state), the card's state as words and switches, and the choice of "the last
 * session". No `obsidian` import: every side effect arrives through the host,
 * so the rules can be tested with a fake, as FocusTotalTracker's are.
 */

/** Shared verbatim by the settings tab and the timer panel. */
export const FOCUS_NOTE_LABEL = "Offer a focus note";

export const FOCUS_NOTE_DESC =
  "After each focus session is logged, a small card in the timer panel asks how it went and keeps a few words on that session's line in the log. During a focus, the pencil opens a small card for that session; what you write there is written on its line when it ends. Needs a log folder. Your keyboard's dictation works in the box.";

/** The Focus note page's switch for the "Last time" line (0.7.1). */
export const LAST_NOTE_SETTING_LABEL = "Show “Last time” under the task";
export const LAST_NOTE_SETTING_DESC =
  "While a task is linked, its newest note from the last 30 days shows under the task button, so you see where you left off. Only while the focus note is on.";
/** The Focus note page's button, which opens the card as the command does. */
export const FOCUS_NOTE_ACTION_DESC =
  "Open the card for the session you logged last, to add or change its note — or, during a focus, the note for that focus. Also a command.";
export const FOCUS_NOTE_OFF_NOTICE = "Turn on “Offer a focus note” first.";

/** The command's name, and the status bar menu entry's title. */
export const FOCUS_NOTE_COMMAND_NAME = "Add a note to the last session";

/** The box's placeholder: a question for the face pressed, or for none. */
export const FOCUS_NOTE_PROMPTS: Record<NoteFace | "none", string> = {
  none: "What moved forward? Where will you pick up?",
  frown: "What got in the way?",
  meh: "What would make the next one easier?",
  smile: "What went well?",
};

/** The faces' accessible names (and their hover text). */
export const FACE_LABELS: Record<NoteFace, string> = {
  frown: "Rough",
  meh: "Okay",
  smile: "Good",
};

/** What the card shows in place of the form when no log folder is set. */
export const FOCUS_NOTE_HINT = "Set a log folder to keep a short note after each focus session.";

/** Kept on this device (deviceStorage), never in data.json. */
export const FOCUS_NOTE_KEY = "gentle-pomodoro-focus-note";

/** Where a note goes: the session that just ended, as the log manager wrote it. */
export interface FocusNoteTarget {
  sessionId: string;
  /** The log file the line was written to, or would be; null with no folder. */
  path: string | null;
  /** In the file, waiting in the retry queue, or not logged (no folder). */
  logged: "file" | "queued" | "none";
  startMs: number;
  endMs: number;
  /** The last line's task name (after a 🆔 refresh), NO_TASK_LABEL for none. */
  taskName: string;
  taskPath?: string;
}

/** A focus that is open in the log manager now (startSession). Never stored. */
export interface OpenFocus {
  sessionId: string;
  startMs: number;
  /** A log folder is set, so its line can take a note: as at its start,
   *  then as the setting changes (setRunningLogs, review round 2). */
  logs: boolean;
}

/**
 * How LogManager tells the store a focus ended or began (setFocusNoteHooks).
 * Exactly one of `ended` / `focusClosed` follows each `focusStarted`, unless
 * the log manager is disposed first (then none).
 */
export interface FocusNoteHooks {
  /** A counted focus session's lines were written (or kept to retry, or not logged). */
  ended(target: FocusNoteTarget): void;
  /** A new focus opened in the log manager (not a resume). */
  focusStarted(open: OpenFocus): void;
  /** Focus `sessionId` will write no line (0.7.5): the open one discarded or
   *  under a minute, or an unfinished one answered Discard or recovered under
   *  a minute. */
  focusClosed(sessionId: string): void;
  /** "Log it" / "Log up to planned end" wrote a recovered focus's lines (0.7.5). */
  recovered(target: FocusNoteTarget): void;
  /** The retry queue wrote lines; the focus lines' Session IDs (0.7.5). */
  linesWritten(sessionIds: readonly string[]): void;
}

/** What a note write did (LogManager.writeSessionNote). */
export type NoteWriteResult = "saved" | "unchanged" | "waiting" | "no-file" | "missing" | "failed";

/** The Notice for each write that did not land. The status line says only "Not saved". */
export const NOTE_WRITE_MESSAGES: Record<
  Exclude<NoteWriteResult, "saved" | "unchanged">,
  string
> = {
  waiting: "The session's line isn't in the log yet — your note is kept. Try again in a moment.",
  "no-file": "The log file for that session isn't there, or isn't ready yet — your note is kept.",
  missing: "That session's line is no longer in the log, so the note wasn't saved.",
  failed: "Couldn't save the focus note — your note is kept.",
};

/** A dirty draft, when the next counted focus end replaces its session. */
export const DROPPED_NOTE_NOTICE = "An unsaved focus note for the session before was dropped.";

/** Clear's own words for a write that did not land: the note is still there. */
export const NOTE_CLEAR_MESSAGES: Record<
  Exclude<NoteWriteResult, "saved" | "unchanged">,
  string
> = {
  waiting: "The session's line isn't in the log yet, so there is no note to take off.",
  "no-file":
    "The log file for that session isn't there, or isn't ready yet — the note wasn't taken off.",
  missing: "That session's line is no longer in the log.",
  failed: "Couldn't take the focus note off — it is still in the log.",
};

/** A write for the session before that failed after the card moved on. */
export const EARLIER_NOTE_FAILED_NOTICE = "Couldn't save the focus note for the session before.";

/** The same, when its words are now owed (0.7.5): kept, and tried again. */
export const EARLIER_NOTE_KEPT_NOTICE =
  "Couldn't save the focus note for the session before yet — it is kept and will be tried again.";

/** A clear for the session before that failed after the card moved on. */
export const EARLIER_CLEAR_FAILED_NOTICE =
  "Couldn't take the focus note off the session before — it is still in the log.";

/**
 * The most a draft holds, in UTF-16 units. Every code point is one or two
 * units, so this keeps at least NOTE_TEXT_MAX code points and Save can still
 * say it cut the rest; it bounds what each keystroke cleans and stores, so a
 * huge paste cannot make typing slow (flattenLinks is quadratic in nesting).
 */
export const NOTE_DRAFT_MAX = NOTE_TEXT_MAX * 4;

/** A draft's words, held to NOTE_DRAFT_MAX. */
export function capDraftText(text: string): string {
  return text.length > NOTE_DRAFT_MAX ? text.slice(0, NOTE_DRAFT_MAX) : text;
}

/** The command, when there is no session to add a note to. */
export const NO_SESSION_NOTICE = "No logged focus session to add a note to yet.";

/** What is in the line, as far as this device knows. `at`: when this device
 *  saved it; null when it was read from the file. */
export interface SavedNote extends FocusNote {
  at: number | null;
}

/** The note for a focus that has no line yet (0.7.5). Kept on this device. */
export interface KeptNote {
  /** The focus it goes on; re-stamped only when carried into the next one. */
  sessionId: string;
  /** That focus's start (the startup look). */
  startMs: number;
  /** As typed. */
  draft: FocusNote;
  /** Saved during the focus: display only, as the end writes the draft. `at`
   *  is the press. */
  saved: SavedNote | null;
  /** Its session is known to write no line: it may carry into the next focus. */
  free: boolean;
}

/** A note the end wrote automatically, or the user Saved, that has not landed
 *  yet (0.7.5). */
export interface OwedNote {
  target: FocusNoteTarget;
  /** Cleaned (noteFromInput), never empty. */
  note: FocusNote;
  /** The last try said "waiting": the line is in the retry queue. */
  waiting: boolean;
  /** When the last try settled (ms), for the day window; 0 when never. */
  tried: number;
}

/** What the store keeps on this device (FOCUS_NOTE_KEY). */
export interface FocusNoteState {
  target: FocusNoteTarget | null;
  cardOpen: boolean;
  draft: FocusNote;
  saved: SavedNote | null;
  /** 0.7.5: the RUNNING focus's note only. Read back, it is parked. */
  kept: KeptNote | null;
  /** 0.7.5: notes of focuses not running that have no line yet, at most 20. */
  parked: KeptNote[];
  /** 0.7.5: one per session at most, at most 20. */
  owed: OwedNote[];
}

/** The most parked or owed notes kept; the oldest go first. */
const STORED_NOTES_MAX = 20;

const EMPTY_NOTE: FocusNote = { face: null, text: "" };

function isFace(value: unknown): value is NoteFace {
  return NOTE_FACES.includes(value as NoteFace);
}

/**
 * A note as typed, made what the line will store (§1 of the 0.7.1 spec): the
 * words cleaned (sanitizeNote), and `cut` when the cap shortened them. Words
 * typed without a face that read as one (`meh`, `smile · went fine`) are
 * given that face here, before saving — the line has no way to store them as
 * words — so what the card shows after a save is what is stored.
 */
export function noteFromInput(face: NoteFace | null, text: string): FocusNote & { cut: boolean } {
  const { text: clean, cut } = cleanNoteText(text);
  const pressed = isFace(face) ? face : null;
  if (pressed === null) {
    const read = parseNoteValue(clean);
    if (read?.face) return { face: read.face, text: read.text, cut };
  }
  return { face: pressed, text: clean, cut };
}

function sameNote(a: FocusNote, b: FocusNote): boolean {
  return a.face === b.face && a.text === b.text;
}

/**
 * Whether `draft` would change the line: it differs from `saved` once made what
 * the line stores, or the cap cut it (so Save shows what was kept). A draft that
 * IS the saved note never would, even where the cleaner would change it: a Note
 * typed by hand (`a#b`, or over the cap) is read back raw, and nothing was typed.
 */
export function noteIsDirty(draft: FocusNote, saved: FocusNote | null): boolean {
  return cleanedIsDirty(draft, noteFromInput(draft.face, draft.text), saved);
}

/** noteIsDirty with the draft's cleaned form in hand (cardView cleans it once). */
function cleanedIsDirty(
  draft: FocusNote,
  note: ReturnType<typeof noteFromInput>,
  saved: FocusNote | null
): boolean {
  const held = saved ?? EMPTY_NOTE;
  if (sameNote(draft, held)) return false;
  return note.cut || !sameNote(note, held);
}

/** One time format for the card's two lines: the app's, as "Ends 15:30" is. */
export function noteTime(moment: MomentFactory, ms: number): string {
  return moment(ms).format("LT");
}

/** The "Last time" line under the task button (0.7.1): its label's first word. */
export const LAST_NOTE_LABEL = "Last time";

/**
 * The note row's label when no "Last time" note shows (0.7.3): the row is there
 * whenever the focus note is on and the card is closed, so its two buttons —
 * the pencil and Review sessions — are always in reach.
 */
export const LAST_NOTE_EMPTY_LABEL = "Focus notes";
/** The note row's two icon buttons: their accessible names (and hover text). */
export const LAST_NOTE_EDIT_LABEL = "Note for the last session";
export const LAST_NOTE_REVIEW_LABEL = "Review sessions";
/** The card's ✕ in the panel. */
export const FOCUS_NOTE_CLOSE_LABEL = "Close";

/** 0.7.5, during a focus. The shown status words are short (the card's title
 *  row does not wrap); the full words are the status's hover `title`. */
export const FOCUS_SAVED_STATUS = "Kept for the end";
export const FOCUS_SAVED_TITLE = "Saved when this focus ends";
/** An owed note whose last try found its line still in the retry queue. */
export const NOTE_WAITING_STATUS = "Waiting for its line";
export const NOTE_WAITING_TITLE = "Saved when its line is in the log";
/** The card's session line during a focus: nothing in it moves with the clock. */
export const FOCUS_SESSION_LINE = (start: string): string => `This focus · from ${start}`;
/** The pencil's name during a focus. */
export const FOCUS_NOTE_EDIT_LABEL = "Note for this focus";
/** The status bar menu entry's title during a focus. */
export const FOCUS_NOTE_RUNNING_TITLE = "Note for this focus";

/**
 * When the linked task's newest note was, for the "Last time" label:
 * "today" and "yesterday" by the logical day of the log file it was found in
 * (`daysAgo`, as LogManager walks them, "Day starts at" counted), else the
 * line's Start as a short date in the app's language — shown, never stored.
 * The file's own logical day (`day`, YYYY-MM-DD) stands in when Start cannot
 * be read — not today's date less `daysAgo`, which is a day late after
 * midnight under "Day starts at".
 */
export function lastNoteWhen(
  moment: MomentFactory,
  daysAgo: number,
  start: string,
  day: string
): string {
  if (daysAgo <= 0) return "today";
  if (daysAgo === 1) return "yesterday";
  const seconds = readLogTime(start);
  return (seconds === null ? moment(day) : moment(seconds * 1000)).format("ll");
}

/** What a card draws: the form or the hint, its words and its switches. */
export interface CardView {
  mode: "form" | "hint";
  dirty: boolean;
  saveLabel: "Save" | "Update";
  saveActive: boolean;
  clearActive: boolean;
  /** "", "Not saved", "Saving…", "Saved", "Saved <time>", and since 0.7.5
   *  FOCUS_SAVED_STATUS (during a focus) and NOTE_WAITING_STATUS (owed, its
   *  line still queued). */
  status: string;
  /** The status's full words, for its hover `title`; "" with no status. */
  statusTitle: string;
  /** The note is in the log: the status is "Saved" or "Saved <time>". Only
   *  this draws the ✓. */
  written: boolean;
  placeholder: string;
  sessionLine: string;
}

/** The store's state a card reads (FocusNoteStore.view). With `focus` set the
 *  card is the running focus's box and `target` is ignored. */
export type CardState = {
  saved: SavedNote | null;
  draft: FocusNote;
  busy: boolean;
  /** The owed note of the target's session, if any. */
  owed?: OwedNote | null;
} & (
  | { target: FocusNoteTarget; focus?: null }
  | { target?: FocusNoteTarget | null; focus: { startMs: number; logs: boolean } }
);

/**
 * The card, from the store's state. Both empty never saves — taking a note
 * off is Clear's job, which asks first — and a face with an empty box has
 * Clear inactive (deselect the face instead). Inactive while a write runs.
 * During a focus (0.7.5) nothing is written until it ends, so the status
 * never says "Not saved": words in the box are kept for the end.
 */
export function cardView(state: CardState, moment: MomentFactory): CardView {
  const { saved, draft, busy } = state;
  const note = noteFromInput(draft.face, draft.text);
  const dirty = cleanedIsDirty(draft, note, saved);
  const placeholder = FOCUS_NOTE_PROMPTS[isFace(draft.face) ? draft.face : "none"];
  const hasNote = note.face !== null || note.text !== "";
  if (state.focus) {
    const { focus } = state;
    // With no log folder the end writes nothing (and parks the words to carry
    // on), so the hint never claims they are kept for the end.
    const kept = hasNote && focus.logs;
    return {
      mode: focus.logs ? "form" : "hint",
      dirty,
      saveLabel: saved !== null ? "Update" : "Save",
      saveActive: dirty && hasNote,
      clearActive: saved !== null || draft.text.trim() !== "",
      status: kept ? FOCUS_SAVED_STATUS : "",
      statusTitle: kept ? FOCUS_SAVED_TITLE : "",
      written: false,
      placeholder,
      sessionLine: FOCUS_SESSION_LINE(noteTime(moment, focus.startMs)),
    };
  }
  const { target, owed } = state;
  let status = "";
  let statusTitle = "";
  let written = false;
  if (busy) status = "Saving…";
  else if (owed?.waiting && sameNote(note, owed.note)) {
    status = NOTE_WAITING_STATUS;
    statusTitle = NOTE_WAITING_TITLE;
  } else if (dirty) status = "Not saved";
  else if (saved !== null) {
    status = saved.at === null ? "Saved" : `Saved ${noteTime(moment, saved.at)}`;
    written = true;
  }
  return {
    mode: target.logged === "none" ? "hint" : "form",
    dirty,
    saveLabel: saved !== null ? "Update" : "Save",
    saveActive: dirty && hasNote && !busy,
    clearActive: (saved !== null || draft.text.trim() !== "") && !busy,
    status,
    statusTitle: statusTitle || status,
    written,
    placeholder,
    sessionLine: `${noteTime(moment, target.startMs)}–${noteTime(moment, target.endMs)} · ${linkedTaskDisplayName(target.taskName)}`,
  };
}

function readTarget(raw: unknown): FocusNoteTarget | null {
  if (typeof raw !== "object" || raw === null) return null;
  const t = raw as Record<string, unknown>;
  const logged = t.logged;
  if (
    !isSessionId(t.sessionId) ||
    !(typeof t.path === "string" || t.path === null) ||
    !(logged === "file" || logged === "queued" || logged === "none") ||
    typeof t.startMs !== "number" ||
    !Number.isFinite(t.startMs) ||
    typeof t.endMs !== "number" ||
    !Number.isFinite(t.endMs) ||
    typeof t.taskName !== "string" ||
    !(t.taskPath === undefined || typeof t.taskPath === "string")
  ) {
    return null;
  }
  const target: FocusNoteTarget = {
    sessionId: t.sessionId,
    path: t.path,
    logged,
    startMs: t.startMs,
    endMs: t.endMs,
    taskName: t.taskName,
  };
  if (typeof t.taskPath === "string") target.taskPath = t.taskPath;
  return target;
}

function readNote(raw: unknown): FocusNote | null {
  if (typeof raw !== "object" || raw === null) return null;
  const n = raw as Record<string, unknown>;
  if (!(n.face === null || isFace(n.face)) || typeof n.text !== "string") return null;
  return { face: n.face, text: capDraftText(n.text) };
}

/** A saved note as stored: not empty, its `at` null or a finite number. */
function readSaved(raw: unknown): SavedNote | null {
  const savedNote = readNote(raw);
  const at = (raw as { at?: unknown } | null | undefined)?.at;
  if (
    savedNote !== null &&
    (savedNote.face !== null || savedNote.text !== "") &&
    (at === null || (typeof at === "number" && Number.isFinite(at)))
  ) {
    return { ...savedNote, at };
  }
  return null;
}

function isEmptyNote(note: FocusNote): boolean {
  return note.face === null && note.text === "";
}

/** A kept or parked note as stored; null when it is not one, or holds nothing. */
function readKept(raw: unknown): KeptNote | null {
  if (typeof raw !== "object" || raw === null) return null;
  const k = raw as Record<string, unknown>;
  if (!isSessionId(k.sessionId) || typeof k.startMs !== "number" || !Number.isFinite(k.startMs)) {
    return null;
  }
  const draft = readNote(k.draft) ?? EMPTY_NOTE;
  const saved = readSaved(k.saved);
  if (isEmptyNote(draft) && saved === null) return null;
  return { sessionId: k.sessionId, startMs: k.startMs, draft, saved, free: k.free === true };
}

function readOwed(raw: unknown): OwedNote | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const target = readTarget(o.target);
  const note = readNote(o.note);
  if (target === null || note === null || isEmptyNote(note)) return null;
  return {
    target,
    note,
    waiting: o.waiting === true,
    tried: typeof o.tried === "number" && Number.isFinite(o.tried) ? o.tried : 0,
  };
}

/** Each session once (a later duplicate is dropped), the newest STORED_NOTES_MAX. */
function oncePerSession<T>(items: readonly T[], sessionOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const id = sessionOf(item);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out.slice(-STORED_NOTES_MAX);
}

/** `note` added to a parked list: one per session, the newest STORED_NOTES_MAX. */
function withParked(parked: readonly KeptNote[], note: KeptNote): KeptNote[] {
  return [...parked.filter((p) => p.sessionId !== note.sessionId), note].slice(-STORED_NOTES_MAX);
}

/**
 * The stored state read back defensively (data from this device, but from an
 * older or a damaged run as much as this one): anything that is not what the
 * store writes is dropped. The target, the kept note, each parked note and
 * each owed note are read on their own, so a bad one is dropped alone; with
 * no target, the card is closed and holds nothing. A 0.7.4 state reads as it
 * did, with no kept, parked or owed notes. A stored kept note was running when
 * its run ended, and no focus runs at a reload: it is read back parked.
 */
export function readFocusNoteState(raw: unknown): FocusNoteState {
  const empty: FocusNoteState = {
    target: null,
    cardOpen: false,
    draft: EMPTY_NOTE,
    saved: null,
    kept: null,
    parked: [],
    owed: [],
  };
  if (typeof raw !== "object" || raw === null) return empty;
  const r = raw as Record<string, unknown>;
  const target = readTarget(r.target);
  const parkedRead = (Array.isArray(r.parked) ? r.parked : [])
    .map(readKept)
    .filter((k): k is KeptNote => k !== null);
  const kept = readKept(r.kept);
  if (kept !== null) parkedRead.push(kept);
  const owedRead = (Array.isArray(r.owed) ? r.owed : [])
    .map(readOwed)
    .filter((o): o is OwedNote => o !== null);
  return {
    target,
    cardOpen: target !== null && r.cardOpen === true,
    draft: target === null ? EMPTY_NOTE : (readNote(r.draft) ?? EMPTY_NOTE),
    saved: target === null ? null : readSaved(r.saved),
    kept: null,
    parked: oncePerSession(parkedRead, (k) => k.sessionId),
    owed: oncePerSession(owedRead, (o) => o.target.sessionId),
  };
}

/** The newest focus line in today's or yesterday's log, as LogManager read it. */
export interface FileNoteLine {
  path: string;
  line: SessionNoteLine;
  /** Its note now (readSessionNote), null when it has none. */
  note: FocusNote | null;
}

export type LastSessionChoice =
  | { kind: "store" }
  | { kind: "file"; target: FocusNoteTarget; saved: FocusNote | null }
  | { kind: "none" };

/**
 * "The last session", for the command and the status bar menu. This device's
 * own while its end is on one of `days` (today and the day before, logical)
 * and no newer focus line is in the log: the same session, or one that ended
 * no later — which keeps a line still waiting to be written and a session
 * logged with no folder. Otherwise the log's newest focus line (another
 * device's, or after a long gap), and with neither, none.
 */
export function chooseLastSession(input: {
  store: FocusNoteTarget | null;
  file: FileNoteLine | null;
  days: readonly string[];
  /** The logical date of an instant, as the log names its files. */
  dayOf: (ms: number) => string;
}): LastSessionChoice {
  const { store, file, days, dayOf } = input;
  const seconds = (text: string) => readLogTime(text);
  const fileStart = file ? seconds(file.line.start) : null;
  const fileEnd = file ? seconds(file.line.end) : null;
  if (store !== null && days.includes(dayOf(store.endMs))) {
    if (
      file === null ||
      store.sessionId === file.line.sessionId ||
      fileEnd === null ||
      store.endMs >= fileEnd * 1000
    ) {
      return { kind: "store" };
    }
  }
  if (file === null) return { kind: "none" };
  const endSec = fileEnd ?? fileStart;
  const startSec = fileStart ?? fileEnd;
  // A line whose times cannot be read gives the card nothing to say which
  // session it is: no note goes on it from here.
  if (endSec === null || startSec === null) return { kind: "none" };
  return {
    kind: "file",
    target: {
      sessionId: file.line.sessionId,
      path: file.path,
      logged: "file",
      startMs: startSec * 1000,
      endMs: endSec * 1000,
      taskName: file.line.taskName,
    },
    saved: file.note,
  };
}

/** What the store needs from the plugin. */
export interface FocusNoteHost {
  storage: DeviceStorage;
  /** The setting, read now: with it off the feature writes nothing (0.7.5). */
  enabled(): boolean;
  /** Write `note` on the target's line, or take it off (null) —
   *  LogManager.writeSessionNote. `moved` is told when the line was found in
   *  another file than the target's path. */
  write(
    target: FocusNoteTarget,
    note: FocusNote | null,
    moved: (path: string) => void
  ): Promise<NoteWriteResult>;
  notice(message: string): void;
  now(): number;
  /**
   * Whether instant `ms` falls on today's or the day before's logical date
   * (0.7.5, "Day starts at" counted): the day window of flushOwed. Without it
   * no owed note is dropped by age.
   */
  recentDay?: (ms: number) => boolean;
}

/** What settleParked needs from the log manager (0.7.5, the startup look). */
export interface ParkedLook {
  /** LogManager.findSessionLine: the session's last focus line, in a file or
   *  the retry queue; null when none. A throw is no answer. */
  find(sessionId: string, startMs: number): Promise<FocusNoteTarget | null>;
  /**
   * LogManager.hasSessionLine: a focus line of the session is in a file or
   * the queue, its times readable or not — the recovery skip's own answer
   * (review round 1). Asked before a note is freed: a line `find` cannot
   * read is still that session's, so its note is never carried onto another
   * session's line. A throw is no answer.
   */
  exists(sessionId: string, startMs: number): Promise<boolean>;
  /** The session is among LogManager's unfinished ones (the dialog may log it). */
  unfinished(sessionId: string): boolean;
  /** False after unload: the look stops. */
  stillWanted(): boolean;
  /** A search that threw: the note stays parked. */
  failed?(sessionId: string, error: unknown): void;
}

/** The running focus's kept note with `draft` and `saved`; null when both
 *  hold nothing (there is nothing to keep). */
function keptFor(
  running: OpenFocus,
  kept: KeptNote | null,
  draft: FocusNote,
  saved: SavedNote | null
): KeptNote | null {
  if (isEmptyNote(draft) && saved === null) return null;
  return {
    sessionId: kept?.sessionId ?? running.sessionId,
    startMs: kept?.startMs ?? running.startMs,
    draft,
    saved,
    free: false,
  };
}

/**
 * The notes free to carry, made the kept note of the focus that opened
 * (0.7.5, §2.3 e of the spec), re-stamped with its Session ID and start. One
 * is carried as it was. Several are joined, silently (the maintainer's call,
 * 2026-12-09): their words oldest first, each trimmed, empty ones left out,
 * a blank line between; the newest note's face, or when it has none the
 * newest face among the others; nothing Saved, as nobody Saved the joined
 * words. Null with none, or when they hold nothing.
 */
function carryInto(open: OpenFocus, free: readonly KeptNote[]): KeptNote | null {
  if (free.length === 0) return null;
  const stamp = { sessionId: open.sessionId, startMs: open.startMs, free: false };
  if (free.length === 1) return { ...free[0], ...stamp };
  const oldestFirst = [...free].sort((a, b) => a.startMs - b.startMs);
  const text = capDraftText(
    oldestFirst
      .map((k) => k.draft.text.trim())
      .filter((t) => t !== "")
      .join("\n\n")
  );
  let face: NoteFace | null = null;
  for (const k of oldestFirst) if (k.draft.face !== null) face = k.draft.face;
  const draft = { face, text };
  if (isEmptyNote(draft)) return null;
  return { ...stamp, draft, saved: null };
}

/** A write the store has started and not yet settled. */
interface PendingWrite {
  sessionId: string;
  note: FocusNote | null;
  /** The draft the click left (identity is what `landed` checks first); null
   *  for a retried owed note whose words are not the draft's. */
  typed: FocusNote | null;
  /** An automatic write (0.7.5): it says nothing, whatever its result. */
  auto: boolean;
  /**
   * A Fix or Review sessions edit of this session's line came while this
   * write was pending (review round 2): the edit is the user's later act, so
   * a failure of this write owes nothing. Per write, not per session: a write
   * queued after the edit is not overtaken by it.
   */
  edited: boolean;
}

/** What `write` takes beside the note (0.7.5). */
interface WriteOptions {
  auto?: boolean;
  /** The draft as it stands for this write; `this.state.draft` when absent. */
  typed?: FocusNote | null;
}

/** `note` made what the line stores, without the cut; null when it holds nothing. */
function lineNote(note: FocusNote): FocusNote | null {
  const clean = noteFromInput(note.face, note.text);
  const out = { face: clean.face, text: clean.text };
  return isEmptyNote(out) ? null : out;
}

/** `note` in an owed list: one per session (it replaces an older one), the
 *  newest STORED_NOTES_MAX. */
function withOwed(owed: readonly OwedNote[], note: OwedNote): OwedNote[] {
  const id = note.target.sessionId;
  return [...owed.filter((o) => o.target.sessionId !== id), note].slice(-STORED_NOTES_MAX);
}

/** A store change. `reseed`: every card takes the store's draft, the one
 *  being typed in too — after a save, a clear, a new session, or a Fix that
 *  changed the note under an untouched draft. */
export interface FocusNoteChange {
  reseed: boolean;
}
export type FocusNoteListener = (change: FocusNoteChange) => void;

/**
 * The focus note's one state, shared by every card, the modal and the command
 * (§3 of the 0.7.1 spec). Kept on this device at every change, so a reload
 * shows a card that was open open again — only a focus start closes it.
 */
export class FocusNoteStore {
  private state: FocusNoteState;
  /**
   * Writes not yet settled, oldest first: the one running, then any waiting
   * behind it. Each has its session, the note it puts there (null for a
   * clear) and the draft as the click left it. One per session; a write for
   * another session waits its turn, so two never run at once.
   */
  private writes: PendingWrite[] = [];
  /** Sessions whose line this device has written since the store took them: a
   *  write of this store that settled, or a Fix (lineEdited). */
  private readonly wrote = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<FocusNoteListener>();
  /** Settled writes and Fix note edits so far (revision). */
  private settled = 0;
  /**
   * The focus open in the log manager now (0.7.5), and whether its box is
   * open. In memory only: a reload always starts with no focus running (the
   * one the earlier run had open is LogManager's unfinished session now).
   */
  private runningFocus: OpenFocus | null = null;
  private runningOpen = false;
  /** After dispose: nothing persisted, said or told. */
  private disposed = false;

  constructor(private readonly host: FocusNoteHost) {
    this.state = readFocusNoteState(host.storage.load(FOCUS_NOTE_KEY));
  }

  /** The last logged session, the one a Save writes to; kept across a focus
   *  start. Never the running focus, which has no line yet: during a focus
   *  the card edits that focus's box instead (subject, 0.7.5), and this stays
   *  the session Review and Fix may still change. */
  get target(): FocusNoteTarget | null {
    return this.state.target;
  }
  /** The SESSION's card: true from a counted focus end until the next focus
   *  starts or the card's ✕ (closeCard); the pencil opens it again
   *  (openCard). During a focus the box has its own flag, and the pencil
   *  never sets this one (0.7.5). A panel shows the card by cardShown. */
  get cardOpen(): boolean {
    return this.state.cardOpen;
  }
  /** The focus running now (0.7.5), or null. */
  get running(): OpenFocus | null {
    return this.runningFocus;
  }
  /** What the card edits: the running focus, else the target's session. */
  get subject(): "focus" | "session" | null {
    if (this.runningFocus !== null) return "focus";
    return this.state.target !== null ? "session" : null;
  }
  /** Whether a panel shows the card (with the setting on): during a focus the
   *  box opened by the pencil, else the target's card. */
  get cardShown(): boolean {
    if (this.runningFocus !== null) return this.runningOpen;
    return this.state.target !== null && this.state.cardOpen;
  }
  /** What is saved for the subject: during a focus, what Save kept for the end. */
  get saved(): SavedNote | null {
    if (this.runningFocus !== null) return this.state.kept?.saved ?? null;
    return this.state.saved;
  }
  /**
   * Moves each time a write of this store settles, whatever its result, and
   * when a Fix changes the note of the store's session: the log may hold another
   * note now. The panel's "Last time" line re-reads the log on it — and on
   * nothing a keystroke changes, as every setDraft is a change too.
   */
  get revision(): number {
    return this.settled;
  }
  /** What is typed for the subject, shared by every card. */
  get draft(): FocusNote {
    if (this.runningFocus !== null) return this.state.kept?.draft ?? EMPTY_NOTE;
    return this.state.draft;
  }
  /** A write for the card's own session in flight: Save and Clear are
   *  inactive meanwhile. A write for an earlier session does not count, and
   *  nothing is written during a focus. */
  get busy(): boolean {
    if (this.runningFocus !== null) return false;
    return this.pendingFor(this.state.target?.sessionId) !== null;
  }

  private pendingFor(sessionId: string | undefined): PendingWrite | null {
    if (sessionId === undefined) return null;
    const own = this.writes.filter((w) => w.sessionId === sessionId);
    return own.length > 0 ? own[own.length - 1] : null;
  }

  /**
   * Whether the card holds words that will not reach the line — what the
   * focus-start write and the DROPPED notice ask (0.7.5). An empty card is not: nothing typed can
   * be lost, and a saved note it emptied is still in the log (Clear takes
   * it off, or an emptied box in Fix). While its session's write runs, what lands is the note
   * being written, so the draft is judged against that by content (the cut
   * does not count: the write cut it the same way). Words its session already
   * owes (0.7.5) will reach the line too: checked first, pending write or not.
   * Always the target's draft, never the running focus's box.
   */
  isDirty(): boolean {
    const { target, draft, saved } = this.state;
    if (target === null) return false;
    const note = noteFromInput(draft.face, draft.text);
    if (note.face === null && note.text === "") return false;
    const owed = this.owedFor(target.sessionId);
    if (owed !== null && sameNote(note, owed.note)) return false;
    const pending = this.pendingFor(target.sessionId);
    if (pending === null) return cleanedIsDirty(draft, note, saved);
    return draft !== pending.typed && !sameNote(note, pending.note ?? EMPTY_NOTE);
  }

  /** The note the target's session still owes (0.7.5), or null: the card's
   *  "Waiting for its line" reads it, so its sync key does too. */
  get targetOwed(): OwedNote | null {
    const target = this.state.target;
    return target === null ? null : this.owedFor(target.sessionId);
  }

  private owedFor(sessionId: string): OwedNote | null {
    return this.state.owed.find((o) => o.target.sessionId === sessionId) ?? null;
  }

  /** The card's words and switches now: the running focus's box, else the
   *  target's card; null with neither. */
  view(moment: MomentFactory): CardView | null {
    const running = this.runningFocus;
    if (running !== null) {
      const kept = this.state.kept;
      return cardView(
        {
          focus: { startMs: running.startMs, logs: running.logs },
          saved: kept?.saved ?? null,
          draft: kept?.draft ?? EMPTY_NOTE,
          busy: false,
        },
        moment
      );
    }
    const { target, saved, draft } = this.state;
    if (target === null) return null;
    return cardView(
      { target, saved, draft, busy: this.busy, owed: this.owedFor(target.sessionId) },
      moment
    );
  }

  onChange(listener: FocusNoteListener): void {
    this.listeners.add(listener);
  }
  offChange(listener: FocusNoteListener): void {
    this.listeners.delete(listener);
  }

  /**
   * A counted focus session ended: its card opens. A draft for the session
   * before that was never saved is dropped, and the user told. The running
   * focus's box, when it is this session's (0.7.5), becomes the session's
   * words, and whatever it holds — Saved or not — is written to the line
   * automatically and quietly: owed first (stored before the write starts),
   * then the write, started here, while LogManager still holds the end. A kept
   * note of any other session is parked untouched and never used here.
   * With "Offer a focus note" off, the session becomes the target and nothing
   * more: no card opens — or it would show for this session the moment the
   * setting is turned on — nothing is written, and a dropped draft, which no
   * card was showing, says nothing.
   */
  ended(target: FocusNoteTarget): void {
    // 1. The session before's words, judged before anything moves.
    const enabled = this.host.enabled();
    if (enabled && this.isDirty()) this.notice(DROPPED_NOTE_NOTICE);
    // 2. The wrong-session guard.
    const own = this.state.kept;
    const kept = own?.sessionId === target.sessionId ? own : null;
    let parked =
      own !== null && kept === null
        ? withParked(this.state.parked, { ...own, free: false })
        : this.state.parked;
    // No line (no log folder): the session's card is the hint, with no box
    // to hold the words, so they are parked free and carry to the next focus
    // (review round 1) — never left as a draft nothing shows or writes.
    if (kept !== null && target.logged === "none") {
      parked = withParked(parked, { ...kept, free: true });
    }
    // 3. The box's words as they are at the end, Saved or not.
    const toWrite =
      enabled && kept !== null && target.logged !== "none" ? lineNote(kept.draft) : null;
    // 4-5. The session's card, and the note it owes.
    const draft = kept && target.logged !== "none" ? kept.draft : EMPTY_NOTE;
    const session = { ...target };
    this.state = {
      ...this.state,
      target: session,
      cardOpen: enabled,
      draft,
      saved: null,
      kept: null,
      parked,
      owed: toWrite
        ? withOwed(this.state.owed, { target: session, note: toWrite, waiting: false, tried: 0 })
        : this.state.owed,
    };
    this.runningFocus = null;
    this.runningOpen = false;
    // 6. Stored before the write starts: an unload mid-write leaves it owed.
    this.changed(true);
    // 7. The write, with the draft just put into state as what the user left.
    if (toWrite) void this.write(session, toWrite, { auto: true, typed: draft });
    // 8. Owed notes of other sessions whose last try failed.
    this.retryOwed((o) => o.target.sessionId !== target.sessionId && !o.waiting);
  }

  /**
   * A new focus opened in the log manager (0.7.5: with its Session ID, start
   * and whether it logs). In this order, all at once:
   * (a) words the session before holds and has not saved — card open or
   * closed — are written to its line automatically and quietly, owed first
   * (the maintainer's call, 2026-12-09); a write already running for it
   * leaves them owed, written when that write settles. Set up before the
   * subject switches: the target's draft is the session's, not the box's.
   * (b-c) The target's card closes, the running focus becomes the subject,
   * its box closed. (d-e) Notes free to carry (their sessions wrote no line)
   * become its kept note: one as it was, several joined. (f) Owed notes whose
   * last try failed are tried again.
   */
  focusStarted(open: OpenFocus): void {
    // (a) The session before's unsaved words, to its own line.
    const t = this.state.target;
    if (this.host.enabled() && t !== null && t.logged !== "none" && this.isDirty()) {
      const typed = this.state.draft;
      const note = lineNote(typed);
      if (note !== null) {
        this.state = {
          ...this.state,
          owed: withOwed(this.state.owed, { target: t, note, waiting: false, tried: 0 }),
        };
        this.changed(false);
        if (this.pendingFor(t.sessionId) === null) {
          void this.write(t, note, { auto: true, typed });
        }
      }
    }
    // (b) - (e)
    let parked = this.state.parked;
    // A focus still marked running that never closed (normally impossible):
    // its note stays with its own session, never carried.
    if (this.state.kept !== null) parked = withParked(parked, { ...this.state.kept, free: false });
    const free = parked.filter((p) => p.free);
    this.state = {
      ...this.state,
      cardOpen: false,
      kept: carryInto(open, free),
      parked: parked.filter((p) => !p.free),
    };
    this.runningFocus = { sessionId: open.sessionId, startMs: open.startMs, logs: open.logs };
    this.runningOpen = false;
    // (f) Owed notes neither waiting nor being written.
    this.retryOwed((o) => !o.waiting);
    // (g)
    this.changed(true);
  }

  /**
   * Focus `sessionId` will write no line (0.7.5): discarded, under a minute,
   * or an unfinished one answered Discard. The running one stops running and
   * its note is parked, free to carry into the next focus; a parked note of
   * that session is freed. No Notice, ever.
   */
  focusClosed(sessionId: string): void {
    if (this.runningFocus?.sessionId === sessionId) {
      const kept = this.state.kept;
      this.state = {
        ...this.state,
        kept: null,
        parked: kept ? withParked(this.state.parked, { ...kept, free: true }) : this.state.parked,
      };
      this.runningFocus = null;
      this.runningOpen = false;
      this.changed(true);
      return;
    }
    if (!this.state.parked.some((p) => p.sessionId === sessionId && !p.free)) return;
    this.state = {
      ...this.state,
      parked: this.state.parked.map((p) => (p.sessionId === sessionId ? { ...p, free: true } : p)),
    };
    this.changed(true);
  }

  /**
   * "Log it" or "Log up to planned end" wrote a recovered focus's lines
   * (0.7.5). Only a parked note of that very session is touched — else nothing
   * happens, and a recovered session gets no card, as before. That session
   * becomes the target, its card closed, the note leaves `parked`, and its
   * words are written to the line automatically, as at an end.
   */
  recovered(target: FocusNoteTarget): void {
    this.takeParked(target);
  }

  /**
   * The startup look found the line of a parked note's session (0.7.5): an
   * end the earlier run wrote as it unloaded. As `recovered`, with no card (an
   * end still writing at unload opens none, in either plugin).
   */
  landed(target: FocusNoteTarget): void {
    this.takeParked(target);
  }

  private takeParked(target: FocusNoteTarget): void {
    // The wrong-session guard: only that session's own parked note.
    const note = this.state.parked.find((p) => p.sessionId === target.sessionId);
    if (note === undefined) return;
    const enabled = this.host.enabled();
    if (enabled && this.isDirty()) this.notice(DROPPED_NOTE_NOTICE);
    const toWrite = enabled && target.logged !== "none" ? lineNote(note.draft) : null;
    const session = { ...target };
    const draft = note.draft;
    this.state = {
      ...this.state,
      target: session,
      cardOpen: false,
      saved: null,
      draft,
      parked: this.state.parked.filter((p) => p !== note),
      owed: toWrite
        ? withOwed(this.state.owed, { target: session, note: toWrite, waiting: false, tried: 0 })
        : this.state.owed,
    };
    this.changed(true);
    if (toWrite) void this.write(session, toWrite, { auto: true, typed: draft });
  }

  /**
   * The retry queue wrote the lines of these focus sessions (0.7.5): a note
   * owed to one of them is written now.
   */
  linesWritten(sessionIds: readonly string[]): void {
    this.retryOwed((o) => sessionIds.includes(o.target.sessionId));
  }

  /**
   * At layout-ready, after the retry queue has run (0.7.5): every owed note is
   * written again. One whose last try failed and that is older than the day
   * before (its `tried`, else its session's end) is dropped first: a note
   * cannot wait for ever for a file that never comes. One whose line waits in
   * the queue is never dropped: that line is coming.
   */
  flushOwed(): void {
    if (this.disposed) return;
    const recent = this.host.recentDay;
    if (recent) {
      const keep = this.state.owed.filter(
        (o) => o.waiting || recent(o.tried !== 0 ? o.tried : o.target.endMs)
      );
      if (keep.length !== this.state.owed.length) {
        this.state = { ...this.state, owed: keep };
        this.changed(false);
      }
    }
    this.retryOwed(() => true);
  }

  /**
   * The startup look (0.7.5), before the recovery dialog: each parked note
   * that is not free, whether or not its session is unfinished, is looked up
   * by Session ID. Its line found (a file, or the queue): written there, no
   * card (`landed`). Not found and the session is unfinished: it stays parked
   * for the dialog's answer. Not found and not unfinished: its session will
   * write no line, so it is freed to carry. A search that throws leaves it as
   * it is. Stops once `stillWanted` says no.
   */
  async settleParked(look: ParkedLook): Promise<void> {
    const notes = this.state.parked.filter((p) => !p.free);
    for (const note of notes) {
      if (this.disposed || !look.stillWanted()) return;
      let found: FocusNoteTarget | null;
      try {
        found = await look.find(note.sessionId, note.startMs);
      } catch (e) {
        look.failed?.(note.sessionId, e);
        continue;
      }
      if (this.disposed || !look.stillWanted()) return;
      if (found !== null) {
        if (found.sessionId === note.sessionId) this.landed(found);
        continue;
      }
      if (look.unfinished(note.sessionId)) continue;
      // Not found by `find`: freed only when no line of it exists at all. A
      // line that exists but cannot be landed on (its times unreadable) keeps
      // the note parked, unwritten — never carried onto another session's
      // line (review round 1). It lands if the line is repaired by hand, and
      // a Fix of that line (lineEdited) drops it.
      let exists: boolean;
      try {
        exists = await look.exists(note.sessionId, note.startMs);
      } catch (e) {
        look.failed?.(note.sessionId, e);
        continue;
      }
      if (this.disposed || !look.stillWanted()) return;
      if (!exists) this.focusClosed(note.sessionId);
    }
  }

  /** Owed notes `which` picks, with no write running for their session:
   *  written again, automatically — unless the session's card contradicts
   *  them, when they are dropped instead (`contradicted`). */
  private retryOwed(which: (o: OwedNote) => boolean): void {
    if (this.disposed) return;
    this.dropContradicted();
    for (const o of [...this.state.owed]) {
      if (!which(o) || this.pendingFor(o.target.sessionId) !== null) continue;
      void this.write(o.target, o.note, { auto: true, typed: this.typedFor(o) });
    }
  }

  /**
   * Whether the target's card says something the owed note `o` would make
   * untrue once written (review round 2): its session's card shows "Saved"
   * for other words, or an empty box with nothing saved — no note, Clear
   * inactive. A card with words it calls "Not saved" claims nothing about the
   * line, so it contradicts no owed note. Only the target has a card.
   */
  private contradicted(o: OwedNote): boolean {
    const { target, draft, saved } = this.state;
    if (target?.sessionId !== o.target.sessionId) return false;
    const note = noteFromInput(draft.face, draft.text);
    if (cleanedIsDirty(draft, note, saved)) return false;
    return !sameNote(note, o.note);
  }

  /** Owed notes the card contradicts are the user's latest word on their
   *  session undone, so they go before any retry writes them. */
  private dropContradicted(): void {
    const keep = this.state.owed.filter(
      (o) => this.pendingFor(o.target.sessionId) !== null || !this.contradicted(o)
    );
    if (keep.length === this.state.owed.length) return;
    this.state = { ...this.state, owed: keep };
    this.changed(false);
  }

  /**
   * The draft a retried owed note lands on: the target's, when it is that
   * session's and holds those words — else none, so words the user changed
   * after the end are never replaced when the note lands.
   */
  private typedFor(o: OwedNote): FocusNote | null {
    const { target, draft } = this.state;
    if (target?.sessionId !== o.target.sessionId) return null;
    const words = lineNote(draft);
    return words !== null && sameNote(words, o.note) ? draft : null;
  }

  /**
   * The card's ✕ (0.7.3): the card goes, and everything it held stays — the
   * session, the draft and the saved note — so the panel's pencil brings the
   * words back. No Notice, dirty or not: nothing is lost. A no-op when the
   * card is not open. During a focus (0.7.5) it closes the focus's box.
   */
  closeCard(): void {
    if (this.runningFocus !== null) {
      if (!this.runningOpen) return;
      this.runningOpen = false;
      this.changed(false);
      return;
    }
    if (!this.state.cardOpen) return;
    this.state = { ...this.state, cardOpen: false };
    this.changed(false);
  }

  /**
   * The panel's pencil (0.7.3, after main.ts has chosen the session): the card
   * comes back for the target, with its draft as it was. A no-op with no
   * session, or with the card open already. During a focus (0.7.5) it opens
   * the focus's box, never the target's card.
   */
  openCard(): void {
    if (this.runningFocus !== null) {
      if (this.runningOpen) return;
      this.runningOpen = true;
      this.changed(false);
      return;
    }
    if (this.state.target === null || this.state.cardOpen) return;
    this.state = { ...this.state, cardOpen: true };
    this.changed(false);
  }

  /**
   * The log folder setting changed (review round 2): whether the running
   * focus will write a line follows it, so its box's mode and status agree
   * with what its end will do (the end reads the setting again). A no-op
   * outside a focus, or when nothing changed.
   */
  setRunningLogs(logs: boolean): void {
    const running = this.runningFocus;
    if (running === null || running.logs === logs) return;
    this.runningFocus = { ...running, logs };
    this.changed(false);
  }

  /** What a card's face or box now holds: during a focus, its kept note. */
  setDraft(face: NoteFace | null, text: string): void {
    const draft = { face: isFace(face) ? face : null, text: capDraftText(text) };
    const running = this.runningFocus;
    if (running !== null) {
      const kept = this.state.kept;
      if (sameNote(draft, kept?.draft ?? EMPTY_NOTE)) return;
      this.state = { ...this.state, kept: keptFor(running, kept, draft, kept?.saved ?? null) };
      this.changed(false);
      return;
    }
    if (this.state.target === null) return;
    if (sameNote(draft, this.state.draft)) return;
    this.state = { ...this.state, draft };
    this.changed(false);
  }

  /**
   * Save during a focus (0.7.5): the words are marked kept for the end — what
   * the end writes is the box as it is then, Saved or not. `note` is
   * normalised (noteFromInput). Nothing is written. A no-op outside a focus.
   */
  saveKept(note: FocusNote): void {
    const running = this.runningFocus;
    if (running === null) return;
    const draft = { face: isFace(note.face) ? note.face : null, text: capDraftText(note.text) };
    const saved = isEmptyNote(draft) ? null : { ...draft, at: this.host.now() };
    this.state = { ...this.state, kept: keptFor(running, this.state.kept, draft, saved) };
    this.changed(true);
  }

  /** Clear during a focus (0.7.5): the box empties. Nothing is in the log, so
   *  nothing is asked or written. A no-op outside a focus. */
  clearKept(): void {
    if (this.runningFocus === null) return;
    this.state = { ...this.state, kept: null };
    this.changed(true);
  }

  /** Clear with nothing saved: only the typed words go, and nothing is written.
   *  A note the session still owes goes too (0.7.5): with nothing in the log,
   *  Clear means "no note", and no later retry may write the older one over it.
   *  A no-op during a focus (the card calls clearKept). */
  clearDraft(): void {
    if (this.runningFocus !== null) return;
    const target = this.state.target;
    if (target === null) return;
    const owed = this.state.owed.filter((o) => o.target.sessionId !== target.sessionId);
    const dropOwed = owed.length !== this.state.owed.length;
    if (!dropOwed && sameNote(this.state.draft, EMPTY_NOTE)) return;
    this.state = { ...this.state, draft: EMPTY_NOTE, owed };
    this.changed(true);
  }

  /**
   * Write `note` — normalised (noteFromInput), as captured at the click — on
   * `target`'s line. Null while a write for that session is unsettled (a
   * double click); a write for another session waits behind the running one.
   * Refused (null) during a focus: the box is the focus's, and nothing is
   * written until it ends.
   */
  save(target: FocusNoteTarget, note: FocusNote): Promise<NoteWriteResult | null> {
    if (this.runningFocus !== null) return Promise.resolve(null);
    const words = { face: note.face, text: note.text };
    // The user's latest act on the session (0.7.5): a note it owes becomes
    // this one, still owed — a Save while its line is queued is written when
    // the line lands. Removed only when a write of it settles.
    const owed = this.owedFor(target.sessionId);
    if (owed !== null) {
      this.state = {
        ...this.state,
        owed: isEmptyNote(words)
          ? this.state.owed.filter((o) => o !== owed)
          : this.state.owed.map((o) => (o === owed ? { ...o, note: words } : o)),
      };
      this.persist();
    }
    return this.write(target, words);
  }

  /** Take the note off `target`'s line (Clear, once confirmed). Refused (null)
   *  during a focus. */
  clear(target: FocusNoteTarget): Promise<NoteWriteResult | null> {
    if (this.runningFocus !== null) return Promise.resolve(null);
    // Clear is the user's latest act (0.7.5): a note the session owes goes at
    // the click, so no later retry writes it back over the Clear.
    if (this.owedFor(target.sessionId) !== null) {
      this.state = {
        ...this.state,
        owed: this.state.owed.filter((o) => o.target.sessionId !== target.sessionId),
      };
      this.persist();
    }
    return this.write(target, null);
  }

  /**
   * The plugin unloads (0.7.5): from now on the store persists nothing, says
   * nothing and tells no listener; a write still in flight settles silently.
   * A late persist would write over the reloaded store's notes (one storage
   * key, two instances).
   */
  dispose(): void {
    this.disposed = true;
  }

  /**
   * The command chose a session from the log (chooseLastSession): it becomes
   * the target, with the note its line has. The card's open state stays.
   * Words the session still owes (0.7.5) are its draft: the card shows them
   * waiting or not saved, never the line's note as if they were not there —
   * which would make the retry guard (`contradicted`) drop them unseen.
   */
  adopt(target: FocusNoteTarget, saved: FocusNote | null): void {
    if (this.state.target?.sessionId === target.sessionId) return;
    if (this.isDirty()) this.notice(DROPPED_NOTE_NOTICE);
    const note = saved && (saved.face !== null || saved.text !== "") ? saved : null;
    const shown = this.owedFor(target.sessionId)?.note ?? note;
    this.state = {
      ...this.state,
      target: { ...target },
      cardOpen: this.state.cardOpen,
      draft: shown ? { face: shown.face, text: shown.text } : EMPTY_NOTE,
      saved: note ? { face: note.face, text: note.text, at: null } : null,
    };
    this.changed(true);
  }

  /**
   * The note the target's line holds, read from the file, when this device
   * knows of none and nothing is typed — written by another device, or
   * before a reinstall. Never over a draft or a note this device saved.
   */
  knowSaved(sessionId: string, note: FocusNote | null): void {
    const s = this.state;
    if (s.target?.sessionId !== sessionId || this.pendingFor(sessionId) || s.saved !== null) return;
    // This device wrote the line since: a read begun before that write is
    // older than what the store knows (a Clear leaves saved null too).
    if (this.wrote.has(sessionId)) return;
    if (note === null || (note.face === null && note.text === "")) return;
    if (!sameNote(s.draft, EMPTY_NOTE)) return;
    this.state = {
      ...s,
      draft: { face: note.face, text: note.text },
      saved: { face: note.face, text: note.text, at: null },
    };
    this.changed(true);
  }

  /**
   * Fix a logged session rewrote a line (logTools.ts): `note` is what session
   * `sessionId` holds now, as read back from the file, so the card, the command
   * and the "Last time" line show no stale note. Only for the session the store
   * is on, and not while its own write is pending: that write settles after, and
   * sets `saved` itself. Words the user typed that differ from the old note stay
   * as they are.
   */
  lineEdited(sessionId: string, note: FocusNote | null): void {
    // A write of the session already pending began before this edit: it is
    // marked, so its failure owes nothing (review round 2).
    for (const w of this.writes) if (w.sessionId === sessionId) w.edited = true;
    // The session's line exists and the user (or another device) has decided
    // its note: a parked or owed note of it, target or not, must never be
    // written over that later (0.7.5).
    if (
      this.state.parked.some((p) => p.sessionId === sessionId) ||
      this.owedFor(sessionId) !== null
    ) {
      this.state = {
        ...this.state,
        parked: this.state.parked.filter((p) => p.sessionId !== sessionId),
        owed: this.state.owed.filter((o) => o.target.sessionId !== sessionId),
      };
      this.changed(false);
    }
    const s = this.state;
    if (s.target?.sessionId !== sessionId || this.pendingFor(sessionId) !== null) return;
    const kept = note !== null && (note.face !== null || note.text !== "") ? note : null;
    if (sameNote(kept ?? EMPTY_NOTE, s.saved ?? EMPTY_NOTE)) return;
    this.wrote.add(sessionId);
    this.settled++;
    const draft = noteIsDirty(s.draft, s.saved)
      ? s.draft
      : { face: kept?.face ?? null, text: kept?.text ?? "" };
    this.state = {
      ...s,
      saved: kept ? { face: kept.face, text: kept.text, at: null } : null,
      draft,
    };
    this.changed(!sameNote(draft, s.draft));
  }

  private write(
    target: FocusNoteTarget,
    note: FocusNote | null,
    options: WriteOptions = {}
  ): Promise<NoteWriteResult | null> {
    // One write per session at a time: a double click, or an automatic write
    // behind a running one (its owed note waits for the follow-on). Nothing
    // starts once the store is disposed.
    if (this.disposed || this.pendingFor(target.sessionId) !== null) return Promise.resolve(null);
    // The draft as the click left it: one typed during the write is kept.
    const entry: PendingWrite = {
      sessionId: target.sessionId,
      note,
      typed: options.typed !== undefined ? options.typed : this.state.draft,
      auto: options.auto === true,
      edited: false,
    };
    // With nothing ahead it starts now, in this call; else after the last.
    const ahead = this.writes.length > 0;
    this.writes.push(entry);
    this.changed(false);
    const done = ahead
      ? this.queue.then(() => this.runWrite(target, entry))
      : this.runWrite(target, entry);
    this.queue = done.catch(() => undefined);
    return done;
  }

  private async runWrite(target: FocusNoteTarget, entry: PendingWrite): Promise<NoteWriteResult> {
    const { note, typed, auto } = entry;
    let result: NoteWriteResult;
    try {
      result = await this.host.write(target, note, (path) => {
        this.moved(target.sessionId, path);
      });
    } catch {
      result = "failed";
    } finally {
      this.writes = this.writes.filter((w) => w !== entry);
      this.settled++;
    }
    if (result === "saved" || result === "unchanged") this.wrote.add(target.sessionId);
    this.settleOwed(target.sessionId, note, result);
    // A user Save that did not land and may still, settling where its card
    // cannot be seen (review round 1, narrowed in round 2 and again after
    // it): its words are owed, as the user's latest act on the session (§3.2
    // rule 6), and tried again at the next retry moment. The card is out of
    // sight while a focus runs (its box is the focus's) or once the store
    // has moved to another session; the words were the write in flight, so
    // nothing owed them, and without this they would be lost. With no focus
    // running and the session still the target it is 0.7.4: the Notice says
    // so, nothing is owed, and the words stay a dirty draft in the card, where
    // the user sees and changes them (a focus start writes them, step (a)).
    // Not for "missing": the line is gone. Not when a Fix of the line came
    // while it ran (`edited`): the Fix is the later act.
    const unseen = this.runningFocus !== null || this.state.target?.sessionId !== target.sessionId;
    if (
      !auto &&
      !entry.edited &&
      unseen &&
      note !== null &&
      this.owedFor(target.sessionId) === null
    ) {
      const words = lineNote(note);
      if (words !== null && (result === "failed" || result === "no-file" || result === "waiting")) {
        this.state = {
          ...this.state,
          owed: withOwed(this.state.owed, {
            target,
            note: words,
            waiting: result === "waiting",
            tried: this.host.now(),
          }),
        };
      }
    }
    // No Notice during a focus (0.7.5, decision 2), a user write's included.
    const quiet = auto || this.runningFocus !== null;
    // A focus that ended meanwhile gave the store another session: this
    // result is the old one's, and moves nothing onto the new. Its words
    // were not called dropped when it ended (they were being written), so a
    // failure says so here — unless the write was automatic (0.7.5), which
    // says nothing: its note is owed, and tried again.
    if (this.state.target?.sessionId !== target.sessionId) {
      if (!quiet && result !== "saved" && result !== "unchanged") {
        // Words now owed are kept and tried again: saying only "couldn't
        // save" would read as lost (check after review round 2).
        const owed = this.owedFor(target.sessionId);
        const kept =
          note !== null && owed !== null && sameNote(owed.note, lineNote(note) ?? EMPTY_NOTE);
        this.notice(
          note === null
            ? EARLIER_CLEAR_FAILED_NOTICE
            : kept
              ? EARLIER_NOTE_KEPT_NOTICE
              : EARLIER_NOTE_FAILED_NOTICE
        );
      }
      this.changed(false);
    } else if (result === "saved" || result === "unchanged") {
      const kept = note !== null && (note.face !== null || note.text !== "") ? note : null;
      // The draft takes the note that landed when it is the one the click
      // left, or holds the same words (a face pressed off and on meanwhile).
      const draft = this.state.draft;
      const landed =
        draft === typed || sameNote(noteFromInput(draft.face, draft.text), kept ?? EMPTY_NOTE);
      this.state = {
        ...this.state,
        saved: kept ? { ...kept, at: this.host.now() } : null,
        draft: landed ? (kept ?? EMPTY_NOTE) : draft,
      };
      this.changed(true);
    } else {
      if (!quiet) this.notice((note === null ? NOTE_CLEAR_MESSAGES : NOTE_WRITE_MESSAGES)[result]);
      this.changed(false);
    }
    if (result === "saved" || result === "unchanged") this.followOn(target.sessionId);
    return result;
  }

  /**
   * The session's owed note after one of its writes settled (0.7.5), against
   * the owed note as it is now — a Save or a focus start may have replaced it.
   * Landed (or its line gone): removed, only when it is the note this write
   * wrote; a newer note stays owed, and no longer waiting — the line is in
   * its file now (or gone), so it waits for no `linesWritten`. Line still
   * queued: waiting. Failed: kept, to be tried again.
   */
  private settleOwed(sessionId: string, wrote: FocusNote | null, result: NoteWriteResult): void {
    const owed = this.owedFor(sessionId);
    if (owed === null) return;
    let next: OwedNote | null;
    if (result === "saved" || result === "unchanged" || result === "missing") {
      if (wrote !== null && sameNote(owed.note, wrote)) next = null;
      else next = owed.waiting ? { ...owed, waiting: false } : owed;
    } else {
      next = { ...owed, waiting: result === "waiting", tried: this.host.now() };
    }
    if (next === owed) return;
    this.state = {
      ...this.state,
      owed: next
        ? this.state.owed.map((o) => (o === owed ? next : o))
        : this.state.owed.filter((o) => o !== owed),
    };
  }

  /**
   * A write of the session landed and it still owes other words — words a
   * focus start or a refused Save owed while that write ran (0.7.5): they are
   * written now. Never waiting here: `settleOwed` has just cleared the flag,
   * since the write that landed found the line in its file.
   */
  private followOn(sessionId: string): void {
    if (this.disposed || this.pendingFor(sessionId) !== null) return;
    this.dropContradicted();
    const owed = this.owedFor(sessionId);
    if (owed === null) return;
    void this.write(owed.target, owed.note, { auto: true, typed: this.typedFor(owed) });
  }

  /** The line was found in another file (the log folder setting changed to
   *  where the files were moved, say). */
  private moved(sessionId: string, path: string): void {
    const target = this.state.target;
    if (target?.sessionId !== sessionId || target.path === path) return;
    this.state = { ...this.state, target: { ...target, path, logged: "file" } };
    this.persist();
  }

  private changed(reseed: boolean): void {
    if (this.disposed) return;
    this.persist();
    for (const listener of [...this.listeners]) listener({ reseed });
  }

  private notice(message: string): void {
    if (!this.disposed) this.host.notice(message);
  }

  /** The whole state, or null when it holds nothing at all. */
  private persist(): void {
    if (this.disposed) return;
    const s = this.state;
    const nothing =
      s.target === null && s.kept === null && s.parked.length === 0 && s.owed.length === 0;
    this.host.storage.save(FOCUS_NOTE_KEY, nothing ? null : s);
  }
}
