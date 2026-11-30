/**
 * "Review sessions" (0.7.3): the dialog that replaced "Fix a logged session"'s
 * day picker. A date bar (‹ the day ›, Latest) with a calendar under the date,
 * the day's summary, its sessions as rows — each with its focus note, written
 * in place — and a footer to add a session or open the day's log.
 *
 * What a row says comes from reviewSessions.ts; every read and write goes
 * through the host (LogTools in the plugin, a fake in tests); the motion is
 * reviewMotion.ts's. The body is a Component built on any element, so a test
 * builds it on a stub element; the Modal only wraps it.
 *
 * Rules that read like tidy-ups and are not:
 *  - A button that cannot act is `aria-disabled="true"`, never `disabled`
 *    (a disabled button with focus drops it to the document; DESIGN.md 15).
 *  - One delegated click and one keydown listener on the body; rows are
 *    rebuilt on every read, so a listener per row would pile up against
 *    detached nodes (registerDomEvent releases on unload, not on removal).
 *  - A reload keeps the open editor's row element where it is: moving a node
 *    that holds focus drops the focus, and the words with their caret go.
 *  - A write names the line as last read, never one kept across a reload.
 */
import { Component, Menu, Modal, Scope, setIcon } from "obsidian";
import type { App } from "obsidian";
import {
  FACE_LABELS,
  FOCUS_NOTE_PROMPTS,
  NOTE_DRAFT_MAX,
  noteFromInput,
  noteIsDirty,
} from "./focusNote";
import {
  FOCUS_NOTE_FACES_LABEL,
  FOCUS_NOTE_TEXT_LABEL,
  isComposing,
  isSaveShortcut,
  saveShortcutText,
} from "./focusNoteCard";
import { FORM_NOTE_LONG_MESSAGE, findLoggedLine, type LoggedLine } from "./logEditor";
import { NOTE_FACES, type FocusNote, type NoteFace } from "./logLine";
import { ReviewMotion, type ReviewMotionHost } from "./reviewMotion";
import {
  ADD_NOTE_LABEL,
  ADD_SESSION_LABEL,
  CANCEL_LABEL,
  CHOOSE_DAY_LABEL,
  CHOOSE_MONTH_LABEL,
  DELETE_ITEM,
  EDIT_NOTE_LABEL,
  EDIT_TIMES_ITEM,
  FIX_LABEL,
  FIX_TITLE,
  LATEST_LABEL,
  LATEST_TITLE,
  LINE_CHANGED_TEXT,
  NEXT_DAY_LABEL,
  NEXT_MONTH_LABEL,
  NOTE_HINT_LABEL,
  NOTE_REMOVED_STATUS,
  NOTE_SAVED_STATUS,
  NOTHING_CHANGED_STATUS,
  NOT_SAVED_TEXT,
  NO_TASK_TEXT,
  OPEN_LOG_LABEL,
  PREVIOUS_DAY_LABEL,
  PREVIOUS_MONTH_LABEL,
  REVIEW_TITLE,
  RING_LEGEND_TEXT,
  ROW_MENU_LABEL,
  SAVE_LABEL,
  SESSION_ADDED_STATUS,
  SESSION_DELETED_STATUS,
  SESSION_UPDATED_STATUS,
  SKIPPED_TAG,
  TODAY_LABEL,
  TODAY_TITLE,
  UPDATE_LABEL,
  WITH_NOTES_LABEL,
  addMonths,
  breakLineText,
  compareMonths,
  dateOf,
  dayGoalMinutes,
  dayMark,
  dayMarkTitle,
  emptyDayText,
  goalFraction,
  latestLoggedDay,
  loggedDayByWeek,
  monthGrid,
  monthKey,
  monthOf,
  monthRange,
  monthTotals,
  monthsWithLogs,
  nearestLoggedDay,
  nextLoggedDay,
  previousLoggedDay,
  reviewDay,
  shortDuration,
  unreadableDayText,
  weekdayOrder,
  yearChoices,
  type DayMark,
  type MonthTotal,
  type MonthRef,
  type ReviewDay,
  type ReviewRow,
} from "./reviewSessions";

/** What saving a note in place answers. */
export type NoteSaveResult = { ok: true; changed: boolean } | { ok: false; message: string };

/** What the dialog needs from the plugin (LogTools), or from a test. */
export interface ReviewHost {
  app: App;
  /** Today, as the log counts days. */
  today(): string;
  /** The locale's first weekday, 0 Sunday … 6 Saturday. */
  weekStart(): number;
  /** The logged days (reviewSessions.ts's loggedDays of the log folder), sorted. */
  days(): string[];
  /** A day's log, fresh (Vault.read); null when it has no file. Rejects when unreadable. */
  read(date: string): Promise<string | null>;
  /** The same through the cache, for the calendar's marks. */
  readCached(date: string): Promise<string | null>;
  /** The daily goal setting, as stored. */
  goalSetting(): unknown;
  noteEnabled(): boolean;
  saveNote(date: string, line: LoggedLine, note: FocusNote): Promise<NoteSaveResult>;
  /** Asks first; resolves whether the line went. */
  deleteLine(date: string, line: LoggedLine): Promise<boolean>;
  /** The session form ("Edit session"); resolves whether the file changed. */
  editLine(date: string, line: LoggedLine): Promise<boolean>;
  /** The session form ("Add a session") on `date`; the day the line went to, or null. */
  addSession(date: string): Promise<string | null>;
  /** Opens the day's file in a tab; false when it has none. */
  openLog(date: string): Promise<boolean>;
  /** Calls back with the days whose log file changed; returns the way to stop. */
  watch(changed: (dates: string[]) => void): () => void;
  /** A date formatted in the app's language (moment's patterns). */
  format(date: string, pattern: string): string;
  motion: ReviewMotionHost;
  setTimer(run: () => void, ms: number): number;
  clearTimer(id: number): void;
}

/** A burst of vault events (a rename rewrites every file that links a note) is one read. */
export const REVIEW_SETTLE_MS = 400;

const DAY_LABEL_PATTERN = "ddd, MMM D, YYYY";
const MONTH_LABEL_PATTERN = "MMMM YYYY";
/** A week starting on a Sunday, for the weekday initials. */
const A_SUNDAY = { year: 2026, month: 11, day: 15 };

interface EditorState {
  /** The line as read when the editor opened; a save names this. */
  line: LoggedLine;
  /** Its row as last drawn. */
  row: ReviewRow;
  written: FocusNote | null;
  face: NoteFace | null;
  text: string;
  /** The line changed underneath: the words stay, Save is inactive. */
  stale: boolean;
  saving: boolean;
  message: string;
  rowEl: HTMLElement;
  el: HTMLElement;
  faceBtns: Map<NoteFace, HTMLElement>;
  textarea: HTMLTextAreaElement;
  messageEl: HTMLElement;
  saveBtn: HTMLElement;
  cancelBtn: HTMLElement;
}

interface RowRecord {
  row: ReviewRow;
  el: HTMLElement;
  noteEl: HTMLElement;
  /** "Add a note" or the pencil; null when the row has neither. */
  noteBtn: HTMLElement | null;
  moreBtn: HTMLElement | null;
  actions: Map<HTMLElement, (evt: MouseEvent) => void>;
}

/**
 * The row's quiet controls (⋯, the pencil, "Add a note"): faded out until the
 * row is hovered or holds the focus, shown while its editor or its menu is
 * open, and always on touch (styles.css). Opacity only, so they keep their
 * place and stay in the tab order.
 */
const QUIET_CLASS = "gp-review-quiet";
/** The row whose ⋯ menu is open keeps its quiet controls shown. */
const MENU_OPEN_CLASS = "is-menu-open";
/** The rows' frame keeps room for the calendar while it is open (styles.css). */
const CALENDAR_OPEN_CLASS = "is-calendar-open";

type PopoverView = "days" | "months";

/** The tag a node is, for the stub's `tag` as well as the DOM's tagName. */
function tagOf(node: unknown): string {
  const n = node as { tagName?: string; tag?: string } | null;
  return (n?.tagName ?? n?.tag ?? "").toLowerCase();
}

export class ReviewSessions extends Component {
  readonly rootEl: HTMLElement;
  private readonly motion: ReviewMotion;
  private readonly escapeScope: Scope;
  private scopePushed = false;

  private days: string[] = [];
  private date: string;
  private day: ReviewDay | null = null;
  private readFailed = false;
  private withNotes = false;
  private editor: EditorState | null = null;
  private status = "";
  private dayGen = 0;
  /** The day the newest render is reading and has not drawn yet; null when none is. */
  private readingDate: string | null = null;
  /** The generation of the last render that drew. */
  private drawnGen = 0;
  private markGen = 0;
  private settleTimer: number | null = null;
  /** The days a burst of vault events named, read once it settles. */
  private readonly touched = new Set<string>();
  private readonly marks = new Map<string, DayMark>();
  /** Bumped when a day's mark is forgotten: a read begun before is not cached. */
  private readonly markVersions = new Map<string, number>();
  private emptyEls: HTMLElement[] = [];
  /** An empty-day line folding away while the rows come back ("With notes" off). */
  private ghostEls: HTMLElement[] = [];
  /** Set at unload: an answer that lands after it draws nothing. */
  private unloaded = false;

  // The calendar.
  private popoverOpen = false;
  private popoverView: PopoverView = "days";
  private calMonth: MonthRef;
  private calYear: number;
  private readonly calCells = new Map<string, HTMLElement>();
  /** The month view's cells (1–12) and year pills, as last drawn. */
  private readonly monthCells = new Map<number, { mini: HTMLElement; total: HTMLElement }>();
  private readonly yearPills = new Map<number, HTMLElement>();
  private calActions = new Map<HTMLElement, () => void>();

  private readonly staticActions = new Map<HTMLElement, (evt: MouseEvent) => void>();
  private rows: RowRecord[] = [];

  private readonly prevBtn: HTMLElement;
  private readonly dateBtn: HTMLElement;
  private readonly dateLabelEl: HTMLElement;
  private readonly nextBtn: HTMLElement;
  private readonly latestBtn: HTMLElement;
  private readonly popoverEl: HTMLElement;
  private readonly prevMonthBtn: HTMLElement;
  private readonly monthBtn: HTMLElement;
  private readonly nextMonthBtn: HTMLElement;
  private readonly calBodyEl: HTMLElement;
  private readonly todayBtn: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly notesChip: HTMLElement;
  private readonly notesCheck: HTMLElement;
  private readonly frameEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly addBtn: HTMLElement;
  private readonly openLogBtn: HTMLElement;

  constructor(
    parent: HTMLElement,
    private readonly host: ReviewHost,
    private readonly options: {
      date?: string;
      /** The Modal's scope: Escape on the calendar or an editor is caught above it. */
      scope?: Scope;
      /** Where Left / Right step the day from (the dialog's modalEl); the body by default. */
      keyEl?: HTMLElement;
      /** "Open this day's log" opened it: the dialog closes. */
      close?: () => void;
    } = {}
  ) {
    super();
    this.motion = new ReviewMotion(host.motion);
    this.escapeScope = new Scope(options.scope);
    this.escapeScope.register([], "Escape", () => {
      this.escape();
      return false;
    });
    this.days = host.days();
    this.date = nearestLoggedDay(this.days, options.date ?? host.today()) ?? host.today();
    this.calMonth = monthOf(this.date);
    this.calYear = this.calMonth.year;

    this.rootEl = parent.createDiv("gp-review");

    // The date bar, its calendar and the summary stay at the top while the
    // rows scroll (sticky, styles.css); the calendar hangs from this block.
    const top = this.rootEl.createDiv("gp-review-top");

    // 1. The date bar.
    const bar = top.createDiv("gp-review-bar");
    this.prevBtn = this.iconButton(bar, "gp-review-step", "chevron-left", PREVIOUS_DAY_LABEL);
    this.dateBtn = bar.createEl("button", {
      cls: "gp-review-date",
      attr: { type: "button", "aria-haspopup": "dialog", "aria-expanded": "false" },
    });
    this.dateLabelEl = this.dateBtn.createSpan({ cls: "gp-review-date-label" });
    const chevron = this.dateBtn.createSpan({ cls: "gp-review-date-chevron" });
    setIcon(chevron, "chevron-down");
    this.nextBtn = this.iconButton(bar, "gp-review-step", "chevron-right", NEXT_DAY_LABEL);
    this.latestBtn = bar.createEl("button", {
      cls: "gp-review-latest",
      text: LATEST_LABEL,
      attr: { type: "button", title: LATEST_TITLE },
    });

    // 2. The calendar, under the date (inside the dialog, not a second Modal).
    this.popoverEl = top.createDiv({
      cls: "gp-review-popover gp-hidden",
      attr: { role: "dialog", "aria-label": CHOOSE_DAY_LABEL },
    });
    const header = this.popoverEl.createDiv("gp-review-cal-header");
    this.prevMonthBtn = this.iconButton(
      header,
      "gp-review-cal-step",
      "chevron-left",
      PREVIOUS_MONTH_LABEL
    );
    this.monthBtn = header.createEl("button", {
      cls: "gp-review-cal-month",
      attr: { type: "button", title: CHOOSE_MONTH_LABEL, "aria-expanded": "false" },
    });
    this.nextMonthBtn = this.iconButton(
      header,
      "gp-review-cal-step",
      "chevron-right",
      NEXT_MONTH_LABEL
    );
    this.calBodyEl = this.popoverEl.createDiv("gp-review-cal-body");
    // Its footer: what a ring means, and a way back to today. Built once, so
    // the Today button keeps its focus across the views it repaints.
    const calFooter = this.popoverEl.createDiv("gp-review-cal-footer");
    const legend = calFooter.createDiv("gp-review-cal-legend");
    const sample = legend.createSpan({ cls: "gp-review-cal-legend-ring" });
    buildRing(sample);
    setProgress(sample, LEGEND_SAMPLE_FRACTION);
    legend.createSpan({ text: RING_LEGEND_TEXT });
    this.todayBtn = calFooter.createEl("button", {
      cls: "gp-review-cal-today",
      text: TODAY_LABEL,
      attr: { type: "button", title: TODAY_TITLE },
    });

    // 3. The summary, and the "With notes" chip at its right.
    const summaryRow = top.createDiv("gp-review-summary-row");
    this.summaryEl = summaryRow.createDiv("gp-review-summary");
    // A filter: on, it is tinted and carries a check (aria-pressed says so too).
    this.notesChip = summaryRow.createEl("button", {
      cls: "gp-review-chip",
      attr: { type: "button", "aria-pressed": "false" },
    });
    this.notesCheck = this.notesChip.createSpan({ cls: "gp-review-chip-check gp-hidden" });
    setIcon(this.notesCheck, "check");
    this.notesChip.createSpan({ cls: "gp-review-chip-label", text: WITH_NOTES_LABEL });

    // 4. The rows, in a frame whose height eases between days.
    this.frameEl = this.rootEl.createDiv("gp-review-frame");
    this.listEl = this.frameEl.createDiv({ cls: "gp-review-list", attr: { role: "list" } });

    // 5. The footer.
    const footer = this.rootEl.createDiv("gp-review-footer");
    this.addBtn = footer.createEl("button", {
      cls: "gp-review-add",
      attr: { type: "button" },
    });
    setIcon(this.addBtn.createSpan({ cls: "gp-review-add-icon" }), "plus");
    this.addBtn.createSpan({ text: ADD_SESSION_LABEL });
    this.statusEl = footer.createDiv({ cls: "gp-review-status", attr: { role: "status" } });
    this.openLogBtn = footer.createEl("button", {
      cls: "gp-review-open-log",
      text: OPEN_LOG_LABEL,
      attr: { type: "button" },
    });

    this.staticActions.set(this.prevBtn, () => this.step(-1));
    this.staticActions.set(this.nextBtn, () => this.step(1));
    this.staticActions.set(this.latestBtn, () => {
      const latest = latestLoggedDay(this.days);
      if (latest !== null) void this.show(latest, latest < this.date ? -1 : 1);
    });
    this.staticActions.set(this.dateBtn, () => {
      if (this.popoverOpen) this.closePopover(true);
      else this.openPopover();
    });
    this.staticActions.set(this.prevMonthBtn, () => this.stepMonth(-1));
    this.staticActions.set(this.nextMonthBtn, () => this.stepMonth(1));
    this.staticActions.set(this.monthBtn, () =>
      this.setPopoverView(this.popoverView === "days" ? "months" : "days")
    );
    this.staticActions.set(this.todayBtn, () => this.goToday());
    this.staticActions.set(this.notesChip, () => this.toggleWithNotes());
    this.staticActions.set(this.addBtn, () => void this.addSession());
    this.staticActions.set(this.openLogBtn, () => void this.openLog());
  }

  private iconButton(parent: HTMLElement, cls: string, icon: string, label: string): HTMLElement {
    const btn = parent.createEl("button", {
      cls: `${cls} clickable-icon`,
      attr: { type: "button", "aria-label": label },
    });
    setIcon(btn, icon);
    return btn;
  }

  override onload(): void {
    this.registerDomEvent(this.rootEl, "click", (evt: MouseEvent) => this.onClick(evt));
    this.registerDomEvent(this.rootEl, "keydown", (evt: KeyboardEvent) => this.onKeydown(evt));
    // The open editor's box: delegated too, as the editor is built per opening.
    this.registerDomEvent(this.rootEl, "input", (evt: Event) => {
      const ed = this.editor;
      if (ed === null || evt.target !== ed.textarea) return;
      ed.text = ed.textarea.value;
      if (ed.message === NOT_SAVED_TEXT) ed.message = "";
      // The refusal of a long note goes once the words fit again.
      if (ed.message === FORM_NOTE_LONG_MESSAGE && !noteFromInput(ed.face, ed.text).cut) {
        ed.message = "";
      }
      this.paintEditor();
    });
    const keyEl = this.options.keyEl;
    if (keyEl !== undefined && keyEl !== this.rootEl) {
      this.registerDomEvent(keyEl, "keydown", (evt: KeyboardEvent) => this.onDayKey(evt));
    }
    // A click anywhere else in the dialog closes the calendar.
    this.registerDomEvent(keyEl ?? this.rootEl, "mousedown", (evt: MouseEvent) => {
      if (!this.popoverOpen) return;
      const target = evt.target as Node | null;
      if (this.popoverEl.contains(target) || this.dateBtn.contains(target)) return;
      this.closePopover(false);
    });
    // Tab out of the calendar closes it too: it hangs over the rows, and a
    // focus moving on to the controls under it would be out of sight. Only a
    // focus that lands somewhere: a cell redrawn under the focus (a month
    // step, a view swap) leaves with no relatedTarget, and the calendar stays.
    this.registerDomEvent(this.rootEl, "focusout", (evt: FocusEvent) => {
      if (!this.popoverOpen) return;
      const next = evt.relatedTarget as Node | null;
      if (next === null || this.popoverEl.contains(next) || this.dateBtn.contains(next)) return;
      this.closePopover(false);
    });
    const stop = this.host.watch((dates) => this.logTouched(dates));
    this.register(stop);
    this.register(() => {
      this.unloaded = true;
      if (this.settleTimer !== null) this.host.clearTimer(this.settleTimer);
      this.settleTimer = null;
      this.dayGen++;
      this.markGen++;
      this.motion.stopAll();
      this.popScope();
    });
    void this.load0();
  }

  private async load0(): Promise<void> {
    await this.render(this.date, 0, { entrance: true });
  }

  /* ===== Clicks and keys ===== */

  private onClick(evt: MouseEvent): void {
    const target = evt.target as Node | null;
    for (const [el, act] of this.staticActions) {
      if (el.contains(target)) {
        if (el.getAttribute("aria-disabled") === "true") return;
        act(evt);
        return;
      }
    }
    for (const [el, act] of this.calActions) {
      if (el.contains(target)) {
        if (el.getAttribute("aria-disabled") === "true") return;
        act();
        return;
      }
    }
    if (this.editor !== null) {
      const ed = this.editor;
      for (const [face, btn] of ed.faceBtns) {
        if (btn.contains(target)) {
          ed.face = ed.face === face ? null : face;
          this.paintEditor();
          return;
        }
      }
      if (ed.saveBtn.contains(target)) {
        void this.saveEditor();
        return;
      }
      if (ed.cancelBtn.contains(target)) {
        this.closeEditor(true, true);
        return;
      }
    }
    for (const record of this.rows) {
      for (const [el, act] of record.actions) {
        if (el.contains(target)) {
          act(evt);
          return;
        }
      }
    }
  }

  private onKeydown(evt: KeyboardEvent): void {
    const target = evt.target as Node | null;
    if (this.popoverOpen && this.popoverEl.contains(target)) {
      this.onCalendarKey(evt);
      return;
    }
    if (this.editor !== null && this.editor.el.contains(target)) {
      // Mod+Enter saves, as in the card. The chord never types a new line;
      // a held one and an input method's Enter save nothing.
      if (tagOf(target) === "textarea" && isSaveShortcut(evt)) {
        evt.preventDefault();
        if (!evt.repeat && !isComposing(evt)) void this.saveEditor();
      }
      return;
    }
    if (this.options.keyEl === undefined) this.onDayKey(evt);
  }

  /** Outside a text box, the calendar and an editor, Left and Right step the day. */
  private onDayKey(evt: KeyboardEvent): void {
    if (evt.key !== "ArrowLeft" && evt.key !== "ArrowRight") return;
    if (evt.altKey || evt.ctrlKey || evt.metaKey || evt.shiftKey) return;
    const target = evt.target as Node | null;
    if (["textarea", "input", "select"].includes(tagOf(target))) return;
    if (this.popoverOpen && this.popoverEl.contains(target)) return;
    if (this.editor !== null && this.editor.el.contains(target)) return;
    evt.preventDefault();
    this.step(evt.key === "ArrowLeft" ? -1 : 1);
  }

  /** Escape, while the calendar or an editor is open: never the dialog's. */
  private escape(): void {
    if (this.popoverOpen) {
      this.closePopover(true);
      return;
    }
    const ed = this.editor;
    if (ed === null) return;
    if (this.editorDirty(ed)) this.nudgeEditor(ed);
    else this.closeEditor(true, true);
  }

  private syncScope(): void {
    const want = this.popoverOpen || this.editor !== null;
    if (want && !this.scopePushed) {
      this.host.app.keymap.pushScope(this.escapeScope);
      this.scopePushed = true;
    } else if (!want) {
      this.popScope();
    }
  }

  private popScope(): void {
    if (!this.scopePushed) return;
    this.host.app.keymap.popScope(this.escapeScope);
    this.scopePushed = false;
  }

  /* ===== Days ===== */

  /** The day shown, as a date (YYYY-MM-DD). */
  get shownDate(): string {
    return this.date;
  }

  /** Another call while open: go to `date`'s nearest logged day. */
  goTo(date: string): void {
    this.days = this.host.days();
    const to = nearestLoggedDay(this.days, date) ?? date;
    if (to !== this.date) void this.show(to, to < this.date ? -1 : 1);
  }

  private step(direction: -1 | 1): void {
    const to =
      direction < 0 ? previousLoggedDay(this.days, this.date) : nextLoggedDay(this.days, this.date);
    if (to !== null) void this.show(to, direction);
  }

  /**
   * Go to another day. An editor with unsaved words holds the day: it shakes
   * and says so, as when another row's editor is asked for.
   */
  private async show(date: string, direction: -1 | 0 | 1): Promise<void> {
    if (this.editor !== null) {
      if (this.editorDirty(this.editor)) {
        this.nudgeEditor(this.editor);
        return;
      }
      this.closeEditor(false, false);
    }
    this.setStatus("");
    await this.render(date, direction, {});
  }

  /**
   * Read `date` and draw it. A later request wins (a generation token): a
   * slow read overtaken by a newer one draws nothing.
   */
  private async render(
    date: string,
    direction: -1 | 0 | 1,
    how: { entrance?: boolean; before?: Set<string>; keepEditor?: boolean }
  ): Promise<void> {
    // Closed: a write begun before (a save's fold, a delete) reads nothing more.
    if (this.unloaded) return;
    const gen = ++this.dayGen;
    this.readingDate = date;
    let content: string | null = null;
    let failed = false;
    try {
      content = await this.host.read(date);
    } catch {
      failed = true;
    }
    if (gen !== this.dayGen) return;
    const day =
      content === null
        ? null
        : reviewDay({
            content,
            date,
            noteEnabled: this.host.noteEnabled(),
            goalMinutes: dayGoalMinutes({
              date,
              today: this.host.today(),
              settingMinutes: this.host.goalSetting(),
              content,
            }),
          });
    const sameDay = date === this.date;
    const draw = () => {
      // A newer render already drew (a change read during this one's
      // slide-out): this older read must not paint over it.
      if (gen < this.drawnGen) return;
      this.drawnGen = gen;
      if (gen === this.dayGen) this.readingDate = null;
      this.date = date;
      this.day = day;
      this.readFailed = failed;
      this.paintBar();
      this.paintSummary();
      this.paintList(sameDay && how.keepEditor === true);
    };
    if (sameDay || direction === 0) draw();
    else if (
      !(await this.motion.switchDay(this.frameEl, [this.summaryEl, this.listEl], direction, draw))
    ) {
      // Overtaken mid-move: the newer render draws its own day.
      if (gen === this.dayGen && this.date !== date) draw();
    }
    if (gen !== this.dayGen) return;
    if (how.entrance) void this.motion.rowsIn(this.rows.map((r) => r.el));
    // An added session: the rows the day did not have before rise in, tinted.
    const before = how.before;
    if (before !== undefined) {
      for (const record of this.rows.filter((r) => !before.has(r.row.line.text))) {
        record.el.toggleClass("gp-review-row-added", true);
        void this.motion.added(record.el);
      }
    }
  }

  private dayLabel(date: string): string {
    return this.host.format(date, DAY_LABEL_PATTERN);
  }

  private paintBar(): void {
    this.dateLabelEl.setText(this.dayLabel(this.date));
    this.dateBtn.setAttr("title", CHOOSE_DAY_LABEL);
    setInactive(this.prevBtn, previousLoggedDay(this.days, this.date) === null);
    setInactive(this.nextBtn, nextLoggedDay(this.days, this.date) === null);
    const latest = latestLoggedDay(this.days);
    this.latestBtn.toggleClass("gp-hidden", latest === null || latest === this.date);
  }

  private paintSummary(): void {
    this.summaryEl.empty();
    const day = this.day;
    if (day === null) return;
    this.summaryEl.createSpan({ cls: "gp-review-summary-text", text: day.summary.text });
    const fraction = goalFraction(day.summary);
    if (fraction !== null) {
      // The calendar rings' colour, orange to blue: the wrapper carries the
      // one published property, and the <progress> inside reads it.
      const wrap = this.summaryEl.createSpan({
        cls: `gp-review-meter-wrap${fraction >= 1 ? " is-met" : ""}`,
      });
      setProgress(wrap, fraction);
      wrap.createEl("progress", {
        cls: "gp-review-meter",
        attr: { max: "1", value: String(fraction), "aria-hidden": "true" },
      });
    }
  }

  /**
   * The rows. With `keepEditor`, the open editor's row element stays where it
   * is and the rows around it are rebuilt: its line still there as it was
   * read keeps its place; a line that changed underneath keeps the editor
   * with its words, says so, and Save goes inactive (the line's new row is
   * drawn beside it).
   */
  private paintList(keepEditor: boolean): void {
    const ed = keepEditor ? this.editor : null;
    if (!keepEditor && this.editor !== null) this.closeEditor(false, false);
    // The editor's row keeps its record: its ⋯, ⓘ and Fix still answer.
    const oldKept = ed === null ? undefined : this.rows.find((r) => r.el === ed.rowEl);
    for (const record of this.rows) {
      if (record.el !== ed?.rowEl) record.el.remove();
    }
    this.rows = [];
    for (const el of this.emptyEls) el.remove();
    this.emptyEls = [];
    this.dropGhosts();
    const day = this.day;
    const rows = (day?.rows ?? []).filter((r) => !this.withNotes || r.note !== null);
    if (this.readFailed || rows.length === 0) {
      this.emptyEls.push(this.buildEmpty());
    }

    let keptIndex = -1;
    let kept: ReviewRow | null = null;
    if (ed !== null) {
      const found = findLoggedLine(
        (day?.rows ?? []).map((r) => r.line),
        ed.line
      );
      if (found === null) {
        if (!ed.stale) {
          ed.stale = true;
          ed.message = LINE_CHANGED_TEXT;
          this.paintEditor();
        }
        keptIndex = ed.line.index;
      } else {
        keptIndex = found.index;
        kept = day?.rows.find((r) => r.line === found) ?? null;
      }
    }
    const built: RowRecord[] = [];
    for (const row of rows) {
      if (ed !== null && kept !== null && row === kept) continue;
      built.push(this.buildRow(row));
    }
    if (ed !== null) {
      // New rows were appended after the kept one; those that come before it
      // move in front of it, in order (moving them never takes its focus).
      const keptRecord: RowRecord = {
        row: kept ?? ed.row,
        el: ed.rowEl,
        noteEl: ed.rowEl,
        noteBtn: oldKept?.noteBtn ?? null,
        moreBtn: oldKept?.moreBtn ?? null,
        actions: oldKept?.actions ?? new Map<HTMLElement, (evt: MouseEvent) => void>(),
      };
      const before = built.filter((r) =>
        kept !== null ? r.row.line.index < keptIndex : r.row.line.index <= keptIndex
      );
      for (const record of before) ed.rowEl.before(record.el);
      built.splice(before.length, 0, keptRecord);
    }
    this.rows = built;
  }

  /** The line a day with nothing to list shows, at the end of the list. */
  private buildEmpty(): HTMLElement {
    const text = this.readFailed
      ? unreadableDayText(this.date)
      : emptyDayText(this.dayLabel(this.date), this.withNotes && (this.day?.rows.length ?? 0) > 0);
    return this.listEl.createDiv({ cls: "gp-review-empty", text });
  }

  private dropGhosts(): void {
    for (const el of this.ghostEls) el.remove();
    this.ghostEls = [];
  }

  private buildRow(row: ReviewRow): RowRecord {
    const actions = new Map<HTMLElement, (evt: MouseEvent) => void>();
    let noteBtn: HTMLElement | null = null;
    const el = this.listEl.createDiv({
      cls: `gp-review-row${row.kind === "break" ? " is-break" : ""}${row.skipped ? " is-skipped" : ""}`,
      attr: { role: "listitem" },
    });
    const time = el.createDiv("gp-review-time");
    time.createSpan({ cls: "gp-review-span", text: row.span });
    // A break is one thin line: its length goes with its kind ("Short break · 5m").
    if (row.duration !== "" && row.kind !== "break") {
      time.createSpan({ cls: "gp-review-duration", text: row.duration });
    }

    const body = el.createDiv("gp-review-body");
    const head = body.createDiv("gp-review-head");
    if (row.kind === "break") {
      head.createSpan({ cls: "gp-review-task is-muted", text: breakLineText(row) });
    } else if (row.taskName === null) {
      head.createSpan({ cls: "gp-review-task is-muted", text: NO_TASK_TEXT });
    } else {
      head.createSpan({ cls: "gp-review-task", text: row.taskName });
    }
    if (row.skipped) head.createSpan({ cls: "gp-review-tag", text: SKIPPED_TAG });
    // Why a row can't hold a note: an ⓘ after the name, its title the reason,
    // and a press (or a tap) opens the reason as a line under the row.
    if (row.note === null && !row.canNote && row.noteHint !== null) {
      const info = head.createEl("button", {
        cls: "gp-review-hint-btn clickable-icon",
        attr: {
          type: "button",
          "aria-label": NOTE_HINT_LABEL,
          title: row.noteHint,
          "aria-expanded": "false",
        },
      });
      setIcon(info, "info");
      const hintEl = body.createDiv({ cls: "gp-review-hint gp-hidden", text: row.noteHint });
      let open = false;
      actions.set(info, () => {
        open = !open;
        hintEl.toggleClass("gp-hidden", !open);
        info.setAttr("aria-expanded", open ? "true" : "false");
      });
    }
    for (const warning of row.warnings) {
      const line = body.createDiv("gp-review-warning");
      setIcon(line.createSpan({ cls: "gp-review-warning-icon" }), "alert-triangle");
      line.createSpan({ cls: "gp-review-warning-text", text: warning.text });
      if (warning.fix) {
        const fix = line.createEl("button", {
          cls: "gp-review-fix",
          text: FIX_LABEL,
          attr: { type: "button", title: FIX_TITLE },
        });
        actions.set(fix, () => void this.editTimes(this.date, row));
      }
    }
    const noteEl = body.createDiv("gp-review-note");
    if (row.note !== null) {
      const shown = noteEl.createDiv("gp-review-note-shown");
      if (row.note.face !== null) {
        const chip = shown.createSpan({
          cls: "gp-review-face",
          attr: { title: FACE_LABELS[row.note.face] },
        });
        setIcon(chip, row.note.face);
      }
      if (row.note.text !== "") shown.createSpan({ cls: "gp-review-words", text: row.note.text });
      if (row.canNote) {
        const edit = shown.createEl("button", {
          cls: `gp-review-edit-note clickable-icon ${QUIET_CLASS}`,
          attr: { type: "button", "aria-label": EDIT_NOTE_LABEL },
        });
        setIcon(edit, "pencil");
        noteBtn = edit;
        actions.set(edit, () => this.openEditor(row, el, noteEl));
      }
    } else if (row.canNote) {
      const add = noteEl.createEl("button", {
        cls: `gp-review-add-note ${QUIET_CLASS}`,
        attr: { type: "button" },
      });
      setIcon(add.createSpan({ cls: "gp-review-add-note-icon" }), "plus");
      add.createSpan({ text: ADD_NOTE_LABEL });
      noteBtn = add;
      actions.set(add, () => this.openEditor(row, el, noteEl));
    }

    const more = el.createEl("button", {
      cls: `gp-review-more clickable-icon ${QUIET_CLASS}`,
      attr: { type: "button", "aria-label": ROW_MENU_LABEL, "aria-haspopup": "menu" },
    });
    setIcon(more, "more-horizontal");
    actions.set(more, (evt) => this.openRowMenu(row, el, more, evt));
    return { row, el, noteEl, noteBtn, moreBtn: more, actions };
  }

  /* ===== The row's menu ===== */

  private openRowMenu(
    row: ReviewRow,
    rowEl: HTMLElement,
    button: HTMLElement,
    evt: MouseEvent
  ): void {
    const date = this.date;
    const menu = new Menu().setUseNativeMenu(false);
    // Its row keeps ⋯ shown while the menu is open, though the pointer has left.
    rowEl.toggleClass(MENU_OPEN_CLASS, true);
    menu.onHide(() => rowEl.toggleClass(MENU_OPEN_CLASS, false));
    menu.addItem((item) =>
      item
        .setTitle(EDIT_TIMES_ITEM)
        .setIcon("clock")
        .onClick(() => void this.editTimes(date, row))
    );
    menu.addItem((item) =>
      item
        .setTitle(DELETE_ITEM)
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => void this.deleteRow(date, row, rowEl))
    );
    const rect =
      typeof button.getBoundingClientRect === "function" ? button.getBoundingClientRect() : null;
    if (rect !== null && evt.detail === 0) menu.showAtPosition({ x: rect.left, y: rect.bottom });
    else menu.showAtMouseEvent(evt);
  }

  private async editTimes(date: string, row: ReviewRow): Promise<void> {
    if (!this.settleEditorForWrite()) return;
    const at = this.currentRow(row)?.row.line.index ?? row.line.index;
    const changed = await this.host.editLine(date, row.line);
    if (this.unloaded) return;
    if (changed) this.setStatus(SESSION_UPDATED_STATUS);
    await this.reload(date);
    this.focusNear(at);
  }

  /**
   * Before a write from a row's menu: unsaved words stay, say so and refuse
   * it; an editor as written closes, so it is not kept on a line the write
   * changes or takes away.
   */
  private settleEditorForWrite(): boolean {
    const ed = this.editor;
    if (ed === null) return true;
    if (this.editorDirty(ed)) {
      this.nudgeEditor(ed);
      return false;
    }
    this.closeEditor(false, false);
    return true;
  }

  private async deleteRow(date: string, row: ReviewRow, rowEl: HTMLElement): Promise<void> {
    if (!this.settleEditorForWrite()) return;
    // The editor just closed redrew this row: its new element is the one to fold.
    // `row` may be as the editor's row was read when its ⋯ was built: the
    // line is found by its text, as the host finds it, not by that index.
    const now = this.currentRow(row);
    const target = now?.el ?? rowEl;
    const at = now?.row.line.index ?? row.line.index;
    const gone = await this.host.deleteLine(date, row.line);
    if (this.unloaded) return;
    if (gone) {
      this.setStatus(SESSION_DELETED_STATUS);
      this.forgetMark(date);
      // Folded, the row stays hidden until the day is read again (a fold has
      // no fill: without this it would stand at full height meanwhile).
      const hide = () => target.toggleClass("gp-hidden", true);
      await this.motion.fold("deleted", [target], hide);
      hide();
    }
    await this.reload(date);
    this.focusNear(at);
  }

  /**
   * The row on screen for a line as it was read, found by its text (the
   * editing row keeps its ⋯ across re-reads, so its line index can be old).
   */
  private currentRow(row: ReviewRow): RowRecord | undefined {
    const line = findLoggedLine(
      this.rows.map((r) => r.row.line),
      row.line
    );
    return line === null ? undefined : this.rows.find((r) => r.row.line === line);
  }

  /**
   * After a write from the row's menu the row it was pressed on is drawn
   * again, or gone: the focus goes to the ⋯ of the row now at that place
   * (else the one before), else the date — never left on a detached node.
   */
  private focusNear(index: number): void {
    if (this.unloaded || this.editor !== null) return;
    const at = this.rows.find((r) => r.row.line.index >= index) ?? this.rows[this.rows.length - 1];
    (at?.moreBtn ?? this.dateBtn).focus();
  }

  /** The days list again, and `date` read again in place. */
  private async reload(date: string, before?: Set<string>): Promise<void> {
    this.days = this.host.days();
    if (date !== this.date) return;
    await this.render(date, 0, { keepEditor: true, before });
  }

  /* ===== The inline editor ===== */

  private openEditor(row: ReviewRow, rowEl: HTMLElement, noteEl: HTMLElement): void {
    const open = this.editor;
    if (open !== null) {
      if (open.rowEl === rowEl) {
        open.textarea.focus();
        return;
      }
      if (this.editorDirty(open)) {
        this.nudgeEditor(open);
        return;
      }
      this.closeEditor(false, false);
    }
    const written = row.note;
    noteEl.empty();
    const el = noteEl.createDiv(`gp-note gp-note-in-modal gp-review-editor`);
    const faces = el.createDiv({
      cls: "gp-note-faces",
      attr: { role: "group", "aria-label": FOCUS_NOTE_FACES_LABEL },
    });
    const faceBtns = new Map<NoteFace, HTMLElement>();
    for (const face of NOTE_FACES) {
      const btn = faces.createEl("button", {
        cls: "gp-note-face",
        attr: { type: "button", "data-face": face, "aria-label": FACE_LABELS[face] },
      });
      setIcon(btn, face);
      faceBtns.set(face, btn);
    }
    const textarea = el.createEl("textarea", {
      cls: "gp-note-text",
      attr: {
        rows: "2",
        maxlength: String(NOTE_DRAFT_MAX),
        "aria-label": FOCUS_NOTE_TEXT_LABEL,
        "aria-keyshortcuts": saveShortcutText().aria,
      },
    });
    textarea.value = written?.text ?? "";
    const messageEl = el.createDiv({ cls: "gp-review-editor-message", attr: { role: "status" } });
    const actions = el.createDiv("gp-note-actions");
    const cancelBtn = actions.createEl("button", {
      cls: "gp-note-btn gp-note-clear gp-review-cancel",
      text: CANCEL_LABEL,
      attr: { type: "button" },
    });
    const saveBtn = actions.createEl("button", {
      cls: "gp-note-btn gp-note-save",
      text: written === null ? SAVE_LABEL : UPDATE_LABEL,
      attr: {
        type: "button",
        title: `${written === null ? SAVE_LABEL : UPDATE_LABEL} (${saveShortcutText().label})`,
      },
    });
    // The row stops answering to hover while its editor is open (styles.css).
    rowEl.toggleClass("is-editing", true);
    this.editor = {
      line: row.line,
      row,
      written,
      face: written?.face ?? null,
      text: written?.text ?? "",
      stale: false,
      saving: false,
      message: "",
      rowEl,
      el,
      faceBtns,
      textarea,
      messageEl,
      saveBtn,
      cancelBtn,
    };
    this.paintEditor();
    this.syncScope();
    textarea.focus();
    void this.motion.unfold("editor", el);
  }

  private editorDirty(ed: EditorState): boolean {
    return noteIsDirty({ face: ed.face, text: ed.text }, ed.written);
  }

  /** Save can act: words that change the line, a line still as read, no save running. */
  private canSave(ed: EditorState): boolean {
    return !ed.stale && !ed.saving && this.editorDirty(ed);
  }

  private paintEditor(): void {
    const ed = this.editor;
    if (ed === null) return;
    for (const [face, btn] of ed.faceBtns) {
      btn.setAttr("aria-pressed", ed.face === face ? "true" : "false");
    }
    ed.textarea.setAttr("placeholder", FOCUS_NOTE_PROMPTS[ed.face ?? "none"]);
    ed.messageEl.setText(ed.message);
    ed.messageEl.toggleClass("gp-hidden", ed.message === "");
    const active = this.canSave(ed);
    setInactive(ed.saveBtn, !active);
    ed.el.toggleClass("can-save", active);
    ed.el.toggleClass("is-stale", ed.stale);
  }

  /** The unsaved editor says so, and asks for a look. */
  private nudgeEditor(ed: EditorState): void {
    ed.message = ed.stale ? LINE_CHANGED_TEXT : NOT_SAVED_TEXT;
    this.paintEditor();
    void this.motion.shake("editor-shake", ed.el);
  }

  /**
   * Close the editor: its row is drawn again from the row as last read, or
   * goes when its line changed underneath (the line's new row is already
   * there). With `animate` it folds away first; with `focus` the keyboard
   * goes back to the row's note button.
   */
  private closeEditor(animate: boolean, focus: boolean): void {
    const ed = this.editor;
    if (ed === null) return;
    this.editor = null;
    ed.rowEl.toggleClass("is-editing", false);
    this.syncScope();
    let drawn = false;
    const redraw = () => {
      if (drawn) return;
      drawn = true;
      // Overtaken: an editor opened since on this same row keeps it.
      if (this.editor?.rowEl === ed.rowEl) return;
      const at = this.rows.findIndex((r) => r.el === ed.rowEl);
      if (at === -1 || ed.stale) {
        ed.rowEl.remove();
        if (at !== -1) this.rows.splice(at, 1);
        return;
      }
      const fresh = this.buildRow(this.rows[at].row);
      ed.rowEl.before(fresh.el);
      ed.rowEl.remove();
      this.rows[at] = fresh;
      // An editor or the calendar opened since has the focus: it keeps it.
      if (focus && this.focusIsFree()) (fresh.noteBtn ?? fresh.moreBtn)?.focus();
    };
    // The row is drawn again whether the fold ends or is overtaken (another
    // editor's unfold takes the channel): a fold has no fill, so an overtaken
    // one would leave a dead editor standing at full height.
    if (animate) void this.motion.fold("editor", [ed.el], redraw).then(redraw);
    else redraw();
  }

  /**
   * Whether a close may hand the focus back to its row: not when an editor or
   * the calendar opened while it folded, as that one has the focus now.
   */
  private focusIsFree(): boolean {
    return this.editor === null && !this.popoverOpen;
  }

  private async saveEditor(): Promise<void> {
    const ed = this.editor;
    if (ed === null || !this.canSave(ed)) return;
    ed.saving = true;
    ed.message = "";
    this.paintEditor();
    const date = this.date;
    const note = noteFromInput(ed.face, ed.text);
    // Words past the limit are refused with a message, as Fix refuses them:
    // never shortened without a word.
    if (note.cut) {
      ed.saving = false;
      ed.message = FORM_NOTE_LONG_MESSAGE;
      this.paintEditor();
      return;
    }
    const result = await this.host.saveNote(date, ed.line, { face: note.face, text: note.text });
    if (this.unloaded || this.editor !== ed) return;
    ed.saving = false;
    if (!result.ok) {
      ed.message = result.message;
      this.paintEditor();
      return;
    }
    const removed = note.face === null && note.text === "";
    this.setStatus(
      !result.changed ? NOTHING_CHANGED_STATUS : removed ? NOTE_REMOVED_STATUS : NOTE_SAVED_STATUS
    );
    this.forgetMark(date);
    this.editor = null;
    ed.rowEl.toggleClass("is-editing", false);
    this.syncScope();
    await this.motion.fold("editor", [ed.el], () => undefined);
    // The row is drawn again from the file as it is now.
    ed.rowEl.remove();
    this.rows = this.rows.filter((r) => r.el !== ed.rowEl);
    await this.reload(date);
    const back = this.rows.find((r) => r.row.line.index === ed.line.index);
    if (back !== undefined) {
      // An editor or the calendar opened during the fold keeps the focus.
      if (this.focusIsFree()) (back.noteBtn ?? back.moreBtn)?.focus();
      void this.motion.unfold("saved-note", back.noteEl);
    }
  }

  /* ===== "With notes" ===== */

  private toggleWithNotes(): void {
    if (this.editor !== null && this.editorDirty(this.editor)) {
      this.nudgeEditor(this.editor);
      return;
    }
    this.withNotes = !this.withNotes;
    this.notesChip.setAttr("aria-pressed", this.withNotes ? "true" : "false");
    this.notesCheck.toggleClass("gp-hidden", !this.withNotes);
    // A click during the last one's move: that move is dropped (the channel),
    // and what it left for its own end goes now.
    this.dropGhosts();
    if (this.withNotes) {
      // On. The rows without a note fold away together and the rest move up
      // with them; the list is drawn anew once they have gone, which then
      // moves nothing. If none stays, the empty line the list will end with
      // unfolds in their place on the same clock.
      const leaving = this.rows.filter((r) => r.row.note === null).map((r) => r.el);
      const entering: HTMLElement[] = [];
      if (leaving.length > 0 && leaving.length === this.rows.length && this.emptyEls.length === 0) {
        const empty = this.buildEmpty();
        this.emptyEls.push(empty);
        entering.push(empty);
      }
      void this.motion.reflow("filter", leaving, entering, () => this.paintList(false));
      return;
    }
    // Off. The list is drawn as it will stay, and the rows it did not show
    // unfold; an empty line that was standing folds away above them (a ghost,
    // taken out when the move ends, or by whatever draws the list next).
    const shown = new Set(this.rows.map((r) => r.row));
    const standing = this.emptyEls;
    this.emptyEls = [];
    this.paintList(false);
    const entering = this.rows.filter((r) => !shown.has(r.row)).map((r) => r.el);
    if (entering.length > 0) this.ghostEls = standing;
    else for (const el of standing) el.remove();
    void this.motion.reflow("filter", this.ghostEls, entering, () => this.dropGhosts());
  }

  /* ===== Footer ===== */

  private async addSession(): Promise<void> {
    const before = new Set((this.day?.rows ?? []).map((r) => r.line.text));
    const date = await this.host.addSession(this.date);
    if (this.unloaded || date === null) return;
    this.forgetMark(date);
    this.days = this.host.days();
    if (date === this.date) await this.reload(date, before);
    else await this.show(date, date < this.date ? -1 : 1);
    this.setStatus(SESSION_ADDED_STATUS);
  }

  private async openLog(): Promise<void> {
    if (await this.host.openLog(this.date)) this.options.close?.();
  }

  private setStatus(text: string): void {
    this.status = text;
    this.statusEl.setText(text);
  }

  /** The words in the status line now (tests read them). */
  get statusText(): string {
    return this.status;
  }

  /* ===== Vault events ===== */

  /** A log file changed (modify, create, delete, rename): one read once things settle. */
  private logTouched(dates: string[]): void {
    for (const date of dates) {
      this.forgetMark(date);
      // Every day of the burst, not only the last event's: a rename rewrites
      // many logs, and the shown day's need not come last.
      this.touched.add(date);
    }
    if (this.settleTimer !== null) this.host.clearTimer(this.settleTimer);
    this.settleTimer = this.host.setTimer(() => {
      this.settleTimer = null;
      // A day switch still reading is the user's newer request: a re-read of
      // the day being left must not overtake it. Its own day is read again
      // only when that day was touched.
      const target = this.readingDate ?? this.date;
      const targetTouched = this.touched.has(target);
      this.touched.clear();
      this.days = this.host.days();
      if (this.readingDate === null) this.paintBar();
      if (targetTouched) void this.render(target, 0, { keepEditor: true });
      if (this.popoverOpen && this.popoverView === "days") this.paintMarks();
      if (this.popoverOpen && this.popoverView === "months") this.paintMonthTotals();
    }, REVIEW_SETTLE_MS);
  }

  private forgetMark(date: string): void {
    this.marks.delete(date);
    this.markVersions.set(date, (this.markVersions.get(date) ?? 0) + 1);
  }

  /* ===== The calendar ===== */

  private openPopover(): void {
    this.popoverOpen = true;
    this.days = this.host.days();
    this.calMonth = monthOf(this.date);
    this.calYear = this.calMonth.year;
    this.popoverView = "days";
    this.popoverEl.toggleClass("gp-hidden", false);
    this.rootEl.toggleClass(CALENDAR_OPEN_CLASS, true);
    this.dateBtn.setAttr("aria-expanded", "true");
    this.paintCalendar();
    this.syncScope();
    this.focusCalendar(this.date);
    void this.motion.popoverIn(this.popoverEl);
  }

  /** Close the calendar; `focusBack` returns the focus to the date button. */
  private closePopover(focusBack: boolean): void {
    if (!this.popoverOpen) return;
    this.popoverOpen = false;
    this.markGen++;
    this.dateBtn.setAttr("aria-expanded", "false");
    this.syncScope();
    if (focusBack) this.dateBtn.focus();
    void this.motion.popoverOut(this.popoverEl, () => {
      if (this.popoverOpen) return;
      this.popoverEl.toggleClass("gp-hidden", true);
      this.rootEl.toggleClass(CALENDAR_OPEN_CLASS, false);
    });
  }

  private setPopoverView(view: PopoverView): void {
    this.popoverView = view;
    this.calYear = this.calMonth.year;
    this.paintCalendar();
    void this.motion.viewSwap(this.calBodyEl);
    if (view === "months") {
      const pick = this.calActionsFirst();
      (pick ?? this.monthBtn).focus();
    } else {
      this.focusCalendar(this.date);
    }
  }

  private calActionsFirst(): HTMLElement | null {
    const shown = [...this.calActions.keys()].find(
      (el) => el.getAttribute("aria-current") === "true"
    );
    return shown ?? null;
  }

  private stepMonth(direction: -1 | 1): void {
    const to = addMonths(this.calMonth, direction);
    const range = monthRange(this.days, this.host.today());
    if (compareMonths(to, range.first) < 0 || compareMonths(to, range.last) > 0) return;
    this.calMonth = to;
    this.paintCalendar();
    void this.motion.gridSlide(this.calBodyEl, direction);
  }

  private paintCalendar(): void {
    this.calBodyEl.empty();
    this.calCells.clear();
    this.monthCells.clear();
    this.yearPills.clear();
    this.calActions = new Map();
    const range = monthRange(this.days, this.host.today());
    const months = this.popoverView === "months";
    this.monthBtn.setText(
      this.host.format(dateOf(this.calMonth.year, this.calMonth.month, 1), MONTH_LABEL_PATTERN)
    );
    this.monthBtn.setAttr("aria-expanded", months ? "true" : "false");
    this.prevMonthBtn.toggleClass("gp-hidden", months);
    this.nextMonthBtn.toggleClass("gp-hidden", months);
    setInactive(this.prevMonthBtn, compareMonths(this.calMonth, range.first) <= 0);
    setInactive(this.nextMonthBtn, compareMonths(this.calMonth, range.last) >= 0);
    if (months) this.paintMonths();
    else this.paintDays();
  }

  private paintDays(): void {
    const { year, month } = this.calMonth;
    const week = this.calBodyEl.createDiv({
      cls: "gp-review-cal-weekdays",
      attr: { "aria-hidden": "true" },
    });
    for (const weekday of weekdayOrder(this.host.weekStart())) {
      const sample = dateOf(A_SUNDAY.year, A_SUNDAY.month, A_SUNDAY.day + weekday);
      const initial = Array.from(this.host.format(sample, "dd"))[0] ?? "";
      week.createSpan({ text: initial });
    }
    const grid = this.calBodyEl.createDiv({ cls: "gp-review-cal-grid", attr: { role: "grid" } });
    const today = this.host.today();
    for (const days of monthGrid(year, month, this.host.weekStart())) {
      for (const day of days) {
        if (day === null) {
          grid.createSpan({ cls: "gp-review-cal-blank" });
          continue;
        }
        const date = dateOf(year, month, day);
        const logged = this.days.includes(date);
        const cls = `gp-review-cal-day${date === today ? " is-today" : ""}`;
        if (!logged) {
          grid.createSpan({ cls: `${cls} is-unlogged`, text: String(day) });
          continue;
        }
        const shown = date === this.date;
        const btn = grid.createEl("button", {
          cls: `${cls}${shown ? " is-shown" : ""}`,
          attr: {
            type: "button",
            "aria-label": this.dayLabel(date),
            "aria-pressed": shown ? "true" : "false",
          },
        });
        buildRing(btn);
        btn.createSpan({ cls: "gp-review-cal-num", text: String(day) });
        this.calCells.set(date, btn);
        this.calActions.set(btn, () => this.pick(date));
      }
    }
    this.paintMarks();
  }

  /**
   * The marks of the month shown: the ones read already at once, the rest
   * read through the cache, once per day for the dialog's life (a day the
   * dialog itself changed is read again). A later month's request wins.
   */
  private paintMarks(): void {
    for (const [date, cell] of this.calCells) this.paintMark(cell, this.marks.get(date));
    this.readMarks(
      [...this.calCells.keys()].filter((d) => !this.marks.has(d)),
      (date) => {
        const cell = this.calCells.get(date);
        if (cell !== undefined) this.paintMark(cell, this.marks.get(date));
      }
    );
  }

  /**
   * Read the marks of `dates` through the cache, one after another, calling
   * `settled` as each is known (a day whose file is gone or unreadable is
   * settled without a mark). A newer request, or the calendar closing,
   * drops the rest.
   */
  private readMarks(dates: string[], settled: (date: string) => void): void {
    if (dates.length === 0) return;
    const gen = ++this.markGen;
    void (async () => {
      for (const date of dates) {
        let content: string | null = null;
        const version = this.markVersions.get(date) ?? 0;
        try {
          content = await this.host.readCached(date);
        } catch {
          content = null;
        }
        if (gen !== this.markGen) return;
        // The file changed while it was read: what came back may be the old
        // text, so it is not kept (the settle's repaint reads it again).
        if (content !== null && (this.markVersions.get(date) ?? 0) === version) {
          this.marks.set(
            date,
            dayMark({
              content,
              goalMinutes: dayGoalMinutes({
                date,
                today: this.host.today(),
                settingMinutes: this.host.goalSetting(),
                content,
              }),
            })
          );
        }
        settled(date);
      }
    })();
  }

  /**
   * A day's ring: its arc and colour from one property, a bolder ring when
   * met, and the words in its title. A day not read yet keeps what it shows
   * (its ring eases in once, when the mark lands).
   */
  private paintMark(cell: HTMLElement, mark: DayMark | undefined): void {
    if (mark === undefined) return;
    setProgress(cell, mark.fraction);
    cell.toggleClass("is-met", mark.met);
    cell.setAttr("title", dayMarkTitle(mark));
  }

  private paintMonths(): void {
    const year = this.calYear;
    const years = this.calBodyEl.createDiv("gp-review-cal-years");
    for (const choice of yearChoices(this.days, this.host.today())) {
      const pill = years.createEl("button", {
        cls: "gp-review-cal-year",
        text: String(choice.year),
        attr: { type: "button", "aria-pressed": choice.year === year ? "true" : "false" },
      });
      setInactive(pill, !choice.logged);
      this.yearPills.set(choice.year, pill);
      this.calActions.set(pill, () => this.showYear(choice.year));
    }
    const grid = this.calBodyEl.createDiv("gp-review-cal-months");
    const counts = monthsWithLogs(this.days, year);
    counts.forEach((count, i) => {
      const month = i + 1;
      const current = year === this.calMonth.year && month === this.calMonth.month;
      const btn = grid.createEl("button", {
        cls: `gp-review-cal-month-cell${count === 0 ? " is-unlogged" : ""}`,
        attr: { type: "button", "aria-current": current ? "true" : "false" },
      });
      btn.createSpan({
        cls: "gp-review-cal-month-name",
        text: this.host.format(dateOf(year, month, 1), "MMM"),
      });
      const mini = btn.createSpan({ cls: "gp-review-cal-mini", attr: { "aria-hidden": "true" } });
      const total = btn.createSpan({ cls: "gp-review-cal-total" });
      setInactive(btn, count === 0);
      if (count > 0) this.monthCells.set(month, { mini, total });
      this.calActions.set(btn, () => {
        this.calMonth = { year, month };
        this.setPopoverView("days");
      });
    });
    this.paintMonthTotals();
  }

  /**
   * Each logged month's little chart and total, drawn once all its days are
   * known: the ones read already at once, the rest read lazily for the
   * year shown, through the same cache and token as the days' marks.
   */
  private paintMonthTotals(): void {
    const year = this.calYear;
    const prefix = `${String(year)}-`;
    const days = this.days.filter((d) => d.startsWith(prefix));
    const settled = new Set(days.filter((d) => this.marks.has(d)));
    const paint = (month: number) => {
      const key = `${prefix}${String(month).padStart(2, "0")}-`;
      if (!days.filter((d) => d.startsWith(key)).every((d) => settled.has(d))) return;
      const cell = this.monthCells.get(month);
      if (cell === undefined) return;
      this.paintMonthCell(cell, monthTotals(this.days, year, this.marks)[month - 1]);
    };
    for (const month of this.monthCells.keys()) paint(month);
    this.readMarks(
      days.filter((d) => !settled.has(d)),
      (date) => {
        settled.add(date);
        if (this.calYear === year) paint(Number(date.slice(5, 7)));
      }
    );
  }

  private paintMonthCell(cell: { mini: HTMLElement; total: HTMLElement }, total: MonthTotal): void {
    cell.mini.empty();
    for (const fraction of total.fractions) {
      setProgress(cell.mini.createSpan({ cls: "gp-review-cal-mini-bar" }), fraction);
    }
    cell.total.setText(shortDuration(total.seconds));
  }

  /** A year pill: that year's months; the focus stays on its pill. */
  private showYear(year: number): void {
    if (year !== this.calYear) {
      this.calYear = year;
      this.paintCalendar();
      void this.motion.viewSwap(this.calBodyEl);
    }
    this.yearPills.get(year)?.focus();
  }

  /**
   * "Today": today picked when it is logged (the calendar closes, as on any
   * pick); else today's month shown in the days view, the focus kept here.
   */
  private goToday(): void {
    this.days = this.host.days();
    const today = this.host.today();
    if (this.days.includes(today)) {
      this.calMonth = monthOf(today);
      this.pick(today);
      return;
    }
    const to = monthOf(today);
    const fromMonths = this.popoverView === "months";
    const direction = compareMonths(to, this.calMonth);
    this.calMonth = to;
    this.calYear = to.year;
    this.popoverView = "days";
    this.paintCalendar();
    if (fromMonths) void this.motion.viewSwap(this.calBodyEl);
    else if (direction !== 0) void this.motion.gridSlide(this.calBodyEl, direction < 0 ? -1 : 1);
    this.todayBtn.focus();
  }

  /**
   * A pick moves the selection on the two cells it concerns, in place: no
   * other cell is redrawn or animated, and the calendar closes.
   */
  private pick(date: string): void {
    for (const [d, cell] of this.calCells) {
      const on = d === date;
      cell.toggleClass("is-shown", on);
      cell.setAttr("aria-pressed", on ? "true" : "false");
    }
    this.closePopover(true);
    if (date !== this.date) void this.show(date, date < this.date ? -1 : 1);
  }

  /** Focus `date`'s cell when it is shown, else the month's first logged day, else the header. */
  private focusCalendar(date: string): void {
    const cell = this.calCells.get(date) ?? [...this.calCells.values()][0];
    (cell ?? this.monthBtn).focus();
  }

  private onCalendarKey(evt: KeyboardEvent): void {
    if (this.popoverView !== "days") return;
    const target = evt.target as Node | null;
    let from: string | null = null;
    for (const [date, cell] of this.calCells) if (cell.contains(target)) from = date;
    let to: string | null = null;
    let monthStep: -1 | 1 | 0 = 0;
    switch (evt.key) {
      case "ArrowLeft":
        to = from === null ? null : previousLoggedDay(this.days, from);
        break;
      case "ArrowRight":
        to = from === null ? null : nextLoggedDay(this.days, from);
        break;
      case "ArrowUp":
        to = from === null ? null : loggedDayByWeek(this.days, from, -1);
        break;
      case "ArrowDown":
        to = from === null ? null : loggedDayByWeek(this.days, from, 1);
        break;
      case "PageUp":
        monthStep = -1;
        break;
      case "PageDown":
        monthStep = 1;
        break;
      default:
        return;
    }
    evt.preventDefault();
    if (monthStep !== 0) {
      const before = monthKey(this.calMonth);
      this.stepMonth(monthStep);
      if (monthKey(this.calMonth) === before) return;
      const day = from === null ? 1 : Number(from.slice(8, 10));
      const inMonth = this.days.filter((d) => d.startsWith(monthKey(this.calMonth)));
      const near = nearestLoggedDay(inMonth, dateOf(this.calMonth.year, this.calMonth.month, day));
      this.focusCalendar(near ?? "");
      if (near === null) this.monthBtn.focus();
      return;
    }
    if (to === null) return;
    const toMonth = monthOf(to);
    if (compareMonths(toMonth, this.calMonth) !== 0) {
      const direction = compareMonths(toMonth, this.calMonth) < 0 ? -1 : 1;
      this.calMonth = toMonth;
      this.paintCalendar();
      void this.motion.gridSlide(this.calBodyEl, direction);
    }
    this.calCells.get(to)?.focus();
  }

  override onunload(): void {
    this.rootEl.remove();
  }
}

/** The legend's sample ring: a little over half, so it shows the colour's middle. */
const LEGEND_SAMPLE_FRACTION = 0.6;

/**
 * A ring for a calendar day (or the legend): a faint full track and the
 * progress arc. Both are drawn by styles.css from --gp-review-progress on
 * the element that holds the ring.
 */
function buildRing(parent: HTMLElement): void {
  const svg = parent.createSvg("svg", {
    cls: "gp-review-ring",
    attr: { viewBox: "0 0 32 32", "aria-hidden": "true", focusable: "false" },
  });
  svg.createSvg("circle", { cls: "gp-review-ring-track", attr: { cx: "16", cy: "16", r: "14" } });
  svg.createSvg("circle", { cls: "gp-review-ring-arc", attr: { cx: "16", cy: "16", r: "14" } });
}

/**
 * The one style the calendar writes: --gp-review-progress, 0 to 1, from which
 * styles.css derives a ring's arc and colour and a month bar's height — as
 * main.ts publishes --gp-goal for the status bar's ring.
 */
function setProgress(el: HTMLElement, fraction: number): void {
  const value = String(Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 1000);
  el.style.setProperty("--gp-review-progress", value);
}

/** Inactive, not disabled: it keeps its focus (DESIGN.md entry 15). */
function setInactive(el: HTMLElement, inactive: boolean): void {
  if (inactive) el.setAttr("aria-disabled", "true");
  else el.removeAttribute("aria-disabled");
}

/**
 * The dialog: "Review sessions" around the body. One at a time (LogTools
 * keeps it); closed at unload with the other session dialogs (main.ts's
 * sessionDialogs).
 */
export class ReviewSessionsModal extends Modal {
  private body: ReviewSessions | null = null;

  constructor(
    app: App,
    private readonly host: ReviewHost,
    private readonly date: string | undefined,
    private readonly openDialogs?: Set<{ close(): void }>,
    private readonly onClosed?: () => void
  ) {
    super(app);
  }

  override onOpen(): void {
    this.openDialogs?.add(this);
    this.modalEl.addClass("gp-review-modal");
    this.titleEl.setText(REVIEW_TITLE);
    this.body = new ReviewSessions(this.contentEl, this.host, {
      date: this.date,
      scope: this.scope,
      keyEl: this.modalEl,
      close: () => this.close(),
    });
    this.body.load();
  }

  /** Another "Review sessions" while open: go to that day. */
  goTo(date: string): void {
    this.body?.goTo(date);
  }

  /** The day the dialog shows, or null while closed. */
  get shownDate(): string | null {
    return this.body?.shownDate ?? null;
  }

  override onClose(): void {
    this.body?.unload();
    this.body = null;
    this.openDialogs?.delete(this);
    this.contentEl.empty();
    this.onClosed?.();
  }
}
