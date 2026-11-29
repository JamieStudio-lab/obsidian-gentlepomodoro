import { FuzzySuggestModal, Modal, Setting, setIcon } from "obsidian";
import type { App, DropdownComponent, FuzzyMatch, TextComponent } from "obsidian";
import { markDestructive } from "./confirmModal";
import { FACE_LABELS, FOCUS_NOTE_PROMPTS, NOTE_DRAFT_MAX } from "./focusNote";
import {
  FOCUS_NOTE_FACES_LABEL,
  FOCUS_NOTE_TEXT_LABEL,
  FOCUS_NOTE_TITLE,
  isComposing,
  isSaveShortcut,
  saveShortcutText,
} from "./focusNoteCard";
import { NOTE_FACES, type FocusNote, type NoteFace } from "./logLine";
import {
  EXPORT_FOLDER_NOTE,
  EXPORT_FORMATS,
  EXPORT_KINDS,
  EXPORT_RANGES,
  NO_LOG_FILES_YET,
  type ExportForm,
  type ExportFormat,
  type ExportKinds,
  type ExportRange,
} from "./logExport";
import { logger } from "./logger";
import {
  SESSION_KIND_OPTIONS,
  SESSION_NO_TASK_TEXT,
  SESSION_STATUS_OPTIONS,
  SESSION_TASK_CURRENT_TAG,
  SESSION_TASK_DONE_TAG,
  sessionTaskDetail,
  sessionTaskLabel,
  sessionTaskSearchText,
  sessionTaskTitle,
  type SessionForm,
  type SessionKind,
  type SessionStatus,
  type SessionTask,
  type SessionTaskChoice,
} from "./logEditor";

export type { SessionTaskChoice };

export interface SessionFormOptions {
  title: string;
  /** The values the dialog opens with. Never written to: the dialog edits a copy. */
  form: SessionForm;
  submitText: string;
  /** Offer Delete (a logged session). */
  canDelete: boolean;
  /** The tasks to pick from, read when the Task button is pressed, for the
   *  values the form holds then (a copy: its Date decides which finished
   *  tasks are offered). */
  tasks: (form: SessionForm) => Promise<SessionTaskChoice[]>;
  /** Why these values cannot be saved, or null. Checked before the dialog closes. */
  check: (form: SessionForm) => string | null;
  /** One plain line in place of the focus note box, for a focus that can't take a note. */
  noteHint?: string;
  /** "Ends 10:25" for these values, or null to show nothing (logEditor's formEndText). */
  endText?: (form: SessionForm) => string | null;
}

/** The Status row's one rule. */
export const SKIPPED_STATUS_DESC = "A skipped focus doesn't count toward the daily goal.";
/** Under the date, start and minutes: what the minutes count. */
export const ACTIVE_MINUTES_RULE = "Active minutes leave out pauses.";

export type SessionFormAnswer = { action: "save"; form: SessionForm } | { action: "delete" } | null;

/**
 * The session dialog for "Add a session" and "Edit session" (0.6.9, C6;
 * opened from a row of Review sessions since 0.7.3). Resolves with the values on Save, "delete" on Delete — the caller asks
 * before deleting — and null on every other way out, Esc and a click outside
 * included, so the promise always settles.
 */
export function askSessionForm(app: App, options: SessionFormOptions): Promise<SessionFormAnswer> {
  return new Promise((resolve) => {
    new SessionFormModal(app, options, resolve).open();
  });
}

class SessionFormModal extends Modal {
  private answer: SessionFormAnswer = null;
  private readonly form: SessionForm;
  private problemEl: HTMLElement | null = null;
  /** The focus note box and its hint: only a focus has either. */
  private readonly noteParts: HTMLElement[] = [];
  /** The rows only a focus has (syncKind). */
  private taskRow: Setting | null = null;
  private statusRow: Setting | null = null;
  private endEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly options: SessionFormOptions,
    private readonly resolveAnswer: (answer: SessionFormAnswer) => void
  ) {
    super(app);
    this.form = { ...options.form };
  }

  override onOpen(): void {
    const form = this.form;
    // For styles.css's placement of the close ✕ on the title's line.
    this.modalEl.addClass("gp-session-modal");
    this.titleEl.setText(this.options.title);

    new Setting(this.contentEl).setName("Kind").addDropdown((dropdown) => {
      for (const option of SESSION_KIND_OPTIONS) dropdown.addOption(option.value, option.label);
      dropdown.setValue(form.kind).onChange((value) => {
        form.kind = value as SessionKind;
        this.syncKind();
      });
    });
    this.taskRow = new Setting(this.contentEl).setName("Task").addButton((button) => {
      // The name sits in a span of its own: a button is a flex box, and only
      // a box inside it can cut its text with an ellipsis (styles.css). The
      // whole name, as logged, is the hover text; `title`, so the button's
      // accessible name stays the text it shows (DESIGN.md entry 9).
      button.setClass("gp-session-task");
      const name = button.buttonEl.createSpan({ cls: "gp-session-task-name" });
      const show = (task: SessionTask | null) => {
        name.setText(sessionTaskLabel(task));
        button.buttonEl.setAttr("title", sessionTaskTitle(task));
      };
      show(form.task);
      button.onClick(() => {
        void this.options
          .tasks({ ...form })
          // A note that cannot be read leaves the list short, not the dialog stuck.
          .catch((e: unknown) => {
            logger.warn("Could not list the tasks for the session dialog", e);
            return [];
          })
          .then((tasks) => {
            new SessionTaskModal(this.app, tasks, (task) => {
              form.task = task;
              show(task);
            }).open();
          });
      });
    });
    this.taskRow.settingEl.addClass("gp-session-task-row");
    this.buildTimes();
    this.statusRow = new Setting(this.contentEl)
      .setName("Status")
      .setDesc(SKIPPED_STATUS_DESC)
      .addDropdown((dropdown) => {
        for (const option of SESSION_STATUS_OPTIONS) dropdown.addOption(option.value, option.label);
        dropdown.setValue(form.status).onChange((value) => {
          form.status = value as SessionStatus;
        });
      });

    if (form.note !== undefined) this.buildNoteBox(form.note);
    if (this.options.noteHint !== undefined) this.buildNoteHint(this.options.noteHint);
    this.syncKind();

    this.problemEl = this.contentEl.createDiv("gp-setting-note");
    // Delete first, on its own side (styles.css pushes the rest to the right).
    const buttons = new Setting(this.contentEl);
    buttons.settingEl.addClass("gp-session-buttons");
    if (this.options.canDelete) {
      buttons.settingEl.addClass("gp-session-has-delete");
      buttons.addButton((button) => {
        button.setButtonText("Delete").onClick(() => {
          this.answer = { action: "delete" };
          this.close();
        });
        markDestructive(button);
      });
    }
    buttons.addButton((button) =>
      button.setButtonText("Cancel").onClick(() => {
        this.close();
      })
    );
    buttons.addButton((button) =>
      button
        .setButtonText(this.options.submitText)
        .setCta()
        .onClick(() => {
          this.submit();
        })
    );
  }

  /**
   * Date, start and active minutes on one line (a phone stacks them), each
   * with its label above, and the end the values give under them. The date
   * and time boxes are the system's pickers: their values are what the form
   * held as typed text — a date box's value is always YYYY-MM-DD in 0-9, and
   * a time box with no `step` gives HH:MM on a 24-hour clock whatever clock
   * it shows — so logEditor gets the same strings as before. A logged line's
   * seconds are never in the form: a move is the difference between the
   * time the dialog opened with and the time saved (editedLine), so an
   * untouched start is copied as written, seconds and all.
   */
  private buildTimes(): void {
    const form = this.form;
    const row = this.contentEl.createDiv("gp-session-times");
    const field = (label: string, attr: Record<string, string>, value: string) => {
      const wrap = row.createEl("label", { cls: "gp-session-field" });
      wrap.createSpan({ cls: "gp-session-field-label", text: label });
      const input = wrap.createEl("input", { cls: "gp-session-input", attr });
      input.value = value;
      return input;
    };
    const date = field("Date", { type: "date" }, form.date);
    const time = field("Start", { type: "time" }, form.time);
    const minutes = field(
      "Active minutes",
      { type: "text", inputmode: "numeric", autocomplete: "off" },
      form.minutes
    );
    const note = this.contentEl.createDiv("gp-session-times-note");
    const end = note.createSpan({ cls: "gp-session-end", attr: { "aria-live": "polite" } });
    note.createSpan({ cls: "gp-session-rule", text: ACTIVE_MINUTES_RULE });
    this.endEl = end;

    const listen = (input: HTMLElement, set: (value: string) => void) => {
      input.addEventListener("input", () => {
        set((input as HTMLInputElement).value);
        this.syncEnd();
      });
    };
    listen(date, (value) => (form.date = value));
    listen(time, (value) => (form.time = value));
    listen(minutes, (value) => (form.minutes = value));
    this.syncEnd();
  }

  /** "Ends 10:25" from the values as they stand, or nothing (options.endText). */
  private syncEnd(): void {
    let text: string | null = null;
    try {
      text = this.options.endText?.(this.form) ?? null;
    } catch (e: unknown) {
      logger.warn("Could not work out the session's end", e);
    }
    this.endEl?.setText(text ?? "");
  }

  /** A break has no task and no status: those rows, and the note, hide. */
  private syncKind(): void {
    const focus = this.form.kind === "focus";
    this.taskRow?.settingEl.toggleClass("gp-hidden", !focus);
    this.statusRow?.settingEl.toggleClass("gp-hidden", !focus);
    for (const part of this.noteParts) part.toggleClass("gp-hidden", !focus);
  }

  /** The Save button, and Mod+Enter in the note box. */
  private submit(): void {
    // Said in the dialog, which stays open: the values typed are kept.
    const message = this.options.check(this.form);
    this.problemEl?.setText(message ?? "");
    if (message !== null) return;
    this.answer = { action: "save", form: { ...this.form } };
    this.close();
  }

  /**
   * The focus note card's face row and box (focusNoteCard.ts), under its
   * classes so its rules apply. Every change assigns a new `form.note`, so
   * neither the form the dialog was given nor an answer shares an object with
   * a later keystroke. The listeners go with the nodes when the dialog empties.
   */
  private buildNoteBox(opening: FocusNote): void {
    const form = this.form;
    const note = (): FocusNote => form.note ?? opening;
    const box = this.notePart();
    box.createDiv({ cls: "gp-note-title", text: FOCUS_NOTE_TITLE });
    const row = box.createDiv({ cls: "gp-note-form" });
    const faces = row.createDiv({
      cls: "gp-note-faces",
      attr: { role: "group", "aria-label": FOCUS_NOTE_FACES_LABEL },
    });
    const textarea = row.createEl("textarea", {
      cls: "gp-note-text",
      attr: {
        rows: "2",
        maxlength: String(NOTE_DRAFT_MAX),
        "aria-label": FOCUS_NOTE_TEXT_LABEL,
        "aria-keyshortcuts": saveShortcutText().aria,
      },
    });
    textarea.value = opening.text;

    const buttons = new Map<NoteFace, HTMLElement>();
    const paint = () => {
      const pressed = note().face;
      for (const [face, button] of buttons) {
        button.setAttr("aria-pressed", pressed === face ? "true" : "false");
      }
      textarea.setAttr("placeholder", FOCUS_NOTE_PROMPTS[pressed ?? "none"]);
    };
    for (const face of NOTE_FACES) {
      const button = faces.createEl("button", {
        cls: "gp-note-face",
        attr: { type: "button", "data-face": face, "aria-label": FACE_LABELS[face] },
      });
      setIcon(button, face);
      buttons.set(face, button);
      button.addEventListener("click", () => {
        form.note = { face: note().face === face ? null : face, text: note().text };
        paint();
      });
    }
    paint();

    textarea.addEventListener("input", () => {
      form.note = { face: note().face, text: textarea.value };
    });
    // Plain Enter is a new line. The chord never is, a held or a composing one
    // included, but only a fresh press outside an input method saves.
    textarea.addEventListener("keydown", (evt: KeyboardEvent) => {
      if (!isSaveShortcut(evt)) return;
      evt.preventDefault();
      if (!evt.repeat && !isComposing(evt)) this.submit();
    });
  }

  private buildNoteHint(hint: string): void {
    this.notePart().createEl("p", { cls: "gp-note-hint", text: hint });
  }

  /** The card's own wrapper: hidden by `.gp-note.gp-hidden`, as a dialog has no `.gp-root`. */
  private notePart(): HTMLElement {
    const part = this.contentEl.createDiv("gp-note gp-note-in-modal gp-fix-note");
    this.noteParts.push(part);
    return part;
  }

  override onClose(): void {
    this.contentEl.empty();
    this.resolveAnswer(this.answer);
  }
}

/**
 * The dialog's task picker: "No task", then the rows logEditor's
 * sessionTaskChoices gives, in its order. A row is the task's text over its
 * note's name and date, with a "Current" or "Done" tag at the right; typing
 * matches the text and the note's name.
 */
class SessionTaskModal extends FuzzySuggestModal<SessionTaskChoice | null> {
  constructor(
    app: App,
    private readonly tasks: SessionTaskChoice[],
    private readonly choose: (task: SessionTask | null) => void
  ) {
    super(app);
    this.setPlaceholder("Pick a task");
  }

  override getItems(): (SessionTaskChoice | null)[] {
    return [null, ...this.tasks];
  }

  override getItemText(choice: SessionTaskChoice | null): string {
    return sessionTaskSearchText(choice);
  }

  override renderSuggestion(match: FuzzyMatch<SessionTaskChoice | null>, el: HTMLElement): void {
    const choice = match.item;
    el.addClass("gp-session-task-item");
    const text = el.createDiv("gp-session-task-text");
    const title = text.createDiv("gp-session-task-title");
    if (choice === null) {
      title.setText(SESSION_NO_TASK_TEXT);
      return;
    }
    title.setText(choice.label);
    // The whole text, which the row may cut short. `title`, so the row's
    // accessible name stays the text it shows (DESIGN.md entry 9).
    el.setAttr("title", choice.task.name);
    const detail = sessionTaskDetail(choice);
    if (detail !== "") text.createDiv({ cls: "gp-session-task-detail", text: detail });
    if (choice.done) el.addClass("is-done");
    const tag = choice.current
      ? SESSION_TASK_CURRENT_TAG
      : choice.done
        ? SESSION_TASK_DONE_TAG
        : null;
    if (tag !== null) el.createSpan({ cls: "gp-session-task-tag", text: tag });
  }

  override onChooseItem(choice: SessionTaskChoice | null): void {
    this.choose(choice === null ? null : choice.task);
  }
}

export interface ExportFormOptions {
  /** The values the dialog opens with. Never written to: the dialog edits a copy. */
  form: ExportForm;
  /** The From and To a Days choice stands for (exportRangeDates): null for
   *  Choose dates, and for Everything when there is no log file yet. */
  datesFor: (range: ExportRange) => { from: string; to: string } | null;
  /** Why these values cannot be exported, or null. Checked before the dialog closes. */
  check: (form: ExportForm) => string | null;
}

/**
 * The Export sessions dialog (0.7.0). Resolves with the values on Export and
 * null on every other way out, Esc and a click outside included, so the
 * promise always settles.
 */
export function askExportForm(app: App, options: ExportFormOptions): Promise<ExportForm | null> {
  return new Promise((resolve) => {
    new ExportFormModal(app, options, resolve).open();
  });
}

class ExportFormModal extends Modal {
  private answer: ExportForm | null = null;
  private readonly form: ExportForm;

  constructor(
    app: App,
    private readonly options: ExportFormOptions,
    private readonly resolveAnswer: (answer: ExportForm | null) => void
  ) {
    super(app);
    this.form = { ...options.form };
  }

  override onOpen(): void {
    const form = this.form;
    this.modalEl.addClass("gp-session-modal");
    this.titleEl.setText("Export sessions");
    let days: DropdownComponent | null = null;
    let fromText: TextComponent | null = null;
    let toText: TextComponent | null = null;
    let problem: HTMLElement | null = null;

    // From and To always show the dates the Days choice stands for, and stay
    // editable: a date typed there makes it "Choose dates". Setting a box's
    // value from here does not run its change handler, in Obsidian as in a
    // plain input, so the two never loop.
    const typed = () => {
      if (form.range === "custom") return;
      form.range = "custom";
      days?.setValue("custom");
    };
    new Setting(this.contentEl).setName("Days").addDropdown((dropdown) => {
      days = dropdown;
      for (const option of EXPORT_RANGES) dropdown.addOption(option.value, option.label);
      dropdown.setValue(form.range).onChange((value) => {
        form.range = value as ExportRange;
        const dates = this.options.datesFor(form.range);
        if (dates !== null) {
          form.from = dates.from;
          form.to = dates.to;
          fromText?.setValue(dates.from);
          toText?.setValue(dates.to);
        }
        problem?.setText(form.range === "all" && dates === null ? NO_LOG_FILES_YET : "");
      });
    });
    new Setting(this.contentEl)
      .setName("From")
      .setDesc("The first day, like 2026-10-01.")
      .addText((text) => {
        fromText = text;
        text
          .setPlaceholder("2026-10-01")
          .setValue(form.from)
          .onChange((value) => {
            form.from = value;
            typed();
          });
      });
    new Setting(this.contentEl)
      .setName("To")
      .setDesc("The last day, included.")
      .addText((text) => {
        toText = text;
        text
          .setPlaceholder("2026-10-31")
          .setValue(form.to)
          .onChange((value) => {
            form.to = value;
            typed();
          });
      });
    new Setting(this.contentEl).setName("Sessions").addDropdown((dropdown) => {
      for (const option of EXPORT_KINDS) dropdown.addOption(option.value, option.label);
      dropdown.setValue(form.kinds).onChange((value) => {
        form.kinds = value as ExportKinds;
      });
    });
    new Setting(this.contentEl).setName("Format").addDropdown((dropdown) => {
      for (const option of EXPORT_FORMATS) dropdown.addOption(option.value, option.label);
      dropdown.setValue(form.format).onChange((value) => {
        form.format = value as ExportFormat;
      });
    });
    new Setting(this.contentEl)
      .setName("Folder")
      .setDesc(EXPORT_FOLDER_NOTE)
      .addText((text) =>
        text.setValue(form.folder).onChange((value) => {
          form.folder = value;
        })
      );

    const problemEl = this.contentEl.createDiv("gp-setting-note");
    problem = problemEl;
    new Setting(this.contentEl)
      .addButton((button) =>
        button.setButtonText("Cancel").onClick(() => {
          this.close();
        })
      )
      .addButton((button) =>
        button
          .setButtonText("Export")
          .setCta()
          .onClick(() => {
            // Said in the dialog, which stays open: the values typed are kept.
            const message = this.options.check(form);
            problemEl.setText(message ?? "");
            if (message !== null) return;
            this.answer = { ...form };
            this.close();
          })
      );
  }

  override onClose(): void {
    this.contentEl.empty();
    this.resolveAnswer(this.answer);
  }
}
