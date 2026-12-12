import { Notice, TFile, getLinkpath, normalizePath, type App } from "obsidian";
import type GentlePomoPlugin from "./main";
import { logger } from "./logger";
import { confirmAction, type ConfirmOptions } from "./confirmModal";
import {
  FOCUS_NOTE_LOOKBACK_DAYS,
  FOCUS_TOTAL_CACHE_TTL_MS,
  LOG_GOAL_WRITE_DELAY_MS,
  MIN_SESSION_SECONDS,
  NO_TASK_LABEL,
  TASK_RENAME_DELAY_MS,
} from "./constants";
import {
  countFreeTaskName,
  duplicateTaskIds,
  filesInFolder,
  findTaskTextById,
  pathAfterMove,
  taskNameAfterEdit,
} from "./taskLoader";
import {
  formatLogLine,
  isSessionId,
  lastSessionNoteTarget,
  logDateNames,
  logicalDate,
  logicalDateBefore,
  logTaskId,
  loggedTotalSeconds,
  newSessionId,
  newestFocusNote,
  parseFocusTotalSeconds,
  parseLogLine,
  readLogTime,
  readSessionNote,
  replaceTaskValue,
  sanitizeAlias,
  sessionNoteLine,
  setSessionNote,
  type EndedBy,
  type FocusNote,
  type FoundFocusNote,
  type SessionLog,
  type SessionNoteLine,
  type StartedBy,
} from "./logLine";
import type { FileNoteLine, FocusNoteHooks, FocusNoteTarget, NoteWriteResult } from "./focusNote";
import {
  REFRESH_SKIPS,
  emptyRefreshSkips,
  refreshExamples,
  refreshLeftAlone,
  refreshLogContent,
  refreshTargets,
  renameLogContent,
  type RefreshNotes,
  type RefreshedName,
  type ResolveLink,
  type TaskRename,
} from "./logRename";
import {
  activeReachedAt,
  activeSecondsWithin,
  resolveTaskSwitchLogging,
  sameTask,
  segmentLogs,
  type ClosedSegment,
  type SegmentLine,
} from "./logSegments";
import type { MomentFactory, MomentLike } from "./momentTypes";
import { readDeviceName, type DeviceStorage } from "./deviceStorage";
import { frontmatterRowCount, recordLogGoal, resolveGoalMinutes } from "./logFrontmatter";
import { dailyLogPath, logFolderProblem, logFolderProblemNotice } from "./logFolder";
import { plannedSessionEnd, type LongSessionQuestion } from "./sessionGaps";
import {
  OPEN_SESSION_KEY,
  PENDING_GOALS_KEY,
  UNFINISHED_SESSIONS_KEY,
  UNWRITTEN_LINES_KEY,
  UNWRITTEN_LINE_NOTICE,
  readPendingGoals,
  type PendingGoal,
  readSavedSession,
  readSavedSessions,
  readUnwrittenLines,
  recoveredLongSession,
  recoveredSession,
  sameSavedSession,
  unwrittenLinesWrittenMessage,
  worthRecovering,
  type RecoveryAnswer,
  type SavedSession,
  type UnwrittenLines,
} from "./sessionRecovery";

declare const moment: MomentFactory;

type ActiveSessionLog = Omit<SessionLog, "endTime">;
type LoggedPause = SessionLog["pauses"][number];

/** A 🆔 the log names that is on task lines of its note it cannot tell apart (F2). */
export interface DuplicateTaskId {
  taskId: string;
  /** The note holding the copies. */
  path: string;
}

/** How the engine ends a session — see LogManager.endSession. */
export interface SessionEnd {
  /** The end instant in ms; now when left out. */
  endAt?: number;
  /** Active seconds past the planned end; 0 when left out. */
  overtimeSeconds?: number;
  // What the line's tail says about the end (0.7.0, logLine.ts). Each is
  // read by the engine at the instant the end is decided, never after an
  // await, so it agrees with the Overtime above; left out, it is not written.
  endedBy?: EndedBy;
  /** The clock's plan in whole seconds, ±5 included (Planned). */
  plannedSeconds?: number;
  /** A counted focus's place in the long-break cycle (Cycle). */
  cycle?: number;
  /** Active seconds a planned end left out (Dropped). */
  droppedSeconds?: number;
}

/**
 * The pauses as they stand at `end`: one that began at or after it is dropped,
 * one still going then is cut there. Only an end earlier than now — the zero
 * crossing's — can change anything.
 */
function pausesUntil(pauses: LoggedPause[], end: MomentLike): LoggedPause[] {
  const limit = end.valueOf();
  return pauses
    .filter((p) => p.start.valueOf() < limit)
    .map((p) => (p.end.valueOf() > limit ? { start: p.start, end } : p));
}

/**
 * Pure helper: should the "daily goal hit" notice fire?
 *
 * Returns true when all of:
 *  - goal is configured (> 0 minutes)
 *  - notice is enabled
 *  - current focus seconds today have crossed the goal threshold
 *  - notice hasn't already fired today (date-keyed flag)
 */
export function shouldFireGoalNotice(
  currentSeconds: number,
  goalMinutes: number,
  noticeEnabled: boolean,
  lastGoalHitDate: string | null,
  today: string
): boolean {
  if (goalMinutes <= 0) return false;
  if (!noticeEnabled) return false;
  if (currentSeconds < goalMinutes * 60) return false;
  if (lastGoalHitDate === today) return false;
  return true;
}

/**
 * Pure helper: seconds to count from the cached focus-total base.
 *
 * The base was summed from the log file of `baseDate`, so it only describes
 * that day — the log's day, as "Day starts at" counts it. Once the day turns
 * it is yesterday's total and must count as 0 until a fresh fetch lands —
 * otherwise an app kept open across the turn feeds yesterday's seconds into
 * the goal math and fires a spurious "goal hit" notice on the first session
 * of the new day.
 */
export function effectiveFocusBaseSeconds(
  baseSeconds: number,
  baseDate: string | null,
  today: string
): number {
  return baseDate === today ? baseSeconds : 0;
}

/** What LogManager keeps on this device (sessionRecovery.ts). */
export interface LogManagerDevice {
  storage: DeviceStorage;
  /** The open session's planned active time in ms, as on the clock (±5
   *  included) — what a recovered focus's Overtime is counted past. */
  plannedMs: () => number | null;
}

/**
 * The daily log's text with `lines` added at the end (F39). A line break goes
 * in front only when the text does not already end in one, the file's own
 * line ending is used (a CRLF file stays CRLF), and the text ends in a line
 * break. Until 0.6.9 files were created without one and every append put one
 * in front, so a file an editor or a sync tool had ended with a line break
 * got a blank line that split the list, and a CRLF file an LF line.
 */
export function appendToLog(content: string, lines: readonly string[]): string {
  if (lines.length === 0) return content;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const block = lines.join(eol) + eol;
  if (content === "" || content.endsWith("\n")) return content + block;
  return content + eol + block;
}

/** The last line of `content` that is not blank, or null. */
export function lastLogLine(content: string): string | null {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== "");
  return lines.length === 0 ? null : lines[lines.length - 1];
}

/**
 * A line kept to be written later (F53) with its Task link following a note
 * that was renamed or moved, or a folder above it (F27) — as Obsidian updates
 * the links of the lines already in the log. Any other line comes back as it
 * is, and so does one `follows` turns down (LogManager.taskNoteMoved): a
 * link to a note deleted before a folder above it was renamed.
 */
export function taskLinkAfterMove(
  line: string,
  oldPath: string,
  newPath: string,
  follows: (from: string, to: string) => boolean = () => true
): string {
  const parsed = parseLogLine(line);
  const task = parsed?.task;
  if (!parsed || !task || task.path === undefined) return line;
  const moved = pathAfterMove(task.path, oldPath, newPath);
  if (moved === null || !follows(task.path, moved)) return line;
  // `[[path|name]]` or `[[path]]`: only the path changes.
  return replaceTaskValue(line, parsed, `[[${moved}${task.raw.slice(2 + task.path.length)}`);
}

/** A stored unfinished list without `saved`; what it cannot read is kept. */
function storedWithout(raw: unknown, saved: SavedSession): unknown[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).filter((entry) => {
    const other = readSavedSession(entry);
    return other === null || !sameSavedSession(other, saved);
  });
}

/** What writeLog did with a session's lines: where they went, whether they
 *  wait in the retry queue, and the last line's task name as written. */
interface WrittenLog {
  path: string;
  queued: boolean;
  taskName: string;
}

/**
 * `lines` without the ones `content` already holds — for a retry, whose lines
 * may have landed on a timeout (F38). A line with a Session ID is there when a
 * row has its Session and its Start (a split session's parts share the one and
 * differ in the other): its text may have changed since, as a focus note saved
 * on another device ends the row in `[Note:: …]` (0.7.1), and matched by text
 * the retry appended it a second time, counting the session twice. A line
 * without one (Fix's template) is matched by its exact text, as before.
 */
function linesNotIn(content: string, lines: readonly string[]): string[] {
  const rows = content.split(/\r?\n/);
  const present = new Set(rows);
  const sessions = new Set<string>();
  for (const row of rows) {
    const key = sessionRowKey(row);
    if (key !== null) sessions.add(key);
  }
  return lines.filter((line) => {
    if (present.has(line)) return false;
    const key = sessionRowKey(line);
    return key === null || !sessions.has(key);
  });
}

/** A row's Session ID and Start, or null without a valid Session ID. */
function sessionRowKey(row: string): string | null {
  const values = parseLogLine(row)?.values;
  const session = values?.get("Session");
  if (session === undefined || !isSessionId(session)) return null;
  return `${session}\n${values?.get("Start") ?? ""}`;
}

/**
 * Create the log folder if missing, tolerating a sync race that creates it
 * first. Shared with the session dialog (logTools.ts), which writes the same
 * files.
 */
export async function ensureLogFolder(app: App, normalizedFolder: string): Promise<void> {
  if (await app.vault.adapter.exists(normalizedFolder)) return;
  try {
    await app.vault.createFolder(normalizedFolder);
  } catch (e) {
    // A concurrent write or sync may have created it between the check and
    // here; only swallow that case, re-throw anything else.
    if (await app.vault.adapter.exists(normalizedFolder)) return;
    throw e;
  }
}

/**
 * A log line's link as a vault path, the way Obsidian resolves it — so a link
 * it shortened when the note moved (`[[Toy|…]]`) still leads to the note
 * (F10) — or, failing that, the text as an exact path; null when it leads to
 * no note. A `#heading` part is no part of the path, as for Obsidian
 * (getLinkpath). The renames, Refresh and the read API (logApi.ts) all read
 * links this way.
 */
export function resolveLogLink(app: App, linktext: string, sourcePath: string): string | null {
  const linkpath = getLinkpath(linktext);
  const dest = app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath);
  if (dest) return dest.path;
  const exact = app.vault.getAbstractFileByPath(linkpath);
  return exact instanceof TFile ? exact.path : null;
}

/** The task the "Last time" line is for: the timer's link, as it stands. */
export interface LinkedTask {
  path: string;
  /** Its 🆔; undefined for a task without one. */
  id?: string;
  /** The timer's name for it (TimerEngine.currentTaskName). */
  name: string;
}

/** A task's newest focus note (LogManager.lastTaskNote), and the file it was
 *  found in: its logical day, and how many days back that is (0 today). */
export interface LastTaskNote extends FoundFocusNote {
  daysAgo: number;
  /** The file's logical day, YYYY-MM-DD. */
  day: string;
}

/** Obsidian's Vault.create rejects with this when the path is taken. */
export function isAlreadyExists(e: unknown): boolean {
  return e instanceof Error && /already exists/i.test(e.message);
}

export class LogManager {
  private plugin: GentlePomoPlugin;
  private currentSession: ActiveSessionLog | null = null;
  private currentPauseStart: MomentLike | null = null;
  // The segments task switches closed in the open focus, oldest first — only
  // with "Split at the switch" (logSegments.ts). The open session's own task
  // is the segment still going.
  private closedSegments: ClosedSegment[] = [];
  private focusTotalCacheDate: string | null = null;
  private focusTotalCacheSeconds = 0;
  private focusTotalCacheAt = 0;
  // Renames waiting out TASK_RENAME_DELAY_MS, by 🆔, and their timers.
  private pendingRenames = new Map<string, TaskRename>();
  private renameTimers = new Map<string, number>();
  // The log rewrites, chained so that one runs at a time.
  private walks: Promise<void> = Promise.resolve();
  private refreshInFlight = false;
  // The goal setting changed: the file of the day it changed on is given the
  // setting once the typing stops (goalChanged), the change kept on this
  // device until it is written or its day is over.
  private goalTimer: number | null = null;
  private pendingGoals = new Map<string, PendingGoal>();
  private disposed = false;
  // This device's storage (sessionRecovery.ts); null keeps everything in
  // memory, as before 0.6.9.
  private readonly device: LogManagerDevice | null;
  // Whether the open session is saved on this device, so a discard clears it.
  private openSaved = false;
  // Sessions an earlier run left open, waiting for "Log it" or "Discard".
  private unfinished: SavedSession[] = [];
  private offering = false;
  // Lines a write failed on, oldest first, retried before the next write and
  // at startup (F53).
  private unwritten: UnwrittenLines[] = [];
  private retrying: Promise<number> | null = null;
  // The focus note's store (focusNote.ts), told when a counted focus ends
  // and when a focus opens. Set by main.ts's onload, null at its unload.
  private focusNoteHooks: FocusNoteHooks | null = null;
  // The session endSession is ending now, if any: its end tells the focus note
  // (ended or focusClosed), so a discard while its line is written does not.
  private endingSession: ActiveSessionLog | null = null;

  constructor(plugin: GentlePomoPlugin, device: LogManagerDevice | null = null) {
    this.plugin = plugin;
    this.device = device;
    if (device) this.takeSavedState(device.storage);
  }

  /**
   * What an earlier run left on this device. Its open session is moved to the
   * unfinished list here, at construction — before anything can start a
   * session, whose first save would write over it. A session under a minute
   * is dropped: logging it would write nothing (F59).
   */
  private takeSavedState(storage: DeviceStorage) {
    this.unwritten = readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY));
    this.pendingGoals = readPendingGoals(storage.load(PENDING_GOALS_KEY));
    this.unfinished = readSavedSessions(storage.load(UNFINISHED_SESSIONS_KEY));
    const raw = storage.load(OPEN_SESSION_KEY);
    if (raw === null) return;
    const saved = readSavedSession(raw);
    if (
      saved !== null &&
      worthRecovering(saved, (ms) => moment(ms)) &&
      !this.unfinished.some((other) => sameSavedSession(other, saved))
    ) {
      this.unfinished.push(saved);
      storage.save(UNFINISHED_SESSIONS_KEY, this.unfinished);
    }
    // Only once the list holds it: a crash in between leaves it in both, and
    // the next start keeps one copy (sameSavedSession) — never none.
    storage.save(OPEN_SESSION_KEY, null);
  }

  /**
   * Open a new session, or resume the open one from a pause. Never across
   * modes (F21): a session of the other mode still open here is a stray — a
   * Start that landed while the last end was still writing — and resuming it
   * logged a break as a 🍅 Focus line that counted toward the goal.
   *
   * A new session gets its Session ID here, once (0.7.0): every line it ends
   * as shares it, and so does its recovery. `startedBy` is what opened it —
   * Start, an auto-start, a Reset while running — and a resume keeps the
   * first one's. An ID minted for a session that writes nothing (a Reset, one
   * under a minute) is simply never seen.
   */
  startSession(
    mode: "focus" | "break",
    taskName: string,
    durationMinutes: number,
    taskPath?: string,
    taskId?: string,
    breakType?: "short" | "long" | null,
    startedBy: StartedBy = "start"
  ) {
    if (this.currentSession && this.currentSession.mode !== mode) {
      logger.warn(`Discarded an open ${this.currentSession.mode} session to start a ${mode}`);
      this.discardSession();
    }
    // If a session is already active (e.g. resuming from pause), don't overwrite start time
    if (this.currentSession) {
      this.resumeSession();
      return;
    }

    this.closedSegments = [];
    const sessionId = newSessionId();
    const startTime = moment();
    this.currentSession = {
      mode,
      taskName: taskName || NO_TASK_LABEL,
      taskPath,
      taskId,
      scheduledDurationMinutes: durationMinutes,
      startTime,
      pauses: [],
      status: "cancelled",
      breakType,
      sessionId,
      startedBy,
      sleeps: [],
    };
    this.saveOpenSession();
    // The one place a new focus opens — Start, an auto-start, a Reset while a
    // focus runs. A resume returned above, and a break closes no card (0.7.1).
    if (mode === "focus") {
      const open = { sessionId, startMs: startTime.valueOf(), logs: this.keepsLog() };
      this.callFocusNoteHook((hooks) => hooks.focusStarted(open));
    }
  }

  /**
   * Who hears of a focus ending and opening (the focus note, 0.7.1), or null.
   * Hooks, not a reach into the plugin: LogManager's own tests need no stub,
   * and a hook that throws is caught here — it must never break an end.
   */
  setFocusNoteHooks(hooks: FocusNoteHooks | null): void {
    this.focusNoteHooks = hooks;
  }

  private callFocusNoteHook(call: (hooks: FocusNoteHooks) => void): void {
    const hooks = this.focusNoteHooks;
    if (!hooks) return;
    try {
      call(hooks);
    } catch (e) {
      logger.error("The focus note could not be told about the session", e);
    }
  }

  /**
   * Open a pause, at `at` (ms) — the last tick before a computer slept — or
   * now. The sleep check also passes `sleptUntil`, the tick that woke it: the
   * span between is about how long the computer slept, kept for the line's
   * Slept (0.7.0). The pause runs on past it, as any pause, until a resume or
   * the end; only the sleep in it is Slept.
   */
  pauseSession(at?: number, sleptUntil?: number) {
    const open = this.currentSession;
    if (!open) return;
    this.currentPauseStart = at === undefined ? moment() : moment(at);
    if (at !== undefined && sleptUntil !== undefined && sleptUntil > at) {
      open.sleeps = [...(open.sleeps ?? []), [at, sleptUntil]];
    }
    this.saveOpenSession();
  }

  resumeSession() {
    if (!this.currentSession || !this.currentPauseStart) return;

    const pauseEnd = moment();
    this.currentSession.pauses?.push({
      start: this.currentPauseStart,
      end: pauseEnd,
    });
    this.currentPauseStart = null;
    this.saveOpenSession();
  }

  /**
   * Save the open session on this device, seen running now (F23): at every
   * start, pause, resume and task change, once a minute while it runs
   * (heartbeat) and at unload. A quit or a crash then loses at most the time
   * since the last save: a minute on a computer, but a phone that suspends
   * the app saves nothing while it is away. Never after dispose — a session an unload's last
   * continuation opens will never run. Never with no log folder either (the
   * shipped default): ending it would write nothing, so the next start would
   * ask about a session it could only throw away.
   */
  private saveOpenSession(seenAt = Date.now()) {
    const open = this.currentSession;
    if (!this.device || !open || this.disposed || !this.keepsLog()) return;
    const saved: SavedSession = {
      mode: open.mode,
      taskName: open.taskName,
      taskPath: open.taskPath,
      taskId: open.taskId,
      startMs: open.startTime.valueOf(),
      pauses: open.pauses.map((p) => [p.start.valueOf(), p.end.valueOf()]),
      pauseStartMs: this.currentPauseStart ? this.currentPauseStart.valueOf() : null,
      scheduledMinutes: open.scheduledDurationMinutes,
      breakType: open.breakType ?? null,
      segments: this.closedSegments.map((segment) => ({
        taskName: segment.taskName,
        taskPath: segment.taskPath,
        taskId: segment.taskId,
        endMs: segment.end.valueOf(),
      })),
      plannedMs: this.device.plannedMs(),
      lastSeenMs: seenAt,
    };
    // The tail as far as the start knows it, so a recovered line keeps the
    // session's ID and what opened it, and Slept its sleeps.
    if (open.sessionId !== undefined) {
      saved.sessionId = open.sessionId;
      saved.startedBy = open.startedBy;
      saved.sleeps = (open.sleeps ?? []).map(([start, end]) => [start, end]);
    }
    this.device.storage.save(OPEN_SESSION_KEY, saved);
    this.openSaved = true;
  }

  /** Whether a session's lines are written at all: no log folder, no log.
   *  main.ts reads it too, for the running focus's box (review round 2). */
  keepsLog(): boolean {
    return Boolean(this.plugin.settings.logFolderPath);
  }

  /** The once-a-minute save while a session runs (main.ts's interval). Paused,
   *  there is nothing new to save: a recovered session ends where it paused. */
  heartbeat() {
    if (this.currentSession && !this.currentPauseStart) this.saveOpenSession();
  }

  /**
   * The clock's planned length changed (±5): saved at once, paused too. A
   * recovered focus counts its Overtime past it, and a ±5 made while paused
   * reached the device only at the next resume — so a quit before then
   * logged Overtime past the old length (F16).
   */
  plannedLengthChanged() {
    if (this.currentSession) this.saveOpenSession();
  }

  /**
   * The open session ended or was thrown away: nothing to recover. After
   * dispose (F19) a reloaded plugin may have saved its own session here
   * since, so the key is cleared only while it still holds this one — an end
   * whose write was under way at unload, its line in the log now.
   */
  private forgetOpenSession(open: ActiveSessionLog | null) {
    if (!this.device || !this.openSaved) return;
    this.openSaved = false;
    if (this.disposed && !(open && this.storedOpenSessionIs(open))) return;
    this.device.storage.save(OPEN_SESSION_KEY, null);
  }

  private storedOpenSessionIs(open: ActiveSessionLog): boolean {
    const stored = this.device
      ? readSavedSession(this.device.storage.load(OPEN_SESSION_KEY))
      : null;
    return stored?.mode === open.mode && stored.startMs === open.startTime.valueOf();
  }

  /**
   * The linked task changed mid-session. A different task is a SWITCH: with
   * "Split at the switch" the segment so far is kept for the task it was for,
   * if it ran a minute; a shorter one joins the next part, or the one before
   * it if it is the last (segmentLogs), and the default gives the whole
   * session to the task linked at the end (F52). `renamed` is the linked task
   * under a new name (a rename read off its 🆔), never a switch.
   */
  updateTask(newTaskName: string, newTaskPath?: string, newTaskId?: string, renamed = false) {
    const open = this.currentSession;
    if (!open) return;
    const next = {
      taskName: newTaskName || NO_TASK_LABEL,
      taskPath: newTaskPath,
      taskId: newTaskId,
    };
    if (!renamed && open.mode === "focus" && this.splitsAtSwitch() && !sameTask(open, next)) {
      const now = moment();
      if (this.segmentActiveSeconds(now) >= MIN_SESSION_SECONDS) {
        this.closedSegments.push({
          taskName: open.taskName,
          taskPath: open.taskPath,
          taskId: open.taskId,
          end: now,
        });
      }
    }
    open.taskName = next.taskName;
    open.taskPath = next.taskPath;
    open.taskId = next.taskId;
    this.saveOpenSession();
  }

  private splitsAtSwitch(): boolean {
    return resolveTaskSwitchLogging(this.plugin.settings.taskSwitchLogging) === "split";
  }

  /** The open session's pauses as they stand at `at`, an open one closed there. */
  private pausesAt(at: MomentLike): LoggedPause[] {
    const open = this.currentSession;
    if (!open) return [];
    const pauses = [...open.pauses];
    if (this.currentPauseStart) pauses.push({ start: this.currentPauseStart, end: at });
    return pausesUntil(pauses, at);
  }

  /** Active seconds of the segment still going: since the last switch, or the start. */
  private segmentActiveSeconds(at: MomentLike): number {
    const open = this.currentSession;
    if (!open) return 0;
    const last = this.closedSegments[this.closedSegments.length - 1];
    return activeSecondsWithin(this.pausesAt(at), last ? last.end : open.startTime, at);
  }

  /**
   * The open session's active time if it ended at `at` (ms), as its line would
   * write Total; null with no session open. What Stop's long-session question
   * is judged on.
   */
  openSessionActiveSeconds(at: number): number | null {
    const open = this.currentSession;
    if (!open) return null;
    const end = moment(at);
    return loggedTotalSeconds({
      startTime: open.startTime,
      endTime: end,
      pauses: this.pausesAt(end),
    });
  }

  /**
   * The instant (ms) the open session's active time reached `activeSeconds`,
   * pauses as they stood at `at` (activeReachedAt); null with no session open.
   * "End at planned end" ends there.
   */
  openSessionReachedAt(activeSeconds: number, at: number): number | null {
    const open = this.currentSession;
    if (!open) return null;
    return activeReachedAt(open.startTime, this.pausesAt(moment(at)), activeSeconds);
  }

  /**
   * Throw the open session away: no line, nothing counted. Reset (F7), and
   * the engine's guard against a stray session outliving its mode. A focus
   * thrown away tells the focus note it will write no line (0.7.5), so its
   * kept words may go on with the next focus — the only place a discarded
   * focus says so; an end closes its session without a word here.
   */
  discardSession() {
    const open = this.currentSession;
    this.closeOpenSession();
    if (
      open?.mode === "focus" &&
      open !== this.endingSession &&
      isSessionId(open.sessionId) &&
      !this.disposed
    ) {
      const sessionId = open.sessionId;
      this.callFocusNoteHook((hooks) => hooks.focusClosed(sessionId));
    }
  }

  /** The open session's fields cleared and its save forgotten, with no hook. */
  private closeOpenSession() {
    const open = this.currentSession;
    this.currentSession = null;
    this.currentPauseStart = null;
    this.closedSegments = [];
    // Every end comes through here too (endSession's finally), logged or
    // under a minute: either way there is nothing left to offer back.
    this.forgetOpenSession(open);
  }

  /**
   * The day the open session will be filed under — its START, as "Day starts
   * at" counts days — or null when none is open. The meter counts a running
   * session toward today only when this is today (F8).
   */
  openSessionDay(): string | null {
    if (!this.currentSession) return null;
    return logicalDate(this.currentSession.startTime, this.plugin.settings.dayStartHour);
  }

  /**
   * Close the active session and append its log line; invalidates today's
   * focus-total cache. True when the session counted — at least
   * MIN_SESSION_SECONDS of active time — and false when it did not or none was
   * open, in which case nothing is written and the engine adds no 🍅 and no
   * long-break step (F59). A failed write still counts: the time was worked.
   *
   * `end.endAt` ends it at that instant instead of now: the zero crossing that
   * auto-starts the next session ends this one at its planned end however late
   * the tick ran (F3). An open pause closes there, and pauses are cut to it.
   * `end.overtimeSeconds` is the active time past the planned end, the focus
   * line's Overtime; its other fields are the tail's (EndedBy, Planned, Cycle,
   * Dropped), written as given.
   */
  /**
   * The active seconds the last counted session gave the task linked at its
   * end: the whole session, or with "Split at the switch" every part logged
   * for that task (A, then B, then A again gives A both of its parts, as the
   * log does). Set anew by every session that counts, never added to. Set before
   * endSession resolves true; the 🍅 counter's time (0.7.4) reads it straight
   * after, while the end is still claimed.
   */
  lastLineSeconds = 0;

  async endSession(status: "finished" | "cancelled", end: SessionEnd = {}): Promise<boolean> {
    const open = this.currentSession;
    // After dispose it stays saved, for the next start to offer (F19): a
    // continuation of the unloaded plugin writes nothing.
    if (!open || this.disposed) return false;
    const closed = this.closedSegments;
    // Whether the store heard `ended`: a focus that did not is told it wrote
    // no line (focusClosed, in the finally) — exactly one of the two (0.7.5).
    let told = false;
    this.endingSession = open;

    try {
      const endTime = end.endAt === undefined ? moment() : moment(end.endAt);
      // A new list, never the open session's own: a pause or resume landing
      // while this line is written must not reach into it.
      const pauses = [...open.pauses];
      if (this.currentPauseStart) pauses.push({ start: this.currentPauseStart, end: endTime });

      const session: SessionLog = {
        ...open,
        pauses: pausesUntil(pauses, endTime),
        endTime,
        status,
        overtimeSeconds: end.overtimeSeconds ?? 0,
        endedBy: end.endedBy,
        plannedSeconds: end.plannedSeconds,
        cycle: end.cycle,
        droppedSeconds: end.droppedSeconds,
      };

      // The whole session is judged, a split one too: its segments are
      // lines, not sessions.
      if (loggedTotalSeconds(session) < MIN_SESSION_SECONDS) return false;
      const parts = segmentLogs(session, closed);
      // The parts logged for the task linked at the end — the session's own,
      // not the last LINE's: a last part under a minute is merged into the
      // part before it, another task's (A 10m, B 14m30s, A 30s logs A 600 and
      // B 900, and A is owed 10 minutes, not B's 15). A task with a 🆔 is the
      // same task under any name, so one renamed mid-session keeps its
      // earlier parts; and one that got its 🆔 mid-session keeps the parts
      // from before it had one, which carry its name and no 🆔.
      const own = (part: SessionLog) =>
        part.taskPath === session.taskPath &&
        ((session.taskId !== undefined && part.taskId === session.taskId) ||
          (part.taskId === undefined && part.taskName === session.taskName));
      this.lastLineSeconds = parts
        .filter(own)
        .reduce((sum, part) => sum + loggedTotalSeconds(part), 0);
      const written = await this.writeLog(parts);
      // Unload can land during the write; the reloaded plugin's store is
      // another, and this one's must hear nothing more.
      if (this.disposed) return true;
      if (session.mode === "focus" && isSessionId(session.sessionId)) {
        // The note goes on the last line: a split session's parts share the
        // ID, and the task linked at the end is the one the card names.
        const last = parts[parts.length - 1];
        const target: FocusNoteTarget = {
          sessionId: session.sessionId,
          path: written?.path ?? null,
          logged: written === null ? "none" : written.queued ? "queued" : "file",
          startMs: session.startTime.valueOf(),
          endMs: endTime.valueOf(),
          taskName: written?.taskName ?? last.taskName,
          taskPath: last.taskPath,
        };
        told = true;
        this.callFocusNoteHook((hooks) => hooks.ended(target));
      }
      return true;
    } finally {
      // Under a minute, or an end that threw: the focus writes no line, and
      // its kept words may go on with the next focus. Not once disposed: the
      // reloaded plugin's store is another (its startup look settles them).
      // Whether or not a session opened meanwhile — that guards the closing.
      if (!told && open.mode === "focus" && isSessionId(open.sessionId) && !this.disposed) {
        const sessionId = open.sessionId;
        this.callFocusNoteHook((hooks) => hooks.focusClosed(sessionId));
      }
      // In a finally (F22): a session left open after a failed end was
      // resumed by the next start, and that line then carried both sessions.
      // Only if it is still this session — one opened meanwhile is not ours.
      if (this.currentSession === open) this.closeOpenSession();
      if (this.endingSession === open) this.endingSession = null;
    }
  }

  /**
   * The linked task's note was renamed or moved — or a folder above it. The
   * open session and the segments a split closed follow it, and so does a
   * rename still waiting for its walk; a line logged with the old path would
   * be a dead link nothing repairs, as Obsidian has already updated its links
   * by then (C1).
   *
   * A DELETED note is not followed, on purpose: the lines still to be written
   * keep their link as it was, to the note now gone — what 0.6.8 wrote, and
   * what Obsidian leaves in the log's older lines of that task. Reviews count
   * only linked sessions and take the area from the link's alias, so the bare
   * name 0.6.9 first wrote there dropped that one session to "No Task". The
   * timer lets go of the task once that session ends (TimerEngine.onFileDelete).
   *
   * Nor once a folder it was in is renamed after it went: a link follows a
   * move only while a note is at its path or at the one the move gives it.
   * Obsidian updates only the links that lead to a note — a deleted note's
   * lead nowhere — so following by the path alone wrote a link to a path
   * that never held the note, while the older lines of that task kept the
   * old one. Both paths are asked because Obsidian says a folder was renamed
   * before it moves the notes in it, each of which then says so for itself
   * (FileSystemAdapter.rename, app.js 1.13.7): at the folder's word the note
   * is still at its old path, at its own already at the new one. A deleted
   * note is at neither.
   */
  taskNoteMoved(oldPath: string, newPath: string) {
    const isNote = (path: string) =>
      this.plugin.app.vault.getAbstractFileByPath(path) instanceof TFile;
    const follows = (from: string, to: string) => isNote(from) || isNote(to);
    const follow = (item: { taskPath?: string }) => {
      const from = item.taskPath;
      const moved = pathAfterMove(from, oldPath, newPath);
      if (from !== undefined && moved !== null && follows(from, moved)) item.taskPath = moved;
    };
    if (this.currentSession) follow(this.currentSession);
    this.closedSegments.forEach(follow);
    this.pendingRenames.forEach(follow);
    this.saveOpenSession();
    // The lines still to be written follow it too (F27): the sessions an
    // earlier run left, and the lines a write failed on — which Obsidian
    // would have updated with the rest of the log, had they been in it.
    this.changeUnfinished(follow);
    let changed = false;
    for (const entry of this.unwritten) {
      const lines = entry.lines.map((line) => taskLinkAfterMove(line, oldPath, newPath, follows));
      if (lines.every((line, i) => line === entry.lines[i])) continue;
      entry.lines = lines;
      changed = true;
    }
    if (changed && !this.disposed) this.saveUnwritten();
  }

  /** Apply `change` to each unfinished session and its segments, and save
   *  them if a task path moved. Never after dispose (F19): the stored list may
   *  be a reloaded plugin's by then. */
  private changeUnfinished(change: (item: { taskPath?: string }) => void) {
    let changed = false;
    const apply = (item: { taskPath?: string }) => {
      const before = item.taskPath;
      change(item);
      if (item.taskPath !== before) changed = true;
    };
    for (const saved of this.unfinished) {
      apply(saved);
      saved.segments.forEach(apply);
    }
    if (changed && !this.disposed) {
      this.device?.storage.save(UNFINISHED_SESSIONS_KEY, this.unfinished);
    }
  }

  /**
   * Rewrite a renamed task's past log lines, TASK_RENAME_DELAY_MS after the
   * last rename of it (F26). Obsidian saves a note every 2 s while it is being
   * typed in, and each save that changed the name walked and rewrote every log
   * — writing the half-typed names into history and through Sync. Walks run
   * one at a time; a rename of the same 🆔 meanwhile waits for the walk after.
   * The timer takes the new name at once: only history waits.
   */
  scheduleTaskRename(rename: TaskRename) {
    if (this.disposed) return;
    this.pendingRenames.set(rename.taskId, { ...rename });
    const waiting = this.renameTimers.get(rename.taskId);
    if (waiting !== undefined) window.clearTimeout(waiting);
    this.renameTimers.set(
      rename.taskId,
      window.setTimeout(() => this.startTaskRename(rename.taskId), TASK_RENAME_DELAY_MS)
    );
  }

  private startTaskRename(taskId: string) {
    this.renameTimers.delete(taskId);
    const rename = this.pendingRenames.get(taskId);
    this.pendingRenames.delete(taskId);
    if (!rename) return;
    void this.queueWalk(() => this.updateLoggedTaskName(rename));
  }

  /** Run `walk` once every walk queued before it has finished. */
  private queueWalk<T>(walk: () => Promise<T>): Promise<T> {
    const run = this.walks.then(walk);
    this.walks = run.then(
      () => undefined,
      (e: unknown) => logger.error("A log rewrite failed", e)
    );
    return run;
  }

  /** Resolves once every rewrite queued so far has finished. */
  walksSettled(): Promise<void> {
    return this.walks;
  }

  /**
   * Plugin unload: the renames still waiting are dropped, not started — no
   * vault writes from a plugin being turned off. "Refresh log task names by
   * ID" catches up on them. The open session is saved, seen running now, and
   * left saved: an update or a reload mid-session offers it back at the next
   * start (F23). Paused too, with the planned length as the clock has it now
   * (F16): it still ends where its pause began (savedSessionEnd).
   *
   * A goal change still waiting for its write (goalChanged) is not written
   * either, for the renames' reason: a vault write after unload would race
   * the reloaded plugin's own. It is kept on this device from the moment it
   * is made, and the next start writes it (writeWaitingGoals) while the day
   * it was made on is still today; a day that is over by then keeps the goal
   * it has (goalFor says why). Only a device that keeps nothing (storage
   * full or blocked) loses it the same day.
   */
  dispose() {
    if (this.currentSession) this.saveOpenSession();
    this.disposed = true;
    this.renameTimers.forEach((timer) => window.clearTimeout(timer));
    this.renameTimers.clear();
    this.pendingRenames.clear();
    if (this.goalTimer !== null) window.clearTimeout(this.goalTimer);
    this.goalTimer = null;
  }

  /** A log line's link as a vault path (resolveLogLink). */
  private readonly resolveLink: ResolveLink = (linktext, sourcePath) =>
    resolveLogLink(this.plugin.app, linktext, sourcePath);

  /**
   * Rewrite the past lines of a renamed task: the lines carrying its 🆔 whose
   * own link leads to its note (renameLogContent). Each file through
   * Vault.process, which reads and writes in one step, so a session line
   * appended meanwhile is never lost (F25); a file that fails is reported and
   * the walk goes on (F41). Files that would not change are not written.
   */
  async updateLoggedTaskName(rename: TaskRename) {
    const folderPath = this.plugin.settings.logFolderPath;
    if (!folderPath || !rename.taskId) return;

    const app = this.plugin.app;
    const files = filesInFolder(app, folderPath).filter((f) => f.extension === "md");
    let failed = 0;

    for (const file of files) {
      try {
        const content = await app.vault.read(file);
        if (!content.includes(rename.taskId)) continue;
        if (renameLogContent(content, file.path, rename, this.resolveLink).lines === 0) continue;
        await app.vault.process(
          file,
          (data) => renameLogContent(data, file.path, rename, this.resolveLink).content
        );
      } catch (e) {
        failed++;
        logger.warn(`Could not rename the task in "${file.path}"`, e);
      }
    }

    if (failed > 0) {
      new Notice(
        `Gentle pomodoro: couldn't rename the task in ${failed} log file(s). Run "Refresh log task names by ID" to try again.`
      );
    }
  }

  /**
   * "Refresh log task names by ID": every 🆔 line takes its task's name as the
   * task line reads now — a rename made while the task was not linked never
   * reached the log. A dry run first, then a dialog with the count and a few
   * examples, then the write (F12). One at a time.
   */
  async refreshLoggedTaskNamesById(
    confirm: (options: ConfirmOptions) => Promise<boolean> = (options) =>
      confirmAction(this.plugin.app, options)
  ) {
    if (this.refreshInFlight) return;
    this.refreshInFlight = true;
    try {
      await this.refreshTaskNames(confirm);
    } catch (e) {
      logger.error("Failed to refresh the log's task names", e);
      new Notice(
        "Gentle pomodoro: couldn't refresh the task names — see the developer console for details."
      );
    } finally {
      this.refreshInFlight = false;
    }
  }

  private async refreshTaskNames(confirm: (options: ConfirmOptions) => Promise<boolean>) {
    const folderPath = this.plugin.settings.logFolderPath;
    if (!folderPath) {
      new Notice("Gentle pomodoro: log folder path is not set.");
      return;
    }

    const app = this.plugin.app;
    const logFiles = filesInFolder(app, folderPath).filter((f) => f.extension === "md");
    if (logFiles.length === 0) {
      // A stored top level or capitalisation the vault lacks: the timer still
      // writes the logs, so say what is wrong instead of "none found" (F29).
      const problem = logFolderProblem(folderPath, app.vault);
      new Notice(
        problem
          ? logFolderProblemNotice(folderPath, problem)
          : "Gentle pomodoro: no log files found."
      );
      return;
    }

    // Read everything first — the logs, then the notes their 🆔 lines link to
    // — so the plan, and later the write inside Vault.process, run without
    // awaiting anything.
    const logs: { file: TFile; content: string }[] = [];
    let failedFiles = 0;
    for (const file of logFiles) {
      try {
        logs.push({ file, content: await app.vault.read(file) });
      } catch (e) {
        failedFiles++;
        logger.warn(`Could not read "${file.path}"`, e);
      }
    }
    const notes = await this.readRefreshNotes(logs);

    const skipped = emptyRefreshSkips();
    const renamed: RefreshedName[] = [];
    const changing: TFile[] = [];
    for (const { file, content } of logs) {
      const plan = refreshLogContent(content, file.path, notes);
      for (const kind of REFRESH_SKIPS) skipped[kind] += plan.skipped[kind];
      if (plan.renamed.length === 0) continue;
      renamed.push(...plan.renamed);
      changing.push(file);
    }
    const leftAlone = refreshLeftAlone(skipped, failedFiles);

    if (renamed.length === 0) {
      new Notice(`Gentle pomodoro: no task names to update.${leftAlone}`);
      return;
    }

    const confirmed = await confirm({
      title: "Update task names in the log?",
      body: `${renamed.length} log line(s) in ${changing.length} file(s) will take their task's current name. Each line keeps its own tags.`,
      list: refreshExamples(renamed),
      ctaText: `Update ${renamed.length} line(s)`,
    });
    if (!confirmed) return;

    const written = await this.queueWalk(() => this.writeRefresh(changing, notes));
    new Notice(
      `Gentle pomodoro: updated ${written.lines} line(s) in ${written.files} file(s).${refreshLeftAlone(skipped, failedFiles + written.failed)}`
    );
  }

  /** The notes the logs' 🆔 lines link to, read once each (CRLF-safe: read only). */
  private async readRefreshNotes(
    logs: readonly { file: TFile; content: string }[]
  ): Promise<RefreshNotes> {
    const app = this.plugin.app;
    const read = new Map<string, readonly string[] | null>();
    for (const { file, content } of logs) {
      for (const path of refreshTargets(content, file.path, this.resolveLink)) {
        if (read.has(path)) continue;
        const note = app.vault.getAbstractFileByPath(path);
        try {
          read.set(
            path,
            note instanceof TFile ? (await app.vault.read(note)).split(/\r?\n/) : null
          );
        } catch (e) {
          read.set(path, null);
          logger.warn(`Could not read "${path}"`, e);
        }
      }
    }
    return { resolve: this.resolveLink, lines: (path) => read.get(path) ?? null };
  }

  /** Refresh's write: each file through Vault.process, planned again on what it holds then. */
  private async writeRefresh(files: readonly TFile[], notes: RefreshNotes) {
    const app = this.plugin.app;
    const written = { lines: 0, files: 0, failed: 0 };
    for (const file of files) {
      let lines = 0;
      try {
        await app.vault.process(file, (data) => {
          const plan = refreshLogContent(data, file.path, notes);
          lines = plan.renamed.length;
          return plan.content;
        });
      } catch (e) {
        written.failed++;
        logger.warn(`Could not update "${file.path}"`, e);
        continue;
      }
      written.lines += lines;
      if (lines > 0) written.files++;
    }
    return written;
  }

  /**
   * The 🆔s the log names that sit on more than one task line of their note,
   * not one of them the single open line (F2, duplicateTaskIds) — sessions of
   * such a task are never renamed, so Check log lists them. Notes that cannot
   * be read are passed over.
   */
  async findDuplicateTaskIds(): Promise<DuplicateTaskId[]> {
    const folderPath = this.plugin.settings.logFolderPath;
    if (!folderPath) return [];
    const app = this.plugin.app;
    const logs: { file: TFile; content: string }[] = [];
    for (const file of filesInFolder(app, folderPath).filter((f) => f.extension === "md")) {
      try {
        logs.push({ file, content: await app.vault.read(file) });
      } catch (e) {
        logger.warn(`Could not read "${file.path}"`, e);
      }
    }

    const logged = new Map<string, Set<string>>();
    for (const { file, content } of logs) {
      for (const line of content.split(/\r?\n/).slice(frontmatterRowCount(content))) {
        const parsed = parseLogLine(line);
        const taskId = parsed ? logTaskId(parsed) : null;
        const link = parsed?.task?.path;
        if (!taskId || !link) continue;
        const path = this.resolveLink(link, file.path);
        if (path === null) continue;
        const ids = logged.get(path) ?? new Set<string>();
        ids.add(taskId);
        logged.set(path, ids);
      }
    }

    const found: DuplicateTaskId[] = [];
    for (const [path, ids] of logged) {
      const note = app.vault.getAbstractFileByPath(path);
      if (!(note instanceof TFile)) continue;
      try {
        const twice = duplicateTaskIds(await app.vault.read(note));
        for (const taskId of twice) if (ids.has(taskId)) found.push({ taskId, path });
      } catch (e) {
        logger.warn(`Could not read "${path}"`, e);
      }
    }
    return found;
  }

  /** The sessions an earlier run left unfinished, oldest first. */
  unfinishedSessions(): readonly SavedSession[] {
    return this.unfinished;
  }

  /**
   * Ask about each session an earlier run left open (F23): "log" writes it,
   * ended where it was last seen running; "discard" forgets it; "later" — the
   * dialog closed — keeps it for the next start. One question at a time, and
   * one round at a time. Not asked while no log folder is set: "Log it" could
   * write nothing, and the session would be forgotten. They wait, kept, for a
   * start with a folder. Never once disposed (F19): the reloaded plugin asks
   * again, and an answer here too wrote the session twice.
   *
   * `long` is what Stop would have asked about it (recoveredLongSession), or
   * null: a focus past the long-session threshold and its plan is offered a
   * third answer, "planned", which logs it as Stop's "End at planned end"
   * would have (F18). Judged on the setting as it is now.
   */
  async offerUnfinishedSessions(
    ask: (saved: SavedSession, long: LongSessionQuestion | null) => Promise<RecoveryAnswer>
  ) {
    if (this.offering || !this.keepsLog()) return;
    this.offering = true;
    try {
      for (const saved of [...this.unfinished]) {
        if (this.disposed) break;
        // A focus whose line is already in the log, or waiting in the queue,
        // is never offered (0.7.5): an end whose write landed as Obsidian
        // closed saved it as open, and "Log it" wrote it a second time. Found
        // by its Session ID, so a session saved by 0.6.9 (none) is asked.
        if (saved.mode === "focus" && isSessionId(saved.sessionId)) {
          let inLog = false;
          try {
            inLog = await this.hasSessionLine(saved.sessionId, saved.startMs);
          } catch (e) {
            logger.warn("Could not look for an unfinished session's line in the log", e);
          }
          if (this.disposed) break;
          if (inLog) {
            this.forgetUnfinished(saved);
            continue;
          }
        }
        const long = recoveredLongSession(
          saved,
          (ms) => moment(ms),
          this.plugin.settings.longSessionPromptHours
        );
        let answer: RecoveryAnswer;
        try {
          answer = await ask(saved, long);
        } catch (e) {
          logger.error("Could not ask about an unfinished session", e);
          answer = "later";
        }
        if (this.disposed) break;
        if (answer === "log") await this.logUnfinished(saved);
        else if (answer === "planned" && long !== null) {
          await this.logUnfinished(saved, plannedSessionEnd(long));
        } else if (answer === "discard") {
          this.forgetUnfinished(saved);
          // It will write no line: a note kept for it may go on with the next
          // focus (0.7.5). "Later" says nothing — it may still be logged.
          if (saved.mode === "focus" && isSessionId(saved.sessionId)) {
            const sessionId = saved.sessionId;
            this.callFocusNoteHook((hooks) => hooks.focusClosed(sessionId));
          }
        }
      }
    } finally {
      this.offering = false;
    }
  }

  /**
   * Write an unfinished session's line(s), status finished, ended where it was
   * last seen — or at `end`, the planned end (F18) — and under a minute,
   * nothing (F59). Not counted toward the 🍅
   * or the long-break count: those belong to a session the timer ends, and
   * this one was ended by a quit. A write that fails is kept like any other
   * (F53), so the session is forgotten here either way — unless the log
   * folder was emptied while the question was open: then nothing could be
   * written or kept, and it waits for the next start. After dispose nothing
   * (F19): the reloaded plugin offers it.
   *
   * A focus with a Session ID tells the focus note (0.7.5): `recovered` with
   * the line it wrote — a note kept for it goes on that line — or, under a
   * minute, `focusClosed`: no line, so its note may go on with the next focus.
   * Nothing once disposed.
   */
  async logUnfinished(
    saved: SavedSession,
    end?: { endAt: number; overtimeSeconds: number; droppedSeconds?: number }
  ): Promise<void> {
    if (this.disposed || !this.keepsLog()) return;
    const { session, closed } = recoveredSession(saved, (ms) => moment(ms), end);
    const counted = loggedTotalSeconds(session) >= MIN_SESSION_SECONDS;
    const parts = counted ? segmentLogs(session, closed) : [];
    let written: WrittenLog | null = null;
    try {
      if (counted) written = await this.writeLog(parts);
    } finally {
      this.forgetUnfinished(saved);
    }
    const sessionId = saved.sessionId;
    if (this.disposed || saved.mode !== "focus" || !isSessionId(sessionId)) return;
    if (!counted) {
      this.callFocusNoteHook((hooks) => hooks.focusClosed(sessionId));
      return;
    }
    if (written === null) return;
    // Built as endSession builds it: the note goes on the last line.
    const last = parts[parts.length - 1];
    const target: FocusNoteTarget = {
      sessionId,
      path: written.path,
      logged: written.queued ? "queued" : "file",
      startMs: session.startTime.valueOf(),
      endMs: session.endTime.valueOf(),
      taskName: written.taskName,
      taskPath: last.taskPath,
    };
    this.callFocusNoteHook((hooks) => hooks.recovered(target));
  }

  /**
   * Take a session off the unfinished list. After dispose (F19) the stored
   * list may be a reloaded plugin's: this instance's own is never written over
   * it, and only this session is taken out of it — a Log it whose write was
   * under way at unload, its line in the log now.
   */
  private forgetUnfinished(saved: SavedSession) {
    this.unfinished = this.unfinished.filter((other) => !sameSavedSession(other, saved));
    const storage = this.device?.storage;
    if (!storage) return;
    const list: unknown[] = this.disposed
      ? storedWithout(storage.load(UNFINISHED_SESSIONS_KEY), saved)
      : this.unfinished;
    storage.save(UNFINISHED_SESSIONS_KEY, list.length > 0 ? list : null);
  }

  /**
   * Write the lines a write failed on (F53), oldest first, before the next
   * write and at startup. A line the file already holds is not written again:
   * a write that "failed" by timing out may have landed after all (F38). Stops
   * at the first entry that still fails, keeping it and the ones after it.
   * Resolves to the number of lines written; one run at a time.
   */
  retryUnwrittenLines(): Promise<number> {
    // Never rejects: it runs ahead of every session's write, and from startup
    // with nobody to catch it.
    this.retrying ??= this.retryUnwritten()
      .catch((e: unknown) => {
        logger.error("Could not retry the unwritten session lines", e);
        return 0;
      })
      .finally(() => {
        this.retrying = null;
      });
    return this.retrying;
  }

  private async retryUnwritten(): Promise<number> {
    let written = 0;
    let focus = false;
    // The Session IDs of the focus lines written, for the focus note (0.7.5):
    // a note owed to one of them waited for its line, and it is there now.
    const sessionIds: string[] = [];
    while (this.unwritten.length > 0) {
      const entry = this.unwritten[0];
      try {
        await this.ensureFolder(entry.folder);
        await this.appendLines(entry.path, entry.lines, true);
      } catch (e) {
        logger.warn(
          `Still couldn't write ${entry.lines.length} session line(s) to "${entry.path}"`,
          e
        );
        break;
      }
      this.unwritten.shift();
      this.saveUnwritten();
      written += entry.lines.length;
      focus ||= entry.focus;
      for (const line of entry.lines) {
        const parsed = parseLogLine(line);
        const sessionId = parsed?.kind === "focus" ? parsed.values.get("Session") : undefined;
        if (isSessionId(sessionId) && !sessionIds.includes(sessionId)) sessionIds.push(sessionId);
      }
    }
    if (focus) this.invalidateTodayTotal();
    if (written > 0) new Notice(unwrittenLinesWrittenMessage(written));
    if (sessionIds.length > 0 && !this.disposed) {
      this.callFocusNoteHook((hooks) => hooks.linesWritten(sessionIds));
    }
    return written;
  }

  private saveUnwritten() {
    this.device?.storage.save(
      UNWRITTEN_LINES_KEY,
      this.unwritten.length > 0 ? this.unwritten : null
    );
  }

  /**
   * Write a session's lines — one, or one per segment of a split session.
   * Says where they went (WrittenLog): null with no log folder, `queued` when
   * the write failed and they wait to be retried. endSession hands that to the
   * focus note, and so does a recovered session's caller (logUnfinished, 0.7.5).
   */
  private async writeLog(parts: SegmentLine[]): Promise<WrittenLog | null> {
    // Lines that failed before go first, so the file keeps its order.
    await this.retryUnwrittenLines();

    if (!this.keepsLog()) return null; // Logging disabled if no path set
    const folderPath = this.plugin.settings.logFolderPath;

    const app = this.plugin.app;

    // Refresh task name from file if ID is available (handles renames) — but
    // not for the 🍅 counter's count, which is not a rename (taskNameAfterEdit).
    // A read that fails (an iCloud file not downloaded, Obsidian's 60 s file
    // timeout) keeps the linked name: it threw out of endSession before the
    // write, and the session was lost (F22).
    for (const part of parts) {
      if (part.mode !== "focus" || !part.taskId || !part.taskPath) continue;
      try {
        // By the name when the 🆔 is on several lines: the open copy whose
        // name it is, else the one open copy — a ticked copy's name too, as
        // the timer follows a task copied forward — or none (F2, resolveIdLine).
        // Not for a segment a switch closed: its name is history, and a ticked
        // copy it names keeps it — or the time worked on the old copy before
        // the new one was picked was logged under the new one's name.
        const taskText = await findTaskTextById(
          app,
          part.taskPath,
          part.taskId,
          part.taskName,
          part.closedBySwitch !== true
        );
        if (taskText !== null) {
          part.taskName = taskNameAfterEdit(part.taskName, taskText);
        }
      } catch (e) {
        logger.warn("Could not read the task's note; logging the linked name", e);
      }
    }

    const normalizedFolder = normalizePath(folderPath);

    // Filed under the day the session STARTED, as "Day starts at" counts days
    // — every line of a split session too, under the day its first began.
    const session = parts[0];
    const dateStr = logicalDate(session.startTime, this.plugin.settings.dayStartHour);
    const filePath = dailyLogPath(folderPath, dateStr);

    // Format the lines via the pure helper (logLine.ts; tests/logManager.test.ts),
    // each with this device's name as it is now (0.7.0's Device) — the timer's
    // lines and a recovery's, never Add's, which writes its own.
    const device = this.device ? readDeviceName(this.device.storage) : "";
    const lines = parts.map((part) => formatLogLine({ ...part, device }));

    // Writes can fail on mobile (Obsidian Sync / iCloud conflicts, locked files).
    // Catch here so a write failure never breaks the timer state machine — the
    // caller (endSession → handleFinished/skip) still resolves and advances —
    // and so the user is told instead of losing the session silently.
    try {
      await this.ensureFolder(normalizedFolder);
      await this.appendLines(filePath, lines);
    } catch (e) {
      // The line itself goes to the console and stays on this device to be
      // written later (F53). Until 0.6.9 only the error was logged, and the
      // session's start, end and total were gone for good.
      logger.error(`Failed to write the session log; it will be retried:\n${lines.join("\n")}`, e);
      this.unwritten.push({
        path: filePath,
        folder: normalizedFolder,
        lines,
        focus: session.mode === "focus",
      });
      this.saveUnwritten();
      new Notice(UNWRITTEN_LINE_NOTICE);
      return { path: filePath, queued: true, taskName: parts[parts.length - 1].taskName };
    }

    if (session.mode === "focus") {
      // Invalidate both total caches: the inner one here, and the plugin-level
      // TTL, so the next emit's refetch reads the fresh file immediately and
      // the goal notice (which fires from that refetch's landing) arrives with
      // the end-of-session bell instead of up to a TTL later.
      this.invalidateTodayTotal();
    }
    return { path: filePath, queued: false, taskName: parts[parts.length - 1].taskName };
  }

  /**
   * Put `note` on a session's line, or take it off (null), for the card and the
   * command (0.7.1); Fix a logged session rewrites its line itself (logEditor.ts,
   * logTools.ts). Only the line of `target.sessionId`, its last focus
   * line (setSessionNote), and only when the text changes.
   *
   * 1. The lines still waiting are written first, oldest first. A line of
   *    this session still waiting after that is "waiting": a note goes only
   *    on a line in the file, never into the queue, which keeps each line as
   *    the timer wrote it.
   * 2. The file is the one the line went to. When that path is gone — the
   *    index behind the adapter's write, or the log folder setting changed to
   *    where the files now are — the line is looked for by its Session ID
   *    under the log folder setting as it is now: its own day's file, then
   *    today's and the day before's. `moved` is told where it was found.
   *    None: "no-file". Nothing follows a log file or folder renamed in the
   *    file explorer: until the setting names the new folder, that is
   *    "no-file": the Notice says the file is not there, and the draft is kept.
   * 3. One Vault.process decides, on the file's text as it is then: no such
   *    line, "missing"; the note already there, "unchanged" (Obsidian writes
   *    nothing when the text comes back as it was given); else "saved". Never
   *    decided on a cached read, which can be behind another device's change.
   */
  async writeSessionNote(
    target: FocusNoteTarget,
    note: FocusNote | null,
    moved: (path: string) => void = () => undefined
  ): Promise<NoteWriteResult> {
    if (this.disposed) return "failed";
    try {
      await this.retryUnwrittenLines();
      if (this.disposed) return "failed";
      const waiting = this.unwritten.some((entry) =>
        entry.lines.some((line) => parseLogLine(line)?.values.get("Session") === target.sessionId)
      );
      if (waiting) return "waiting";

      const file = await this.sessionNoteFile(target);
      if (file === null) return "no-file";
      if (file.path !== target.path) moved(file.path);

      let result: NoteWriteResult = "missing";
      await this.plugin.app.vault.process(file, (data) => {
        const next = setSessionNote(data, target.sessionId, note);
        if (next === null) {
          result = "missing";
          return data;
        }
        result = next === data ? "unchanged" : "saved";
        return next;
      });
      return result;
    } catch (e) {
      logger.error("Could not save the focus note", e);
      return "failed";
    }
  }

  /**
   * The log file holding `target`'s line: its own path, or else — the path
   * gone — the first of its day's, today's and the day before's files under
   * the log folder as it is now that holds a focus line of that session.
   */
  private async sessionNoteFile(target: FocusNoteTarget): Promise<TFile | null> {
    const vault = this.plugin.app.vault;
    const own = target.path === null ? null : vault.getAbstractFileByPath(target.path);
    if (own instanceof TFile) return own;
    const settings = this.plugin.settings;
    if (!settings.logFolderPath) return null;
    const days = [
      logicalDate(moment(target.startMs), settings.dayStartHour),
      logicalDate(moment(), settings.dayStartHour),
      logicalDateBefore(moment(), settings.dayStartHour, 1),
    ];
    for (const path of new Set(days.map((day) => dailyLogPath(settings.logFolderPath, day)))) {
      const file = vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      if (readSessionNote(await vault.read(file), target.sessionId).found) return file;
    }
    return null;
  }

  /**
   * Session `sessionId`'s focus line as a note target (0.7.5), for the startup
   * look at notes kept for a focus that was running at unload: first the lines
   * waiting in the retry queue (`logged: "queued"`), else the files a note's
   * write looks in — the start's day's, today's and the day before's, "Day
   * starts at" counted, under the log folder as it is now — on cached reads.
   * The session's LAST focus line (sessionNoteLine), as a note goes there.
   * Null when there is none, or when its Start or End cannot be read. A read
   * that fails throws: "not found" is an answer the caller acts on.
   */
  async findSessionLine(sessionId: string, startMs: number): Promise<FocusNoteTarget | null> {
    const found = await this.searchSessionLine(sessionId, startMs);
    if (found === null) return null;
    const start = readLogTime(found.line.start);
    const end = readLogTime(found.line.end);
    if (start === null || end === null) return null;
    return {
      sessionId,
      path: found.path,
      logged: found.queued ? "queued" : "file",
      startMs: start * 1000,
      endMs: end * 1000,
      taskName: found.line.taskName,
    };
  }

  /**
   * Whether a focus line of session `sessionId` is in the log or waiting in
   * the retry queue (0.7.5) — findSessionLine's search, its times readable or
   * not. The recovery dialog never offers such a session.
   */
  async hasSessionLine(sessionId: string, startMs: number): Promise<boolean> {
    return (await this.searchSessionLine(sessionId, startMs)) !== null;
  }

  private async searchSessionLine(
    sessionId: string,
    startMs: number
  ): Promise<{ path: string; queued: boolean; line: SessionNoteLine } | null> {
    if (!isSessionId(sessionId)) return null;
    // The queue first, newest entry first: its lines are what the timer wrote,
    // and a session's lines all went into one entry.
    for (let i = this.unwritten.length - 1; i >= 0; i--) {
      const entry = this.unwritten[i];
      const line = sessionNoteLine(entry.lines.join("\n"), sessionId);
      if (line !== null) return { path: entry.path, queued: true, line };
    }
    const settings = this.plugin.settings;
    if (!settings.logFolderPath) return null;
    const vault = this.plugin.app.vault;
    const days = [
      logicalDate(moment(startMs), settings.dayStartHour),
      logicalDate(moment(), settings.dayStartHour),
      logicalDateBefore(moment(), settings.dayStartHour, 1),
    ];
    for (const path of new Set(days.map((day) => dailyLogPath(settings.logFolderPath, day)))) {
      const file = vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      const line = sessionNoteLine(await vault.cachedRead(file), sessionId);
      if (line !== null) return { path: file.path, queued: false, line };
    }
    return null;
  }

  /**
   * The note a target's line holds now, for display only — the command after
   * a restart, when nothing on this device knows it. A cached read: it
   * decides no write. Null when there is none, or no such line or file.
   */
  async readSessionNoteFor(target: FocusNoteTarget): Promise<FocusNote | null> {
    if (target.path === null) return null;
    const vault = this.plugin.app.vault;
    const file = vault.getAbstractFileByPath(target.path);
    if (!(file instanceof TFile)) return null;
    try {
      const read = readSessionNote(await vault.cachedRead(file), target.sessionId);
      return read.found ? read.note : null;
    } catch (e) {
      logger.warn(`Could not read the focus note in "${target.path}"`, e);
      return null;
    }
  }

  /**
   * The newest focus line a note can go on (lastSessionNoteTarget) in today's
   * log, else the day before's ("Day starts at" counted) — for the command's
   * choice of the last session (focusNote.ts, chooseLastSession). Cached
   * reads: what is shown, not what is written. Null with no folder or none.
   */
  async lastLoggedSessionNote(): Promise<FileNoteLine | null> {
    const settings = this.plugin.settings;
    if (!settings.logFolderPath) return null;
    const vault = this.plugin.app.vault;
    const days = [
      logicalDate(moment(), settings.dayStartHour),
      logicalDateBefore(moment(), settings.dayStartHour, 1),
    ];
    for (const day of days) {
      const path = dailyLogPath(settings.logFolderPath, day);
      const file = vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      try {
        const content = await vault.cachedRead(file);
        const line = lastSessionNoteTarget(content);
        if (line === null) continue;
        const read = readSessionNote(content, line.sessionId);
        return { path: file.path, line, note: read.found ? read.note : null };
      } catch (e) {
        logger.warn(`Could not read "${path}"`, e);
      }
    }
    return null;
  }

  /**
   * The linked task's newest focus note, for the "Last time" line under the
   * task button (0.7.1): today's log, then each logical day before it
   * ("Day starts at" counted) for FOCUS_NOTE_LOOKBACK_DAYS days in all,
   * stopping at the first file that holds one; within a file, the newest line
   * (newestFocusNote). Which lines are the task's:
   *  - with a 🆔, those carrying it, wherever they link — a task copied
   *    forward keeps its 🆔, and its notes follow it;
   *  - without, those carrying no 🆔 whose link leads to the task's note
   *    (resolveLogLink, the log file as source) under the name the writer
   *    gave it (sanitizeAlias), the counter's markers aside (countFreeTaskName:
   *    a count is not a rename). A task whose text was edited since loses its
   *    earlier notes; accepted.
   * Cached reads: what is shown, not what is written. A missing file is
   * passed over, and so is one that cannot be read. Null with no folder.
   */
  async lastTaskNote(task: LinkedTask): Promise<LastTaskNote | null> {
    const settings = this.plugin.settings;
    if (!settings.logFolderPath) return null;
    const vault = this.plugin.app.vault;
    const alias = countFreeTaskName(sanitizeAlias(task.name));
    const now = moment();
    for (let daysAgo = 0; daysAgo < FOCUS_NOTE_LOOKBACK_DAYS; daysAgo++) {
      const day = logicalDateBefore(now, settings.dayStartHour, daysAgo);
      const path = dailyLogPath(settings.logFolderPath, day);
      const file = vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      let content: string;
      try {
        content = await vault.cachedRead(file);
      } catch (e) {
        logger.warn(`Could not read "${path}"`, e);
        continue;
      }
      const found = newestFocusNote(content, (parsed) => {
        const id = logTaskId(parsed);
        if (task.id) return id === task.id;
        if (id !== null || parsed.task?.path === undefined) return false;
        return (
          countFreeTaskName(parsed.task.name) === alias &&
          this.resolveLink(parsed.task.path, file.path) === task.path
        );
      });
      if (found) return { ...found, daysAgo, day };
    }
    return null;
  }

  /** Forget today's focus total, here and in the plugin's tracker, so the next
   *  read goes to the file. After a session is written, and when the log
   *  folder changes (0.6.8) — the cache is keyed on the date alone, so it
   *  would otherwise keep serving the old folder's total until its TTL ran
   *  out. */
  invalidateTodayTotal(): void {
    this.focusTotalCacheAt = 0;
    this.plugin.invalidateFocusTotalCache();
  }

  /** Create the log folder if missing, tolerating a sync race that creates it first. */
  private async ensureFolder(normalizedFolder: string) {
    await ensureLogFolder(this.plugin.app, normalizedFolder);
  }

  /**
   * Append a session's lines to the daily log, creating the file if needed —
   * in one write, so a split session's lines land together or not at all.
   *
   * An indexed file goes through Vault.process (F39): it reads and writes in
   * one step, and appendToLog keeps the file's line endings and leaves no
   * blank line. A new file is created ending in a line break.
   *
   * When create() fails because the file is there after all — the index lags
   * the disk on mobile and right after a sync — the lines are appended through
   * the adapter. Only then (F38): until 0.6.9 every failure took this path, so
   * a create that timed out while its write still landed got the same line
   * appended a second time, and the session counted twice. So it also never
   * appends a block whose last line is already the file's last line.
   *
   * `retry`: lines kept from a failed write, which skip any line the file
   * already holds, wherever it is.
   *
   * Today's file records the goal as it is set now in the same write
   * (goalFor): written or updated while the goal is on, taken out while it is
   * off (recordLogGoal). A past day's file keeps what it has, and one created
   * now gets the setting (goalFor). The adapter's
   * append cannot — it adds to the end — so the next write does: a session's,
   * or a change of the setting (goalChanged).
   */
  private async appendLines(filePath: string, lines: string[], retry = false) {
    const app = this.plugin.app;
    const existing = app.vault.getAbstractFileByPath(filePath);
    const goal = this.goalFor(filePath, existing instanceof TFile ? existing : null);
    const record = (data: string) => (goal === null ? data : recordLogGoal(data, goal));
    if (existing instanceof TFile) {
      await app.vault.process(existing, (data) =>
        record(appendToLog(data, retry ? linesNotIn(data, lines) : lines))
      );
      return;
    }
    try {
      await app.vault.create(filePath, record(appendToLog("", lines)));
    } catch (e) {
      if (!isAlreadyExists(e) && !(await app.vault.adapter.exists(filePath))) throw e;
      const data = await app.vault.adapter.read(filePath);
      const landed = lastLogLine(data) === lines[lines.length - 1];
      const todo = retry ? linesNotIn(data, lines) : landed ? [] : lines;
      if (todo.length === 0) return;
      await app.vault.adapter.append(filePath, appendToLog(data, todo).slice(data.length));
    }
  }

  /**
   * The goal to record in the log file at `filePath` (logFrontmatter.ts), the
   * one at `file` — null when there is none yet, and the write creates it:
   *
   * - the file of the day it is now ("Day starts at" counted): the daily goal
   *   setting, 0 when that goal is off, which takes a recorded one out;
   * - a past day's file being created: the setting as it is now. It recorded
   *   none while it was today, as it was not there: its only session ran past
   *   midnight, or a failed write is being retried. The setting now is the
   *   nearest this device knows of the goal that day ended with — off by a
   *   change made since;
   * - any other: null, which leaves the file's goal as it is. A past day's
   *   file keeps the goal that day had: a session that started before
   *   midnight and is written after it goes into yesterday's file and leaves
   *   its goal alone; and a goal change kept for a day that is over is let go
   *   unwritten (writePendingGoals — the maintainer's call). That write would
   *   run late, at the next start or when a suspended phone wakes, and so
   *   usually before Obsidian Sync has pulled what another device wrote into
   *   that file since. Sync then merges the two texts, and its merge of two
   *   different numbers keeps the stale one or makes a third (a kept 240 over
   *   a later 90 gave 490, through 1.13.7's own merge); no file time can tell,
   *   as the later write is not on this device yet. What a day loses instead
   *   is a change made after its last session in the moment before a quit or
   *   a suspend — and only when the next start is on a later day.
   *
   * Two devices whose settings differ, each writing the same day's file
   * before Sync carries the other's version over, can still leave such a
   * number in today's file: nothing on one device can see a write that has
   * not reached it.
   */
  private goalFor(filePath: string, file: TFile | null): number | null {
    if (filePath !== this.todayLogPath() && file !== null) return null;
    return resolveGoalMinutes(this.plugin.settings.dailyFocusGoalMinutes);
  }

  /** Today's log file, "Day starts at" counted; null with no log folder. */
  private todayLogPath(): string | null {
    const settings = this.plugin.settings;
    if (!settings.logFolderPath) return null;
    return dailyLogPath(settings.logFolderPath, logicalDate(moment(), settings.dayStartHour));
  }

  /**
   * The daily goal setting changed (the settings tab): the file of the day it
   * changed on records the value set last that day — so a goal changed after
   * the day's last session is the one the day keeps once it is past, not the
   * number its last session wrote. One write, LOG_GOAL_WRITE_DELAY_MS after
   * the last change: the settings commit every keystroke before 1.13.
   *
   * The day is taken now, at the change, never when the write runs: a phone
   * suspends the app, and a timer set at 22:00 can fire the next morning,
   * when today's file is another, which held nothing of the change (it may
   * not exist yet). A write that runs once the day it was made on is over
   * writes nothing — that day keeps the goal it has (goalFor says why) — and
   * a change in a day's last moment is no exception. The new day's own file
   * is given the setting by its first session's write (goalFor).
   *
   * Kept on this device at once (PENDING_GOALS_KEY), so a quit inside the
   * delay loses nothing while the day lasts: the next start writes it
   * (writeWaitingGoals) if it is still that day.
   */
  goalChanged(): void {
    if (this.disposed) return;
    const path = this.todayLogPath();
    if (path === null) return;
    this.pendingGoals.set(path, {
      minutes: resolveGoalMinutes(this.plugin.settings.dailyFocusGoalMinutes),
      at: Date.now(),
    });
    this.savePendingGoals();
    if (this.goalTimer !== null) window.clearTimeout(this.goalTimer);
    this.goalTimer = window.setTimeout(() => {
      this.goalTimer = null;
      void this.writeWaitingGoals();
    }, LOG_GOAL_WRITE_DELAY_MS);
  }

  /**
   * Write the goal changes still waiting (goalChanged) — at startup the ones
   * an earlier run kept on this device, a quit or an update having cut it
   * short. On the rename walks' chain, one write at a time. Never rejects:
   * writeGoal reports its own failures, and nobody awaits this at startup.
   */
  writeWaitingGoals(): Promise<void> {
    return this.queueWalk(() => this.writePendingGoals());
  }

  /**
   * Each waiting change into its day's file (writeGoal) while that day is
   * still today, as the setting is now (goalFor) — it may have moved since,
   * on another device. A change for a day that is over writes nothing and is
   * let go: that day keeps the goal it has (goalFor says why). Let go of once
   * settled, and only if
   * no newer change for that day came meanwhile: that one waits for its own
   * write. A write that failed stays, for the next start. Never after dispose
   * (F19): what is left stays kept, for the reloaded plugin to write.
   */
  private async writePendingGoals(): Promise<void> {
    for (const [path, change] of [...this.pendingGoals]) {
      const settled = await this.writeGoal(path);
      if (this.disposed) return;
      if (!settled || this.pendingGoals.get(path) !== change) continue;
      this.pendingGoals.delete(path);
      this.savePendingGoals();
    }
  }

  private savePendingGoals() {
    this.device?.storage.save(
      PENDING_GOALS_KEY,
      this.pendingGoals.size > 0
        ? [...this.pendingGoals].map(([path, change]) => ({ path, ...change }))
        : null
    );
  }

  /**
   * Give the log file at `path` the goal goalFor gives it (recordLogGoal) —
   * none when it gives null: a past day's file keeps the goal it has. Only a
   * file that is there: none is created for a goal. A file whose properties
   * the timer leaves alone — one that starts with a byte order mark — stays
   * as it is, and so does one that already says it: read first, written only
   * when it would change, and then through Vault.process, as a session being
   * appended at the same moment must not be lost. Never after dispose:
   * checked once the file is read, the last moment before the write. Today's
   * total does not move — it counts the body's lines, never the properties —
   * and today's goal is the setting itself, read fresh by every display and
   * by the template API's getDay, so nothing is re-read.
   *
   * Resolves to whether that is settled: written, or nothing to write. False
   * when the read or the write failed (reported), or the plugin was unloaded.
   */
  private async writeGoal(path: string): Promise<boolean> {
    const app = this.plugin.app;
    try {
      const file = app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) return true;
      const minutes = this.goalFor(path, file);
      if (minutes === null) return true;
      const content = await app.vault.read(file);
      if (this.disposed) return false;
      if (recordLogGoal(content, minutes) === content) return true;
      await app.vault.process(file, (data) => recordLogGoal(data, minutes));
      return true;
    } catch (e) {
      logger.warn(`Could not record the daily goal in "${path}"`, e);
      return false;
    }
  }

  /**
   * Today's total focus seconds, summed from today's log file. Cached for
   * FOCUS_TOTAL_CACHE_TTL_MS. Under a language that writes its own digits the
   * file 0.6.8 named in them is read too, so the morning before the update
   * still counts (F4); the timer writes only the English-digit one.
   */
  async getTodayFocusSeconds(): Promise<number> {
    const folderPath = this.plugin.settings.logFolderPath;
    if (!folderPath) return 0;

    const today = moment();
    const dayStartHour = this.plugin.settings.dayStartHour;
    const dateStr = logicalDate(today, dayStartHour);
    const now = Date.now();

    if (
      this.focusTotalCacheDate === dateStr &&
      now - this.focusTotalCacheAt < FOCUS_TOTAL_CACHE_TTL_MS
    ) {
      return this.focusTotalCacheSeconds;
    }

    const vault = this.plugin.app.vault;
    let totalSeconds = 0;
    for (const date of logDateNames(today, dayStartHour)) {
      const file = vault.getAbstractFileByPath(dailyLogPath(folderPath, date));
      if (file instanceof TFile) totalSeconds += parseFocusTotalSeconds(await vault.read(file));
    }

    this.focusTotalCacheDate = dateStr;
    this.focusTotalCacheSeconds = totalSeconds;
    this.focusTotalCacheAt = now;
    return totalSeconds;
  }
}
