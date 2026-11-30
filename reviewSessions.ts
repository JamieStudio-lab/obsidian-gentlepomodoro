/**
 * "Review sessions" (0.7.3): the day-by-day list of logged sessions that
 * replaced "Fix a logged session"'s day picker. This is the pure part — which
 * days have a log, how a month is laid out, what each row of a day says and
 * every word the dialog shows. reviewModal.ts draws it; logTools.ts reads and
 * writes the files.
 *
 * Pure: no obsidian import of its own, no DOM, no clock. Dates are ASCII
 * `YYYY-MM-DD` throughout (the log's own day keys); text that is only shown
 * is formatted by the caller in the app's language.
 */
import {
  asciiLogFileName,
  scanLogAnomalies,
  type LogAnomaly,
  type LogAnomalyKind,
} from "./logConvert";
import {
  FORM_NOTE_EARLIER_PART_HINT,
  FORM_NOTE_OLD_LINE_HINT,
  loggedLines,
  noteSlot,
  type LoggedLine,
  type NoteSlot,
} from "./logEditor";
import { calendarDate, dateAfter, dateText } from "./logApi";
import { readLogGoal, resolveGoalMinutes } from "./logFrontmatter";
import {
  LOG_FILE_SUFFIX,
  asciiDigits,
  logSeconds,
  parseFocusTotalSeconds,
  parseNoteValue,
  readLogPauses,
  readLogTime,
  type FocusNote,
} from "./logLine";
import { describeDuration } from "./sessionGaps";
import { linkedTaskDisplayName } from "./taskLoader";

/* ===== Words ===== */

export const REVIEW_TITLE = "Review sessions";
/** The command keeps its id, fix-logged-session, so hotkeys survive. */
export const REVIEW_COMMAND_NAME = REVIEW_TITLE;
export const REVIEW_SETTING_DESC =
  "Every logged day, its sessions and their focus notes: add, edit or delete a session, or write a note.";
export const EDIT_SESSION_TITLE = "Edit session";
export const PREVIOUS_DAY_LABEL = "Earlier logged day";
export const NEXT_DAY_LABEL = "Later logged day";
export const LATEST_LABEL = "Latest";
export const LATEST_TITLE = "Go to the newest logged day";
export const CHOOSE_DAY_LABEL = "Choose a day";
export const PREVIOUS_MONTH_LABEL = "Earlier month";
export const NEXT_MONTH_LABEL = "Later month";
export const CHOOSE_MONTH_LABEL = "Choose a month and year";
export const TODAY_LABEL = "Today";
export const TODAY_TITLE = "Go to today";
/** The calendar's one-item legend, beside a sample ring. */
export const RING_LEGEND_TEXT = "of goal";
export const WITH_NOTES_LABEL = "With notes";
export const NO_TASK_TEXT = "No task";
export const SKIPPED_TAG = "skipped";
export const ADD_NOTE_LABEL = "Add a note";
export const EDIT_NOTE_LABEL = "Edit note";
export const ROW_MENU_LABEL = "More";
export const EDIT_TIMES_ITEM = "Edit times or task";
export const DELETE_ITEM = "Delete";
export const ADD_SESSION_LABEL = "Add a session";
export const OPEN_LOG_LABEL = "Open this day's log";
export const CANCEL_LABEL = "Cancel";
export const SAVE_LABEL = "Save";
export const UPDATE_LABEL = "Update";
export const NOT_SAVED_TEXT = "Not saved";
export const LINE_CHANGED_TEXT = "This line changed — reopen it.";
export const CANT_HOLD_NOTE_TEXT = "This session can't hold a note.";
export const NOTE_SAVED_STATUS = "Note saved";
export const NOTE_REMOVED_STATUS = "Note removed";
export const NOTHING_CHANGED_STATUS = "Nothing changed";
export const SESSION_DELETED_STATUS = "Session deleted";
export const SESSION_UPDATED_STATUS = "Session updated";
export const SESSION_ADDED_STATUS = "Session added";
export const BREAK_LABELS = {
  "short-break": "Short break",
  "long-break": "Long break",
  break: "Break",
} as const;
export const FOCUS_LABEL = "Focus";
/** The info button beside a row that can't hold a note; its title is the reason. */
export const NOTE_HINT_LABEL = "Why no note?";
/** The text button on a row's Total warning: the same as ⋯ → Edit times or task. */
export const FIX_LABEL = "Fix";
export const FIX_TITLE = EDIT_TIMES_ITEM;
/** The summary's words: "1h 20m focused · goal 3h met". */
export const FOCUSED_WORD = "focused";
export const GOAL_WORD = "goal";
export const GOAL_MET_WORD = "met";

export function emptyDayText(dayLabel: string, withNotes: boolean): string {
  return withNotes
    ? `No sessions with a note on ${dayLabel}.`
    : `No sessions logged on ${dayLabel}.`;
}

/** The read-failure line the old day list (PickSessionModal) showed. */
export function unreadableDayText(date: string): string {
  return `The log for ${date} couldn't be opened.`;
}

/* ===== Which days have a log ===== */

const ASCII_LOG_NAME = /^(\d{4}-\d{2}-\d{2})-gentle-pomodoro-log\.md$/;

/**
 * The dates of the daily log files among `names` (file names or paths, as
 * dailyLogFiles lists them): ASCII, sorted, each once. A name written in
 * another script's digits counts under its ASCII date (asciiLogFileName),
 * the day Convert would give it.
 */
export function loggedDays(names: readonly string[]): string[] {
  const days = new Set<string>();
  for (const raw of names) {
    const name = raw.slice(raw.lastIndexOf("/") + 1);
    if (!name.endsWith(LOG_FILE_SUFFIX)) continue;
    const ascii = ASCII_LOG_NAME.test(name) ? name : asciiLogFileName(name);
    const date = ascii === null ? null : (ASCII_LOG_NAME.exec(ascii)?.[1] ?? null);
    if (date !== null && calendarDate(date) !== null) days.add(date);
  }
  return [...days].sort();
}

/** The logged day before `date`, or null. `days` sorted, as loggedDays gives them. */
export function previousLoggedDay(days: readonly string[], date: string): string | null {
  for (let i = days.length - 1; i >= 0; i--) if (days[i] < date) return days[i];
  return null;
}

/** The logged day after `date`, or null. */
export function nextLoggedDay(days: readonly string[], date: string): string | null {
  for (const day of days) if (day > date) return day;
  return null;
}

/** The day itself when logged, else the nearest earlier one, else the nearest later; null with none. */
export function nearestLoggedDay(days: readonly string[], date: string): string | null {
  if (days.includes(date)) return date;
  return previousLoggedDay(days, date) ?? nextLoggedDay(days, date);
}

export function latestLoggedDay(days: readonly string[]): string | null {
  return days.length === 0 ? null : days[days.length - 1];
}

/**
 * The calendar's Up and Down: the same weekday a week (or more) away inside
 * the same month when one is logged, else the nearest logged day that way.
 */
export function loggedDayByWeek(
  days: readonly string[],
  date: string,
  direction: -1 | 1
): string | null {
  const from = calendarDate(date);
  if (from === null) return null;
  for (let week = 1; week <= 6; week++) {
    const to = dateAfter(from, 7 * week * direction);
    if (to.month !== from.month || to.year !== from.year) break;
    const text = dateText(to);
    if (days.includes(text)) return text;
  }
  return direction < 0 ? previousLoggedDay(days, date) : nextLoggedDay(days, date);
}

/* ===== The calendar ===== */

/** A month as (year, 1-12). */
export interface MonthRef {
  year: number;
  month: number;
}

export const monthKey = (m: MonthRef): string =>
  `${String(m.year).padStart(4, "0")}-${String(m.month).padStart(2, "0")}`;

export function monthOf(date: string): MonthRef {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

export function addMonths(m: MonthRef, delta: number): MonthRef {
  const index = m.year * 12 + (m.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function compareMonths(a: MonthRef, b: MonthRef): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** The weekdays (0 Sunday … 6 Saturday) in the order a week starting on `weekStart` shows them. */
export function weekdayOrder(weekStart: number): number[] {
  const start = ((Math.floor(weekStart) % 7) + 7) % 7;
  return Array.from({ length: 7 }, (_, i) => (start + i) % 7);
}

/**
 * A month as weeks of seven cells, `weekStart` first: each cell the day of
 * the month, or null before the 1st and after the last (no neighbouring
 * month's days).
 */
export function monthGrid(year: number, month: number, weekStart: number): (number | null)[][] {
  const order = weekdayOrder(weekStart);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (number | null)[] = Array.from({ length: order.indexOf(firstWeekday) }, () => null);
  for (let day = 1; day <= length; day++) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function dateOf(year: number, month: number, day: number): string {
  return dateText({ year, month, day });
}

/** The years that have a logged day, oldest first. */
export function yearsWithLogs(days: readonly string[]): number[] {
  return [...new Set(days.map((d) => Number(d.slice(0, 4))))].sort((a, b) => a - b);
}

/** For each of the 12 months of `year`, how many logged days it has. */
export function monthsWithLogs(days: readonly string[], year: number): number[] {
  const counts = Array.from({ length: 12 }, () => 0);
  for (const day of days) {
    if (Number(day.slice(0, 4)) === year) counts[Number(day.slice(5, 7)) - 1]++;
  }
  return counts;
}

/**
 * The months the calendar's ‹ and › may reach: from the first logged month
 * to the later of the last logged month and this month.
 */
export function monthRange(
  days: readonly string[],
  today: string
): { first: MonthRef; last: MonthRef } {
  const now = monthOf(today);
  if (days.length === 0) return { first: now, last: now };
  const first = monthOf(days[0]);
  const lastLogged = monthOf(days[days.length - 1]);
  const last = compareMonths(lastLogged, now) > 0 ? lastLogged : now;
  return { first: compareMonths(first, now) < 0 ? first : now, last };
}

/**
 * The years the month view offers as pills: every year from the first logged
 * month's to the last reachable month's (monthRange), each with whether it
 * has a log — a year without one is shown, and cannot be pressed.
 */
export function yearChoices(
  days: readonly string[],
  today: string
): { year: number; logged: boolean }[] {
  const range = monthRange(days, today);
  const logged = new Set(yearsWithLogs(days));
  const years: { year: number; logged: boolean }[] = [];
  for (let y = range.first.year; y <= range.last.year; y++) {
    years.push({ year: y, logged: logged.has(y) });
  }
  return years;
}

/* ===== The goal for a day ===== */

/**
 * A day's goal, in minutes, by the read API's rule (logApi.ts, readDay): the
 * setting for today and later, the file's own `goal_minutes` for an earlier
 * day, else null (no goal is known). 0 is "no goal" too.
 */
export function dayGoalMinutes(input: {
  date: string;
  today: string;
  settingMinutes: unknown;
  content: string | null;
}): number | null {
  if (input.date >= input.today) return resolveGoalMinutes(input.settingMinutes);
  return input.content === null ? null : readLogGoal(input.content);
}

/* ===== One day, as rows ===== */

export type ReviewRowKind = "focus" | "break";

export interface ReviewRow {
  /** The line as read: what a write names, never reused after a reload. */
  line: LoggedLine;
  kind: ReviewRowKind;
  /** "Focus", "Short break", "Long break" or "Break". */
  kindLabel: string;
  /** "10:00–10:25"; the start alone when End can't be read; "?" when Start can't. */
  span: string;
  /** describeDuration of its active time; "" when it has none to read. */
  duration: string;
  skipped: boolean;
  /** The task's display name; null for none, and for a break. */
  taskName: string | null;
  /** The focus note on the line (focus only). */
  note: FocusNote | null;
  slot: NoteSlot;
  /** Fix's rule (LogTools.noteParts): an open focus line, with the setting on or a note written. */
  canNote: boolean;
  /** The one-line reason it can't, under Fix's rule; null for none. */
  noteHint: string | null;
  /** Check log's findings on this line: its words, or plainer ones for a Total that doesn't add up. */
  warnings: ReviewWarning[];
}

/** One of Check log's findings, as a row shows it. */
export interface ReviewWarning {
  kind: LogAnomalyKind;
  /** What the row says. Check log's own words, but for a Total it can measure. */
  text: string;
  /** Whether the row offers Fix (Edit times or task) beside it. */
  fix: boolean;
}

export interface DaySummary {
  /** Counted as the goal meter counts (parseFocusTotalSeconds). */
  focusSeconds: number;
  goalMinutes: number | null;
  /** Focus rows not skipped. */
  sessions: number;
  breaks: number;
  /** Rows with a note. */
  notes: number;
  text: string;
}

export interface ReviewDay {
  date: string;
  rows: ReviewRow[];
  summary: DaySummary;
}

/** "1h 40m", "2h", "25m" — the summary's lengths. */
export function shortDuration(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${String(minutes)}m`;
  return minutes % 60 === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(minutes % 60)}m`;
}

const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

/**
 * "5h focused · goal 3h met · 8 sessions · 4 notes", "1h 20m focused · goal 3h
 * · …"; with no goal (null or 0), "1h 20m focused · …".
 */
export function summaryText(s: Omit<DaySummary, "text">): string {
  const parts = [`${shortDuration(s.focusSeconds)} ${FOCUSED_WORD}`];
  if (s.goalMinutes !== null && s.goalMinutes > 0) {
    const goal = `${GOAL_WORD} ${shortDuration(s.goalMinutes * 60)}`;
    parts.push(s.focusSeconds >= s.goalMinutes * 60 ? `${goal} ${GOAL_MET_WORD}` : goal);
  }
  parts.push(plural(s.sessions, "session", "sessions"), plural(s.notes, "note", "notes"));
  return parts.join(" · ");
}

/**
 * A Total that doesn't add up, in plain words: "Logged 2h 30m, but the times
 * add up to 25m." Both lengths to the minute; to the second when the minutes
 * alone would read the same.
 */
export function totalMismatchText(logged: number, measured: number): string {
  let a = shortDuration(logged);
  let b = shortDuration(measured);
  if (a === b) {
    const exact = (n: number) => {
      const secs = Math.max(0, Math.floor(n)) % 60;
      return secs === 0 ? shortDuration(n) : `${shortDuration(n)} ${String(secs)}s`;
    };
    a = exact(logged);
    b = exact(measured);
  }
  return `Logged ${a}, but the times add up to ${b}.`;
}

/**
 * What a line's times add up to — End − Start − its pauses (a line with no
 * Pauses field has none) — beside its Total; null when any of it can't be read.
 */
function totalAndMeasured(line: LoggedLine): { logged: number; measured: number } | null {
  const logged = logSeconds(line.parsed, "Total");
  const start = readLogTime(line.parsed.values.get("Start") ?? "");
  const end = readLogTime(line.parsed.values.get("End") ?? "");
  if (logged === null || start === null || end === null) return null;
  const pausesText = line.parsed.values.get("Pauses");
  const pauses = pausesText === undefined ? [] : readLogPauses(pausesText);
  if (pauses === null) return null;
  const measured = end - start - pauses.reduce((sum, [from, to]) => sum + (to - from), 0);
  return measured < 0 ? null : { logged, measured };
}

/**
 * Check log's findings as a row shows them: a Total that doesn't add up in
 * plain words with Fix beside it, when its numbers can be read; every other
 * finding (and a Total that can't be measured) in Check log's own words.
 */
export function rowWarning(anomaly: LogAnomaly, line: LoggedLine): ReviewWarning {
  if (anomaly.kind === "total") {
    const numbers = totalAndMeasured(line);
    if (numbers !== null) {
      return {
        kind: anomaly.kind,
        text: totalMismatchText(numbers.logged, numbers.measured),
        fix: true,
      };
    }
  }
  return { kind: anomaly.kind, text: anomaly.detail, fix: false };
}

/** A break's one line: "Short break · 5m" (the kind alone when it has no length). */
export function breakLineText(row: Pick<ReviewRow, "kindLabel" | "duration">): string {
  return row.duration === "" ? row.kindLabel : `${row.kindLabel} · ${row.duration}`;
}

/** HH:mm of a written time, in 0-9; null when it is not one. */
function clock(text: string | undefined): string | null {
  if (text === undefined || readLogTime(text) === null) return null;
  return asciiDigits(text.trim()).slice(11, 16);
}

function rowSpan(line: LoggedLine): string {
  const start = clock(line.parsed.values.get("Start"));
  if (start === null) return "?";
  const end = clock(line.parsed.values.get("End"));
  return end === null ? start : `${start}–${end}`;
}

/** Its active time: Total, else End − Start when both read (a line with neither has none). */
function rowSeconds(line: LoggedLine): number | null {
  const total = logSeconds(line.parsed, "Total");
  if (total !== null) return total;
  const start = readLogTime(line.parsed.values.get("Start") ?? "");
  const end = readLogTime(line.parsed.values.get("End") ?? "");
  return start === null || end === null ? null : Math.max(0, end - start);
}

function kindLabel(line: LoggedLine): string {
  if (line.parsed.kind === "focus") return FOCUS_LABEL;
  const type = line.parsed.values.get("Type");
  if (type === "long-break") return BREAK_LABELS["long-break"];
  if (type === "short-break") return BREAK_LABELS["short-break"];
  return BREAK_LABELS.break;
}

function taskName(line: LoggedLine): string | null {
  const task = line.parsed.task;
  if (line.parsed.kind !== "focus" || task === null) return null;
  // Linked is the link, never the name (F36): a task may be called "No Task",
  // and an unlinked line is one with no path.
  if (task.path === undefined) return null;
  return linkedTaskDisplayName(task.name);
}

/**
 * A day's log as the dialog shows it: one row per session line in file
 * order, and its summary. `anomalies` are Check log's findings for this
 * file (scanLogAnomalies, read here when not given); their 1-based line
 * numbers name the rows.
 */
export function reviewDay(input: {
  content: string;
  date: string;
  anomalies?: readonly LogAnomaly[];
  noteEnabled: boolean;
  goalMinutes: number | null;
}): ReviewDay {
  const lines = loggedLines(input.content);
  const anomalies =
    input.anomalies ?? scanLogAnomalies([{ path: input.date, content: input.content }]);
  const rows = lines.map((line): ReviewRow => {
    const focus = line.parsed.kind === "focus";
    const slot = noteSlot(line, lines);
    const note = focus ? parseNoteValue(line.parsed.values.get("Note")) : null;
    const canNote = focus && slot === "open" && (input.noteEnabled || note !== null);
    let noteHint: string | null = null;
    if (focus && input.noteEnabled) {
      if (slot === "old-line") noteHint = FORM_NOTE_OLD_LINE_HINT;
      else if (slot === "earlier-part") noteHint = FORM_NOTE_EARLIER_PART_HINT;
    }
    const seconds = rowSeconds(line);
    return {
      line,
      kind: focus ? "focus" : "break",
      kindLabel: kindLabel(line),
      span: rowSpan(line),
      duration: seconds === null ? "" : describeDuration(seconds),
      skipped: line.parsed.values.get("Status") === "cancelled",
      taskName: taskName(line),
      note,
      slot,
      canNote,
      noteHint,
      warnings: anomalies.filter((a) => a.line === line.index + 1).map((a) => rowWarning(a, line)),
    };
  });
  const counts = {
    focusSeconds: parseFocusTotalSeconds(input.content),
    goalMinutes: input.goalMinutes,
    sessions: rows.filter((r) => r.kind === "focus" && !r.skipped).length,
    breaks: rows.filter((r) => r.kind === "break").length,
    notes: rows.filter((r) => r.note !== null).length,
  };
  return { date: input.date, rows, summary: { ...counts, text: summaryText(counts) } };
}

/** How far a day's focus got against its goal, for the meter: 0 to 1. */
export function goalFraction(
  summary: Pick<DaySummary, "focusSeconds" | "goalMinutes">
): number | null {
  if (summary.goalMinutes === null || summary.goalMinutes <= 0) return null;
  return Math.min(1, summary.focusSeconds / (summary.goalMinutes * 60));
}

/* ===== A logged day's mark in the calendar ===== */

/** Without a goal, a day is measured against two hours. */
export const MARK_FALLBACK_MINUTES = 120;

export interface DayMark {
  /** The day's focus, counted as the goal meter counts it. */
  seconds: number;
  /** The goal the day is measured against: its own, else MARK_FALLBACK_MINUTES. */
  goalMinutes: number;
  /** Whether the day has a goal of its own. */
  hasGoal: boolean;
  /** Focus ÷ goal, 0 to 1 (capped): the ring's arc. */
  fraction: number;
  /** The goal reached. */
  met: boolean;
}

export function dayMark(input: { content: string; goalMinutes: number | null }): DayMark {
  const seconds = parseFocusTotalSeconds(input.content);
  const hasGoal = input.goalMinutes !== null && input.goalMinutes > 0;
  const goalMinutes = hasGoal ? (input.goalMinutes as number) : MARK_FALLBACK_MINUTES;
  const goalSeconds = goalMinutes * 60;
  return {
    seconds,
    goalMinutes,
    hasGoal,
    fraction: Math.min(1, Math.max(0, seconds) / goalSeconds),
    met: seconds >= goalSeconds,
  };
}

/** The words a calendar cell's title gives its mark: the time, the goal, and "goal met". */
export function dayMarkTitle(mark: DayMark): string {
  const goal = shortDuration(mark.goalMinutes * 60);
  const time = shortDuration(mark.seconds);
  if (!mark.hasGoal) return `${time} focus · no goal, measured against ${goal}`;
  return mark.met ? `${time} of a ${goal} goal · goal met` : `${time} of a ${goal} goal`;
}

/** A month in the month view: its logged days' focus, and each day's fraction in date order. */
export interface MonthTotal {
  seconds: number;
  fractions: number[];
}

/**
 * The twelve months of `year` from the marks read so far: the total focus of
 * its logged days and each one's ring fraction, oldest first. A logged day
 * without a mark yet adds nothing.
 */
export function monthTotals(
  days: readonly string[],
  year: number,
  marks: ReadonlyMap<string, DayMark>
): MonthTotal[] {
  const months: MonthTotal[] = Array.from({ length: 12 }, () => ({ seconds: 0, fractions: [] }));
  for (const day of days) {
    if (Number(day.slice(0, 4)) !== year) continue;
    const mark = marks.get(day);
    if (mark === undefined) continue;
    const month = months[Number(day.slice(5, 7)) - 1];
    month.seconds += mark.seconds;
    month.fractions.push(mark.fraction);
  }
  return months;
}
