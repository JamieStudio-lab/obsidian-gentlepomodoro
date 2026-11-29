/**
 * The daily log's own commands (0.6.9): Open today's log, Check log, Convert
 * old log lines, Add a session and Review sessions (0.7.3) — and Export sessions
 * (0.7.0). The rules are pure and live elsewhere — logConvert.ts decides what
 * a line becomes and what looks wrong, logEditor.ts what a session line says
 * and where it goes, logExport.ts what an export file holds — this reads and
 * writes the files, asks first, and says what happened.
 *
 * Every write to an existing log goes through Vault.process, which reads and
 * writes in one step, so a session the timer appends meanwhile is never lost.
 * Export writes no log: it reads through the read API, and creates its own
 * file with Vault.create.
 */
import { Notice, TFile, normalizePath, type App } from "obsidian";
import type { ConfirmOptions } from "./confirmModal";
import type { DayLog } from "./logApi";
import {
  LOG_CONVERSION_KINDS,
  addConversionCounts,
  asciiLogFileName,
  convertLogContent,
  countAnomalies,
  emptyConversionCounts,
  logLineCount,
  mergeLogContent,
  scanLogAnomalies,
  unmergeLogContent,
  type LogAnomaly,
  type LogAnomalyKind,
  type LogConversionCounts,
  type LogConversionKind,
  type UnconvertedLine,
} from "./logConvert";
import {
  FORM_NOTE_EARLIER_PART_HINT,
  FORM_NOTE_OLD_LINE_HINT,
  describeLoggedLine,
  editedLine,
  findLoggedLine,
  formEndText,
  formFromLine,
  insertSessionLine,
  loggedLines,
  newSessionForm,
  noteSlot,
  doneTaskWindow,
  replaceSessionLine,
  sessionFromForm,
  sessionTaskChoices,
  type LoggedLine,
  type SessionForm,
  type SessionTask,
  type SessionTaskChoice,
} from "./logEditor";
import {
  EXPORT_BUSY_NOTICE,
  EXPORT_FAILED_NOTICE,
  EXPORT_NAME_TRIES,
  EXPORTING_NOTICE,
  checkExportFolder,
  checkExportForm,
  exportChunks,
  exportFileName,
  exportFolderSetting,
  exportNoNameMessage,
  exportRangeDates,
  exportReadBackMessage,
  exportRecords,
  exportText,
  exportedMessage,
  logFileDates,
  noSessionsMessage,
  resolveExportFormat,
  withoutBom,
  type ExportForm,
  type ExportFormat,
  type LogDateSpan,
} from "./logExport";
import { dailyLogFiles, dailyLogPath, logFolderProblem, logFolderProblemNotice } from "./logFolder";
import {
  formatLogLine,
  isSessionId,
  logicalDate,
  parseNoteValue,
  readSessionNote,
  stamp,
  type FocusNote,
  type SessionLog,
} from "./logLine";
import { ensureLogFolder, isAlreadyExists, type DuplicateTaskId } from "./logManager";
import { logger } from "./logger";
import type { MomentFactory } from "./momentTypes";
import { ReviewSessionsModal, type NoteSaveResult, type ReviewHost } from "./reviewModal";
import { domReviewMotionHost } from "./reviewMotion";
import {
  CANT_HOLD_NOTE_TEXT,
  EDIT_SESSION_TITLE,
  LINE_CHANGED_TEXT,
  loggedDays,
  nearestLoggedDay,
} from "./reviewSessions";
import {
  askExportForm,
  askSessionForm,
  type ExportFormOptions,
  type SessionFormAnswer,
  type SessionFormOptions,
} from "./sessionModals";
import { findLoggedTask, loadTasks } from "./taskLoader";
import { resolveTaskSource, sessionTaskScope } from "./taskScope";
import type { GentlePomoSettings, TaskItem } from "./types";

declare const moment: MomentFactory;

export const NO_LOG_FOLDER_NOTICE =
  "Gentle pomodoro: no log folder is set, so no log is kept. Choose one under Daily log in the plugin's settings.";
export const NO_LOG_TODAY_NOTICE = "Gentle pomodoro: no sessions logged today yet.";
export const NO_LOG_FILES_NOTICE = "Gentle pomodoro: no log files found.";
export const LINE_CHANGED_NOTICE =
  "Gentle pomodoro: that session's line changed after you opened it, so nothing was written. Open it again to fix it.";
export const DELETE_NOTE_SENTENCE = "Its focus note goes with it.";

/** What the log tools need from the plugin. */
export interface LogToolsHost {
  app: App;
  /** A call, not a reference: loadSettings() replaces the object wholesale. */
  settings(): GentlePomoSettings;
  confirm(options: ConfirmOptions): Promise<boolean>;
  /** 🆔s the log names that are on task lines it cannot tell apart (Check log, F2). */
  duplicateTaskIds(): Promise<DuplicateTaskId[]>;
  /** A log file was written: today's total must be read again. */
  logChanged(): void;
  /** The session dialog (sessionModals.ts) — a seam, so the flow can be driven in a test. */
  askSessionForm?: (options: SessionFormOptions) => Promise<SessionFormAnswer>;
  /** The read API's getDays (logApi.ts): Export reads the log through it, as a template does. */
  readDays(from: string, to: string): Promise<DayLog[]>;
  /** data.json: Export remembers its format and folder there. */
  saveSettings(): Promise<void>;
  /** The Export dialog (sessionModals.ts), a seam like askSessionForm. */
  askExportForm?: (options: ExportFormOptions) => Promise<ExportForm | null>;
  /** Fix rewrote a line of this session: the note its line holds now (null for none). */
  noteEdited(sessionId: string, note: FocusNote | null): void;
  /** main.ts's sessionDialogs: the open dialogs, closed at unload. */
  dialogs?: Set<{ close(): void }>;
  /** Review sessions' host as built here, changed by a test (a fake motion, timers). */
  reviewHost?: (host: ReviewHost) => ReviewHost;
}

/** What Check log found, for its Notice. */
export interface LogCheckSummary {
  files: number;
  unreadableFiles: number;
  counts: LogConversionCounts;
  /** Files holding lines to convert. */
  convertFiles: number;
  /** Files named in another script's digits that can take the 0-9 name. */
  renames: number;
  /** Such files whose day has a 0-9 file already, to be merged into it (F4). */
  merges: number;
  /** The lines those files hold. */
  mergeLines: number;
  /** Such files whose 0-9 name something other than a file holds (a folder). */
  renamesBlocked: number;
  anomalies: Record<LogAnomalyKind, number>;
  duplicateIds: number;
}

const ANOMALY_PHRASES: Record<LogAnomalyKind, (n: number) => string> = {
  total: (n) => `${String(n)} Total(s) that don't match their start, end and pauses`,
  overlap: (n) => `${String(n)} overlapping session(s)`,
  long: (n) => `${String(n)} session(s) longer than 12 hours`,
  endBeforeStart: (n) => `${String(n)} session(s) that end before they start`,
  idNames: (n) => `${String(n)} task ID(s) logged under different names`,
  slept: (n) => `${String(n)} Slept value(s) longer than their line's pauses`,
  cycle: (n) => `${String(n)} Cycle(s) on a break or a skipped session`,
};

/** Check log's Notice: what it counted, and only what is there. */
export function checkLogMessage(s: LogCheckSummary): string {
  const parts = [`Gentle pomodoro: checked ${String(s.files)} log file(s) and changed nothing.`];
  if (s.counts.converted > 0) {
    parts.push(
      `${String(s.counts.converted)} line(s) in ${String(s.convertFiles)} file(s) are in the old format; "Convert old log lines" rewrites them.`
    );
  }
  if (s.renames > 0) {
    parts.push(`${String(s.renames)} file name(s) use other digits and can be renamed.`);
  }
  if (s.merges > 0) {
    parts.push(
      `${String(s.merges)} file(s) named with other digits can be merged into the 0-9 file of the same day (${String(s.mergeLines)} line(s)).`
    );
  }
  const looks: string[] = [];
  for (const kind of Object.keys(ANOMALY_PHRASES) as LogAnomalyKind[]) {
    if (s.anomalies[kind] > 0) looks.push(ANOMALY_PHRASES[kind](s.anomalies[kind]));
  }
  if (s.duplicateIds > 0) {
    looks.push(`${String(s.duplicateIds)} task ID(s) on task lines that can't be told apart`);
  }
  if (looks.length > 0) parts.push(`Worth a look: ${looks.join(", ")}.`);
  const left: string[] = [];
  if (s.counts.unrecognised > 0) {
    left.push(`${String(s.counts.unrecognised)} line(s) that can't be read`);
  }
  if (s.renamesBlocked > 0) {
    left.push(`${String(s.renamesBlocked)} file name(s) whose 0-9 name is taken`);
  }
  if (s.unreadableFiles > 0)
    left.push(`${String(s.unreadableFiles)} file(s) that couldn't be opened`);
  if (left.length > 0) parts.push(`Left as they are: ${left.join(", ")}.`);
  if (parts.length === 1) {
    return `Gentle pomodoro: checked ${String(s.files)} log file(s). Every line is in the current format and nothing looks wrong.`;
  }
  parts.push("Details are in the developer console.");
  return parts.join(" ");
}

const CLEANUP_PHRASES: Partial<Record<LogConversionKind, (n: number) => string>> = {
  checkbox: (n) => `${String(n)} checkbox(es) in front of a session removed`,
  fffd: (n) => `${String(n)} stray "�" removed from task names`,
  priority: (n) => `${String(n)} priority emoji removed from task names`,
  idMoved: (n) => `${String(n)} 🆔 moved from a task name to the ID field`,
  digits: (n) => `${String(n)} line(s) with dates in other digits written with 0-9`,
  sanitized: (n) => `${String(n)} task name(s) tidied of brackets or "::"`,
};

/** A merge the dry run plans: the old file's name, the 0-9 file's, and its lines (F4). */
export interface PlannedMerge {
  from: string;
  into: string;
  lines: number;
}

/** One merge as the dialog and Check's console list it. */
export function mergeListItem(merge: PlannedMerge): string {
  const name = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  return `Merge "${name(merge.from)}" into "${name(merge.into)}": ${String(merge.lines)} line(s)`;
}

/**
 * Convert's question, with the exact counts the dry run found. It says what
 * is kept and lists, under the body, the clean-ups — the only other changes
 * to a line, so the body must not promise "every value" above them (F31) —
 * and then each merge, with its lines (F4).
 */
export function convertConfirmOptions(plan: {
  counts: LogConversionCounts;
  convertFiles: number;
  renames: number;
  merges?: readonly PlannedMerge[];
  unreadableFiles?: number;
}): ConfirmOptions {
  const { counts, convertFiles, renames } = plan;
  const merges = plan.merges ?? [];
  const unreadableFiles = plan.unreadableFiles ?? 0;
  const list: string[] = [];
  for (const kind of LOG_CONVERSION_KINDS) {
    const phrase = CLEANUP_PHRASES[kind];
    if (phrase && counts[kind] > 0) list.push(phrase(counts[kind]));
  }
  for (const merge of merges) list.push(mergeListItem(merge));
  const body: string[] = [];
  if (counts.converted > 0) {
    const kept =
      list.length > 0
        ? "Every start, end and total is kept; the tidy-ups below are the only other changes."
        : "Every start, end and total is kept.";
    body.push(
      `${String(counts.converted)} line(s) in ${String(convertFiles)} file(s) will be rewritten in the format Dataview reads. ${kept}`
    );
  }
  if (renames > 0) {
    body.push(`${String(renames)} file(s) will be renamed to write their date with 0-9.`);
  }
  if (merges.length > 0) {
    body.push(
      `${String(merges.length)} file(s) named with other digits will be merged into the 0-9 file of the same day, in start order, and then moved to the trash.`
    );
  }
  if (counts.unrecognised > 0) {
    body.push(`${String(counts.unrecognised)} line(s) that can't be read stay as they are.`);
  }
  if (unreadableFiles > 0) {
    body.push(`${String(unreadableFiles)} file(s) that couldn't be opened stay as they are.`);
  }
  return {
    title: "Convert old log lines?",
    body: body.join(" "),
    list,
    ctaText:
      counts.converted > 0
        ? `Convert ${String(counts.converted)} line(s)`
        : renames > 0
          ? `Rename ${String(renames)} file(s)`
          : `Merge ${String(merges.length)} file(s)`,
  };
}

/** What Convert did. */
export interface LogConvertResult {
  lines: number;
  files: number;
  renamed: number;
  /** Files merged into their day's 0-9 file and moved to the trash (F4), and their lines. */
  merged: number;
  mergedLines: number;
  unrecognised: number;
  renamesBlocked: number;
  /** Files the dry run could not read, so never converted (F9). */
  unreadableFiles: number;
  failed: number;
  /** Merges that wrote nothing, or were taken back out: both files as they were. */
  mergesFailed: number;
  /** Merged, but neither moved to the trash nor taken back out: in both files now. */
  mergesStuck: number;
}

export function convertResultMessage(r: LogConvertResult): string {
  const parts = [
    `Gentle pomodoro: converted ${String(r.lines)} line(s) in ${String(r.files)} file(s).`,
  ];
  if (r.renamed > 0) parts.push(`Renamed ${String(r.renamed)} file(s).`);
  if (r.merged > 0) {
    parts.push(
      `Merged ${String(r.merged)} file(s) (${String(r.mergedLines)} line(s)) into the 0-9 file of the same day.`
    );
  }
  if (r.mergesStuck > 0) {
    parts.push(
      `${String(r.mergesStuck)} file(s) merged but not moved to the trash: delete them before converting again, or their lines are merged twice — see the developer console.`
    );
  }
  const left: string[] = [];
  if (r.unrecognised > 0) left.push(`${String(r.unrecognised)} line(s) that can't be read`);
  if (r.renamesBlocked > 0) {
    left.push(`${String(r.renamesBlocked)} file name(s) whose 0-9 name is taken`);
  }
  if (r.mergesFailed > 0) left.push(`${String(r.mergesFailed)} file(s) that couldn't be merged`);
  if (r.unreadableFiles > 0) {
    left.push(`${String(r.unreadableFiles)} file(s) that couldn't be opened`);
  }
  if (r.failed > 0) left.push(`${String(r.failed)} file(s) that couldn't be written`);
  if (left.length > 0) {
    parts.push(`Left as they are: ${left.join(", ")} — see the developer console.`);
  }
  return parts.join(" ");
}

/**
 * Convert's Notice when the dry run found nothing to rewrite or rename. A file
 * it could not open was not looked at, so it is never an all-clear for the
 * folder — and with none opened, it says only that (F9).
 */
export function convertNothingMessage(s: {
  files: number;
  unreadableFiles: number;
  unrecognised: number;
}): string {
  if (s.unreadableFiles > 0 && s.unreadableFiles >= s.files) {
    return `Gentle pomodoro: couldn't open any of the ${String(s.files)} log file(s), so nothing was converted — see the developer console.`;
  }
  const left: string[] = [];
  if (s.unrecognised > 0) left.push(`${String(s.unrecognised)} line(s) that can't be read`);
  if (s.unreadableFiles > 0) {
    left.push(`${String(s.unreadableFiles)} file(s) that couldn't be opened`);
  }
  const head =
    s.unreadableFiles > 0
      ? "Gentle pomodoro: no old log lines to convert in the files that could be opened."
      : "Gentle pomodoro: no old log lines to convert.";
  return left.length > 0
    ? `${head} Left as they are: ${left.join(", ")} — see the developer console.`
    : head;
}

/** The dry run both commands start from. */
interface LogPlan {
  files: TFile[];
  contents: Map<TFile, string>;
  unreadableFiles: number;
  counts: LogConversionCounts;
  changing: TFile[];
  unrecognised: { path: string; lines: UnconvertedLine[] }[];
  renames: { file: TFile; target: string }[];
  /**
   * Files named in other digits whose day has a 0-9 file: on disk, or the one
   * this run renames to that name first (F4). Merged after the renames.
   */
  merges: { file: TFile; target: string; lines: number }[];
  /** Such files whose 0-9 name something other than a file holds (a folder). */
  renamesBlocked: { file: TFile; target: string }[];
}

/** The plan's merges, as the dialog and the console name them. */
function plannedMerges(plan: LogPlan): PlannedMerge[] {
  return plan.merges.map(({ file, target, lines }) => ({ from: file.path, into: target, lines }));
}

export class LogTools {
  // Check and Convert run one at a time: a second press while the first is
  // reading or asking would plan against files the first is about to write.
  private busy = false;
  // One export at a time, its dialog included. Apart from `busy`: an export
  // writes no log, so it need not wait for a Check.
  private exporting = false;

  constructor(private readonly host: LogToolsHost) {}

  /** Today as the log counts days ("Day starts at" applied). */
  today(): string {
    return logicalDate(moment(), this.host.settings().dayStartHour);
  }

  /** The daily log file for `date`, or null when there is none (or no folder). */
  logFile(date: string): TFile | null {
    const folder = this.host.settings().logFolderPath;
    if (!folder) return null;
    const file = this.host.app.vault.getAbstractFileByPath(dailyLogPath(folder, date));
    return file instanceof TFile ? file : null;
  }

  /**
   * Open today's log (F56). Never creates it: an empty file made only to be
   * looked at would be one more file in the folder, and the first session
   * writes it anyway.
   */
  async openToday(): Promise<void> {
    if (!this.host.settings().logFolderPath) {
      new Notice(NO_LOG_FOLDER_NOTICE);
      return;
    }
    const file = this.logFile(this.today());
    if (file === null) {
      // A folder stored in another capitalisation is written through the
      // disk into the real one, where this path does not look (F29). The top
      // level needs nothing: its files are found by path.
      const folder = this.host.settings().logFolderPath;
      const problem = logFolderProblem(folder, this.host.app.vault);
      new Notice(
        problem?.kind === "case" ? logFolderProblemNotice(folder, problem) : NO_LOG_TODAY_NOTICE
      );
      return;
    }
    await this.host.app.workspace.getLeaf(false).openFile(file);
  }

  /** "Check log": the conversion's dry run and everything that looks wrong. Writes nothing. */
  async check(): Promise<void> {
    await this.exclusive("check the log", async () => {
      const plan = await this.plan();
      if (plan === null) return;
      this.reportLeftAlone(plan);
      const files = [...plan.contents].map(([file, content]) => ({ path: file.path, content }));
      const anomalies = scanLogAnomalies(files);
      reportAnomalies(anomalies);
      if (plan.merges.length > 0) {
        logger.warn(
          `Check log: files named with other digits, whose day has a 0-9 file:\n${plannedMerges(
            plan
          )
            .map((merge) => `  ${mergeListItem(merge)}`)
            .join("\n")}`
        );
      }
      const duplicates = await this.host.duplicateTaskIds();
      for (const { taskId, path } of duplicates) {
        logger.warn(
          `Check log: 🆔 ${taskId} is on more than one task line in "${path}", and not on exactly one open one, so its sessions are never renamed.`
        );
      }
      new Notice(
        checkLogMessage({
          files: plan.files.length,
          unreadableFiles: plan.unreadableFiles,
          counts: plan.counts,
          convertFiles: plan.changing.length,
          renames: plan.renames.length,
          merges: plan.merges.length,
          mergeLines: plan.merges.reduce((sum, merge) => sum + merge.lines, 0),
          renamesBlocked: plan.renamesBlocked.length,
          anomalies: countAnomalies(anomalies),
          duplicateIds: duplicates.length,
        })
      );
    });
  }

  /**
   * "Convert old log lines": the dry run, a dialog with its exact counts, then
   * the writes — only files that change, each through Vault.process and
   * converted again on what it holds then, so the counts are the file's own;
   * then the renames, then the merges (mergeInto). Running it twice changes
   * nothing the second time: a merged file is in the trash.
   */
  async convert(): Promise<void> {
    await this.exclusive("convert the log", async () => {
      const plan = await this.plan();
      if (plan === null) return;
      this.reportLeftAlone(plan);
      if (plan.counts.converted === 0 && plan.renames.length === 0 && plan.merges.length === 0) {
        new Notice(
          convertNothingMessage({
            files: plan.files.length,
            unreadableFiles: plan.unreadableFiles,
            unrecognised: plan.counts.unrecognised,
          })
        );
        return;
      }
      const confirmed = await this.host.confirm(
        convertConfirmOptions({
          counts: plan.counts,
          convertFiles: plan.changing.length,
          renames: plan.renames.length,
          merges: plannedMerges(plan),
          unreadableFiles: plan.unreadableFiles,
        })
      );
      if (!confirmed) return;

      const vault = this.host.app.vault;
      const result: LogConvertResult = {
        lines: 0,
        files: 0,
        renamed: 0,
        merged: 0,
        mergedLines: 0,
        unrecognised: plan.counts.unrecognised,
        renamesBlocked: plan.renamesBlocked.length,
        unreadableFiles: plan.unreadableFiles,
        failed: 0,
        mergesFailed: 0,
        mergesStuck: 0,
      };
      for (const file of plan.changing) {
        let lines = 0;
        try {
          await vault.process(file, (data) => {
            const converted = convertLogContent(data);
            lines = converted.counts.converted;
            return converted.content;
          });
        } catch (e) {
          result.failed++;
          logger.warn(`Could not convert "${file.path}"`, e);
          continue;
        }
        result.lines += lines;
        if (lines > 0) result.files++;
      }
      for (const { file, target } of plan.renames) {
        // Asked again: the name may have been taken since the dry run. Then
        // the file is left as it is — the dialog asked about a rename, not a
        // merge — and the next Convert offers to merge it.
        if (vault.getAbstractFileByPath(target) !== null) {
          result.renamesBlocked++;
          logger.warn(`Did not rename "${file.path}": "${target}" already exists.`);
          continue;
        }
        try {
          await this.host.app.fileManager.renameFile(file, target);
          result.renamed++;
        } catch (e) {
          result.failed++;
          logger.warn(`Could not rename "${file.path}" to "${target}"`, e);
        }
      }
      // After the renames: a second log of one date merges into the file the
      // first was renamed to.
      for (const { file, target } of plan.merges) {
        const merged = await this.mergeInto(file, target);
        if (merged.kind === "merged") {
          result.merged++;
          result.mergedLines += merged.lines;
        } else if (merged.kind === "stuck") {
          result.mergesStuck++;
        } else {
          result.mergesFailed++;
        }
      }
      if (result.lines > 0 || result.renamed > 0 || result.merged > 0 || result.mergesStuck > 0) {
        this.host.logChanged();
      }
      new Notice(convertResultMessage(result));
    });
  }

  /**
   * Merge a file named in other digits into its day's 0-9 file (F4): its lines
   * into `target` in one Vault.process (mergeLogContent), and only once that
   * write has landed, the file to the trash — the user's own choice of trash,
   * through fileManager.trashFile. A merge that cannot write leaves both files
   * as they were. One whose file cannot be moved to the trash takes its lines
   * back out of `target`: left in both, the next Convert would merge them a
   * second time. "stuck" is that undo failing too, and is said in the Notice.
   */
  private async mergeInto(
    file: TFile,
    target: string
  ): Promise<{ kind: "merged"; lines: number } | { kind: "failed" | "stuck" }> {
    const app = this.host.app;
    const into = app.vault.getAbstractFileByPath(target);
    if (!(into instanceof TFile) || into === file) {
      logger.warn(`Did not merge "${file.path}": "${target}" is not there.`);
      return { kind: "failed" };
    }
    let source = "";
    let before = "";
    let after = "";
    let lines = 0;
    let dropped: string[] = [];
    try {
      source = await app.vault.read(file);
      await app.vault.process(into, (data) => {
        const merged = mergeLogContent(data, source);
        before = data;
        after = merged.content;
        lines = merged.lines;
        dropped = merged.droppedProperties;
        return merged.content;
      });
    } catch (e) {
      logger.warn(`Could not merge "${file.path}" into "${target}"; both are as they were`, e);
      return { kind: "failed" };
    }
    try {
      await app.fileManager.trashFile(file);
    } catch (e) {
      try {
        await app.vault.process(into, (data) =>
          data === after ? before : unmergeLogContent(data, source)
        );
        logger.warn(
          `Could not move "${file.path}" to the trash, so its lines were taken back out of "${target}"`,
          e
        );
        return { kind: "failed" };
      } catch (undo) {
        logger.error(
          `Merged "${file.path}" into "${target}", but could neither move it to the trash nor take its lines back out. Delete "${file.path}" before converting again, or its ${String(logLineCount(source))} line(s) are merged twice.`,
          undo
        );
        return { kind: "stuck" };
      }
    }
    if (dropped.length > 0) {
      logger.warn(
        `Merged "${file.path}" into "${target}", which keeps its own head; the old file's properties stay with it in the trash:\n${dropped.join("\n")}`
      );
    }
    return { kind: "merged", lines };
  }

  /** One at a time, failures said rather than thrown. */
  private async exclusive(label: string, action: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await action();
    } catch (e) {
      logger.error(`Failed to ${label}`, e);
      new Notice(`Gentle pomodoro: couldn't ${label} — see the developer console for details.`);
    } finally {
      this.busy = false;
    }
  }

  /**
   * Read every daily log in the folder and work out what Convert would do.
   * Only files named like a daily log: a note the user keeps in the folder —
   * an index, a dashboard quoting a line — is not one, and is never touched.
   */
  private async plan(): Promise<LogPlan | null> {
    const folder = this.host.settings().logFolderPath;
    if (!folder) {
      new Notice(NO_LOG_FOLDER_NOTICE);
      return null;
    }
    const app = this.host.app;
    const files = dailyLogFiles(app, folder);
    if (files.length === 0) {
      // The top level, or a stored capitalisation the vault does not have:
      // the timer still writes the logs, so "none found" would be wrong (F29).
      const problem = logFolderProblem(folder, app.vault);
      new Notice(problem ? logFolderProblemNotice(folder, problem) : NO_LOG_FILES_NOTICE);
      return null;
    }
    const plan: LogPlan = {
      files,
      contents: new Map(),
      unreadableFiles: 0,
      counts: emptyConversionCounts(),
      changing: [],
      unrecognised: [],
      renames: [],
      merges: [],
      renamesBlocked: [],
    };
    for (const file of files) {
      let content: string;
      try {
        content = await app.vault.read(file);
      } catch (e) {
        plan.unreadableFiles++;
        logger.warn(`Could not read "${file.path}"`, e);
        continue;
      }
      plan.contents.set(file, content);
      const converted = convertLogContent(content);
      addConversionCounts(plan.counts, converted.counts);
      if (converted.counts.converted > 0) plan.changing.push(file);
      if (converted.unrecognised.length > 0) {
        plan.unrecognised.push({ path: file.path, lines: converted.unrecognised });
      }
      const cut = file.path.lastIndexOf("/");
      const ascii = asciiLogFileName(file.path.slice(cut + 1));
      if (ascii !== null) {
        const target = normalizePath(cut === -1 ? ascii : `${file.path.slice(0, cut)}/${ascii}`);
        const existing = app.vault.getAbstractFileByPath(target);
        // The day has a 0-9 file: its lines go into it (F4). So do a second
        // log of one date in other digits (Arabic and Persian): the first
        // planned takes the name, and the dialog's counts are the renames and
        // merges that can happen (F39).
        if (existing instanceof TFile || plan.renames.some((r) => r.target === target)) {
          plan.merges.push({ file, target, lines: logLineCount(content) });
        } else if (existing !== null) {
          plan.renamesBlocked.push({ file, target });
        } else {
          plan.renames.push({ file, target });
        }
      }
    }
    return plan;
  }

  /** The lines and names the tools leave as they are, listed for the console. */
  private reportLeftAlone(plan: LogPlan): void {
    for (const { path, lines } of plan.unrecognised) {
      const listed = lines
        .map(
          (l) =>
            `  line ${String(l.line)} (${l.reason === "unreadable" ? "can't be read" : "would not read back the same"}): ${l.text}`
        )
        .join("\n");
      logger.warn(`Left as it is in "${path}":\n${listed}`);
    }
    for (const { file, target } of plan.renamesBlocked) {
      logger.warn(`"${file.path}" keeps its name: "${target}" already exists and is not a file.`);
    }
  }

  /* ===== Export sessions (0.7.0) ===== */

  /** The days the folder's log files are for, read now: a session logged meanwhile counts. */
  private logDates(): LogDateSpan | null {
    const folder = this.host.settings().logFolderPath;
    return logFileDates(dailyLogFiles(this.host.app, folder).map((file) => file.path));
  }

  private askExport(options: ExportFormOptions): Promise<ExportForm | null> {
    return this.host.askExportForm
      ? this.host.askExportForm(options)
      : askExportForm(this.host.app, options);
  }

  /**
   * "Export sessions": the dialog, then the log read through the read API,
   * then a new file — never one over a file it can see (createExportFile) —
   * read back once to check it holds what was written. The log is only read.
   */
  async exportSessions(): Promise<void> {
    if (this.exporting) {
      new Notice(EXPORT_BUSY_NOTICE);
      return;
    }
    const settings = this.host.settings();
    const folder = settings.logFolderPath;
    if (!folder) {
      new Notice(NO_LOG_FOLDER_NOTICE);
      return;
    }
    const app = this.host.app;
    // The read API looks a day's file up by the path the setting names, which
    // a stored problem does not lead to (F29): it would export nothing.
    const problem = logFolderProblem(folder, app.vault);
    if (problem) {
      new Notice(logFolderProblemNotice(folder, problem));
      return;
    }
    this.exporting = true;
    let working: Notice | null = null;
    try {
      const today = this.today();
      const datesFor = (range: ExportForm["range"]) =>
        exportRangeDates(range, today, this.logDates());
      const initial = exportRangeDates("30", today, null) ?? { from: today, to: today };
      const configDir = app.vault.configDir;
      const form = await this.askExport({
        form: {
          range: "30",
          from: initial.from,
          to: initial.to,
          kinds: "all",
          format: resolveExportFormat(settings.exportFormat),
          folder: exportFolderSetting(settings.exportFolder),
        },
        datesFor,
        check: (values) => checkExportForm(values, this.logDates(), app.vault, configDir),
      });
      if (form === null) return;
      // Checked again: the vault may have changed while the dialog was open.
      const folderCheck = checkExportFolder(form.folder, app.vault, configDir);
      if (folderCheck.kind === "problem") {
        new Notice(`Gentle pomodoro: ${folderCheck.message}`);
        return;
      }
      const from = form.from.trim();
      const to = form.to.trim();
      working = new Notice(EXPORTING_NOTICE, 0);
      const records = exportRecords(await this.readExportDays(from, to), form.kinds);
      if (records.length === 0) {
        new Notice(noSessionsMessage(from, to, form.kinds));
        return;
      }
      const text = exportText(records, form.format);
      await ensureLogFolder(app, folderCheck.path);
      const path = await this.createExportFile(
        folderCheck.path,
        from,
        to,
        stamp(moment(), "HHmmss"),
        form.format,
        text
      );
      if (path === null) {
        new Notice(exportNoNameMessage(folderCheck.path));
        return;
      }
      // Remembered once a file is written, not when the dialog closes.
      const current = this.host.settings();
      current.exportFormat = form.format;
      current.exportFolder = folderCheck.path;
      await this.host.saveSettings();
      new Notice(
        (await this.readsBack(path, text))
          ? exportedMessage(records.length, path)
          : exportReadBackMessage(records.length, path),
        10_000
      );
    } catch (e) {
      logger.error("Failed to export the sessions", e);
      new Notice(EXPORT_FAILED_NOTICE);
    } finally {
      working?.hide();
      this.exporting = false;
    }
  }

  /**
   * The days from `from` to `to` through the read API, in the runs it takes
   * in one call. Only the days that can have a log file are asked for — every
   * session is on one of them — so "Everything", or a range typed to the year
   * 9999, reads what the folder holds and no more.
   */
  private async readExportDays(from: string, to: string): Promise<DayLog[]> {
    const span = this.logDates();
    if (span === null) return [];
    const first = from > span.earliest ? from : span.earliest;
    const last = to < span.latest ? to : span.latest;
    const days: DayLog[] = [];
    if (first > last) return days;
    for (const chunk of exportChunks(first, last)) {
      days.push(...(await this.host.readDays(chunk.from, chunk.to)));
    }
    return days;
  }

  /**
   * Write `text` to a new file in `folder`, under the first free name, and
   * return its path — or null when all EXPORT_NAME_TRIES are taken. Only ever
   * Vault.create, which refuses a path that is there; a name counts as free
   * only when neither the vault's index nor the disk has it, since the index
   * can lag the disk, and one create refuses anyway (a sync got there first)
   * moves on to the next number. So no file the export can see is ever
   * written over — but one a sync drops in between create's own check and its
   * write can be: that gap is Obsidian's, and why the file is read back after.
   */
  private async createExportFile(
    folder: string,
    from: string,
    to: string,
    time: string,
    format: ExportFormat,
    text: string
  ): Promise<string | null> {
    const vault = this.host.app.vault;
    for (let n = 1; n <= EXPORT_NAME_TRIES; n++) {
      const path = normalizePath(`${folder}/${exportFileName(from, to, time, format, n)}`);
      if (vault.getAbstractFileByPath(path) !== null || (await vault.adapter.exists(path))) {
        continue;
      }
      try {
        await vault.create(path, text);
        return path;
      } catch (e) {
        if (isAlreadyExists(e)) continue;
        throw e;
      }
    }
    return null;
  }

  /**
   * Whether the file at `path` holds `text`. Read from the disk: Vault.create
   * can return before the index has the file. The byte order mark is left out
   * of the comparison, as Vault.read leaves it out of what it returns.
   */
  private async readsBack(path: string, text: string): Promise<boolean> {
    try {
      return withoutBom(await this.host.app.vault.adapter.read(path)) === withoutBom(text);
    } catch (e) {
      logger.warn(`Could not read "${path}" back after exporting to it`, e);
      return false;
    }
  }

  /* ===== Adding and fixing a session (C6) ===== */

  /** The session lines of `date`'s log, and the file they are in; null when it has none. */
  async sessionsOn(date: string): Promise<{ file: TFile; lines: LoggedLine[] } | null> {
    const file = this.logFile(date);
    if (file === null) return null;
    return { file, lines: loggedLines(await this.host.app.vault.read(file)) };
  }

  /**
   * Write a session typed in by hand into its day's log, at its place by start
   * time. The first session of a day creates the file; every later one goes
   * through Vault.process.
   */
  async addSessionLine(session: SessionLog): Promise<boolean> {
    const settings = this.host.settings();
    const folder = settings.logFolderPath;
    if (!folder) {
      new Notice(NO_LOG_FOLDER_NOTICE);
      return false;
    }
    const app = this.host.app;
    const date = logicalDate(session.startTime, settings.dayStartHour);
    const path = dailyLogPath(folder, date);
    const line = formatLogLine(session);
    try {
      await ensureLogFolder(app, normalizePath(folder));
      const existing = app.vault.getAbstractFileByPath(path);
      if (existing instanceof TFile) {
        await app.vault.process(existing, (data) => insertSessionLine(data, line));
      } else {
        await app.vault.create(path, insertSessionLine("", line));
      }
    } catch (e) {
      logger.error(`Could not add the session to "${path}":\n${line}`, e);
      new Notice("Gentle pomodoro: couldn't add the session — see the developer console.");
      return false;
    }
    this.host.logChanged();
    new Notice(`Gentle pomodoro: session added to the log for ${date}.`);
    return true;
  }

  /**
   * Replace one session line — or delete it, for `null` — through
   * Vault.process, and only if it still reads as it did when it was picked.
   */
  async rewriteSessionLine(
    file: TFile,
    target: LoggedLine,
    replacement: string | null,
    options: { quiet?: boolean } = {}
  ): Promise<"done" | "changed" | "failed"> {
    let changed = false;
    try {
      await this.host.app.vault.process(file, (data) => {
        const next = replaceSessionLine(data, target, replacement);
        if (next === null) {
          changed = true;
          return data;
        }
        return next;
      });
    } catch (e) {
      logger.error(`Could not update "${file.path}"`, e);
      new Notice("Gentle pomodoro: couldn't update the log — see the developer console.");
      return "failed";
    }
    if (changed) {
      new Notice(LINE_CHANGED_NOTICE);
      return "changed";
    }
    this.host.logChanged();
    // Review sessions says it in its own status line instead (quiet). The
    // failure and "changed" Notices above stay.
    if (!options.quiet) {
      new Notice(
        replacement === null
          ? "Gentle pomodoro: session deleted."
          : "Gentle pomodoro: session updated."
      );
    }
    return "done";
  }

  /**
   * The session dialog's task rows, read when its Task button is pressed
   * (0.7.3). The open tasks the timer's picker would offer — from the tasks
   * folder whenever one is set (sessionTaskScope) — then the tasks ticked
   * from the form's `date` to 30 days after it (doneTaskWindow), with the
   * session's own task (`current`) first whatever became of it.
   *
   * A note that cannot be read leaves the list short and is said in the
   * console: the session's own task must still be offered.
   */
  async taskChoices(
    options: { date?: string; current?: SessionTask | null } = {}
  ): Promise<SessionTaskChoice[]> {
    const settings = this.host.settings();
    const app = this.host.app;
    const source = resolveTaskSource(settings.taskSource);
    const scope = sessionTaskScope(app.workspace, source, settings.tasksPath);
    const current = options.current ?? null;
    let tasks: TaskItem[] = [];
    try {
      tasks = await loadTasks(app, {
        scope,
        limitDays: settings.taskSelectorDays,
        includeUndated: scope.kind === "notes",
        doneBetween: options.date === undefined ? null : doneTaskWindow(options.date),
      });
    } catch (e) {
      logger.warn("Could not read the tasks for the session dialog", e);
    }
    let found: TaskItem | null = null;
    const path = current?.path;
    if (current !== null && path !== undefined) {
      try {
        found = await findLoggedTask(app, { name: current.name, path, id: current.id });
      } catch (e) {
        logger.warn("Could not read the session's own task", e);
      }
    }
    return sessionTaskChoices(tasks, current, found);
  }

  private askForm(options: SessionFormOptions): Promise<SessionFormAnswer> {
    return this.host.askSessionForm
      ? this.host.askSessionForm(options)
      : askSessionForm(this.host.app, options);
  }

  /**
   * "Add a session": the dialog, then the line. With `date` (Review
   * sessions' footer) the form opens on that day. Resolves with the logical
   * date the line went to, or null when nothing was added.
   */
  async addSession(date?: string): Promise<string | null> {
    const settings = this.host.settings();
    if (!settings.logFolderPath) {
      new Notice(NO_LOG_FOLDER_NOTICE);
      return null;
    }
    const toMoment = (ms: number) => moment(ms);
    const form = newSessionForm(Date.now(), settings.focusMinutes, toMoment);
    if (date !== undefined) form.date = date;
    const answer = await this.askForm({
      title: "Add a session",
      form,
      submitText: "Add",
      canDelete: false,
      tasks: (form) => this.taskChoices({ date: form.date }),
      endText: (form) => formEndText(form, toMoment),
      check: (form) => {
        const built = sessionFromForm(form, { toMoment, nowMs: Date.now() });
        return built.ok ? null : built.message;
      },
    });
    if (answer === null || answer.action !== "save") return null;
    const built = sessionFromForm(answer.form, { toMoment, nowMs: Date.now() });
    if (!built.ok) {
      new Notice(`Gentle pomodoro: ${built.message}`);
      return null;
    }
    if (!(await this.addSessionLine(built.session))) return null;
    return logicalDate(built.session.startTime, settings.dayStartHour);
  }

  /* ===== Review sessions (0.7.3) ===== */

  // One dialog at a time: a second call moves the open one.
  private reviewDialog: ReviewSessionsModal | null = null;

  /**
   * "Review sessions": the day-by-day list (reviewModal.ts), on the logged
   * day nearest `options.date` (today by default). With no log file at all it
   * still opens, on today, empty, with "Add a session".
   */
  reviewSessions(options: { date?: string } = {}): void {
    if (!this.host.settings().logFolderPath) {
      new Notice(NO_LOG_FOLDER_NOTICE);
      return;
    }
    if (this.reviewDialog !== null) {
      if (options.date !== undefined) this.reviewDialog.goTo(options.date);
      return;
    }
    const host = this.reviewHost();
    const date = nearestLoggedDay(host.days(), options.date ?? this.today()) ?? this.today();
    const dialog = new ReviewSessionsModal(this.host.app, host, date, this.host.dialogs, () => {
      if (this.reviewDialog === dialog) this.reviewDialog = null;
    });
    this.reviewDialog = dialog;
    dialog.open();
  }

  /** The logged days of the log folder (reviewSessions.ts's loggedDays). */
  loggedDays(): string[] {
    const folder = this.host.settings().logFolderPath;
    if (!folder) return [];
    return loggedDays(dailyLogFiles(this.host.app, folder).map((f) => f.path));
  }

  /**
   * The day's file for Review sessions: the 0-9 name, else a name in another
   * script's digits that counts under that date (loggedDays reads both).
   */
  private reviewFile(date: string): TFile | null {
    const ascii = this.logFile(date);
    if (ascii !== null) return ascii;
    const folder = this.host.settings().logFolderPath;
    if (!folder) return null;
    return (
      dailyLogFiles(this.host.app, folder).find((f) => loggedDays([f.path])[0] === date) ?? null
    );
  }

  private reviewHost(): ReviewHost {
    const app = this.host.app;
    const read = async (date: string, cached: boolean) => {
      const file = this.reviewFile(date);
      if (file === null) return null;
      return cached ? app.vault.cachedRead(file) : app.vault.read(file);
    };
    const host: ReviewHost = {
      app,
      today: () => this.today(),
      weekStart: () => {
        const data = (
          moment as unknown as { localeData?: () => { firstDayOfWeek(): number } }
        ).localeData?.();
        return data?.firstDayOfWeek() ?? 0;
      },
      days: () => this.loggedDays(),
      read: (date) => read(date, false),
      readCached: (date) => read(date, true),
      goalSetting: () => this.host.settings().dailyFocusGoalMinutes,
      noteEnabled: () => this.host.settings().focusNoteEnabled,
      saveNote: (date, line, note) => this.saveLineNote(date, line, note),
      deleteLine: (date, line) => this.deleteLine(date, line, { quiet: true }),
      editLine: (date, line) => this.fixLine(date, line),
      addSession: (date) => this.addSession(date),
      openLog: (date) => this.openLog(date),
      watch: (changed) => {
        const vault = app.vault;
        const touched = (file: { path: string }, oldPath?: string) => {
          const folder = this.host.settings().logFolderPath;
          if (!folder) return;
          const dates = loggedDays(
            [file.path, oldPath ?? ""].filter((p) => p.startsWith(`${normalizePath(folder)}/`))
          );
          if (dates.length > 0) changed(dates);
        };
        const refs = [
          vault.on("modify", (file) => touched(file)),
          vault.on("create", (file) => touched(file)),
          vault.on("delete", (file) => touched(file)),
          vault.on("rename", (file, oldPath) => touched(file, oldPath)),
        ];
        return () => {
          for (const ref of refs) vault.offref(ref);
        };
      },
      format: (date, pattern) => moment(date).format(pattern),
      motion: domReviewMotionHost(),
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (id) => window.clearTimeout(id),
    };
    return this.host.reviewHost ? this.host.reviewHost(host) : host;
  }

  /** Open `date`'s log in a tab, as Open today's log does. False when it has none. */
  async openLog(date: string): Promise<boolean> {
    const file = this.reviewFile(date);
    if (file === null) return false;
    await this.host.app.workspace.getLeaf(false).openFile(file);
    return true;
  }

  /**
   * A focus note written in place (Review sessions): Fix's own path and
   * nothing new — the line's form, the note changed, editedLine (so
   * setSessionNote is still the only writer of a changed Note),
   * rewriteSessionLine, and the store told. Quiet: the dialog says it. A
   * refusal comes back as the words the dialog shows under the box.
   */
  async saveLineNote(date: string, line: LoggedLine, note: FocusNote): Promise<NoteSaveResult> {
    const file = this.logFile(date);
    if (file === null) return { ok: false, message: LINE_CHANGED_TEXT };
    const toMoment = (ms: number) => moment(ms);
    const initial = formFromLine(line, toMoment);
    if (initial === null) return { ok: false, message: CANT_HOLD_NOTE_TEXT };
    const parts = await this.noteParts(date, line);
    if (parts.note === undefined) {
      return {
        ok: false,
        message: parts.hint ?? (parts.missing ? LINE_CHANGED_TEXT : CANT_HOLD_NOTE_TEXT),
      };
    }
    initial.note = parts.note;
    const result = editedLine(
      line,
      initial,
      { ...initial, note },
      {
        toMoment,
        nowMs: Date.now(),
        dayStartHour: this.host.settings().dayStartHour,
        fileDate: date,
      }
    );
    if (result.kind === "unchanged") return { ok: true, changed: false };
    if (result.kind === "error") return { ok: false, message: result.message };
    const written = await this.rewriteSessionLine(file, line, result.text, { quiet: true });
    if (written === "changed") return { ok: false, message: LINE_CHANGED_TEXT };
    if (written === "failed") {
      return { ok: false, message: "Couldn't update the log — see the developer console." };
    }
    await this.tellNoteEdited(file, line);
    return { ok: true, changed: true };
  }

  /**
   * Delete one logged line, after asking (lifted out of Fix). Resolves
   * whether it went. `quiet`: Review sessions says so itself.
   */
  async deleteLine(
    date: string,
    line: LoggedLine,
    options: { quiet?: boolean } = {}
  ): Promise<boolean> {
    const file = this.logFile(date);
    if (file === null) {
      new Notice(LINE_CHANGED_NOTICE);
      return false;
    }
    const confirmed = await this.host.confirm({
      title: "Delete this session?",
      body: `${describeLoggedLine(line)}, from the log for ${date}. ${
        parseNoteValue(line.parsed.values.get("Note")) === null ? "" : `${DELETE_NOTE_SENTENCE} `
      }This can't be undone.`,
      ctaText: "Delete",
      destructive: true,
    });
    if (!confirmed) return false;
    if ((await this.rewriteSessionLine(file, line, null, options)) !== "done") return false;
    await this.tellNoteEdited(file, line);
    return true;
  }

  /**
   * The dialog for one logged line ("Edit session"), and its write. Resolves
   * whether the file changed, so Review sessions knows to read it again.
   */
  async fixLine(date: string, line: LoggedLine): Promise<boolean> {
    const file = this.logFile(date);
    if (file === null) {
      new Notice(LINE_CHANGED_NOTICE);
      return false;
    }
    const toMoment = (ms: number) => moment(ms);
    const initial = formFromLine(line, toMoment);
    if (initial === null) {
      new Notice(
        "Gentle pomodoro: that line's start time can't be read. Fix it in the file itself."
      );
      return false;
    }
    const noteParts = await this.noteParts(date, line);
    if (noteParts.note !== undefined) initial.note = noteParts.note;
    const edit = (form: SessionForm) =>
      editedLine(line, initial, form, {
        toMoment,
        nowMs: Date.now(),
        dayStartHour: this.host.settings().dayStartHour,
        fileDate: date,
      });
    const answer = await this.askForm({
      title: EDIT_SESSION_TITLE,
      form: initial,
      submitText: "Save",
      canDelete: true,
      noteHint: noteParts.hint,
      // The line's own task, not the form's: after another pick it is still
      // the row that puts the task back as it was.
      tasks: (form) => this.taskChoices({ date: form.date, current: initial.task }),
      endText: (form) => formEndText(form, toMoment, { line, initial }),
      check: (form) => {
        const result = edit(form);
        return result.kind === "error" ? result.message : null;
      },
    });
    if (answer === null) return false;
    if (answer.action === "delete") return this.deleteLine(date, line);
    const result = edit(answer.form);
    if (result.kind === "unchanged") {
      new Notice("Gentle pomodoro: nothing changed.");
      return false;
    }
    if (result.kind === "error") {
      new Notice(`Gentle pomodoro: ${result.message}`);
      return false;
    }
    if ((await this.rewriteSessionLine(file, line, result.text)) !== "done") return false;
    await this.tellNoteEdited(file, line);
    return true;
  }

  /**
   * What the dialog shows for a line's focus note: the box, its one-line
   * explanation, or neither. Decided on the file as it reads now, since a later
   * part of a split session decides where the note goes; with no fresh reading
   * of the line there is no box, and the line's Note stays as written.
   */
  private async noteParts(
    date: string,
    line: LoggedLine
  ): Promise<{ note?: FocusNote; hint?: string; missing?: boolean }> {
    let lines: LoggedLine[];
    try {
      lines = (await this.sessionsOn(date))?.lines ?? [];
    } catch (e) {
      logger.warn(`Could not read the log for ${date} to find the session's focus note`, e);
      return { missing: true };
    }
    const found = findLoggedLine(lines, line);
    if (found === null) {
      logger.warn(`The session being fixed is no longer in the log for ${date} as it was read`);
      return { missing: true };
    }
    const enabled = this.host.settings().focusNoteEnabled;
    const slot = noteSlot(found, lines);
    if (slot === "open") {
      const written = parseNoteValue(found.parsed.values.get("Note"));
      return enabled || written !== null ? { note: written ?? { face: null, text: "" } } : {};
    }
    if (!enabled) return {};
    if (slot === "old-line") return { hint: FORM_NOTE_OLD_LINE_HINT };
    return slot === "earlier-part" ? { hint: FORM_NOTE_EARLIER_PART_HINT } : {};
  }

  /** Tell the focus note's store what a rewritten session's line now holds. */
  private async tellNoteEdited(file: TFile, line: LoggedLine): Promise<void> {
    const sessionId = line.parsed.values.get("Session");
    if (!isSessionId(sessionId)) return;
    let content: string;
    try {
      content = await this.host.app.vault.read(file);
    } catch (e) {
      logger.warn(`Could not read "${file.path}" back after fixing a session`, e);
      return;
    }
    const read = readSessionNote(content, sessionId);
    this.host.noteEdited(sessionId, read.found ? read.note : null);
  }
}

/** Check's findings, one warning per file. */
function reportAnomalies(anomalies: readonly LogAnomaly[]): void {
  const byPath = new Map<string, LogAnomaly[]>();
  for (const anomaly of anomalies) {
    const list = byPath.get(anomaly.path) ?? [];
    list.push(anomaly);
    byPath.set(anomaly.path, list);
  }
  for (const [path, list] of byPath) {
    const lines = list.map((a) => `  line ${String(a.line)}: ${a.detail}`).join("\n");
    logger.warn(`Check log: "${path}"\n${lines}`);
  }
}
