import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { App } from "obsidian";
// The recording stubs, by path so `tsc` sees them (see tests/settingTab.test.ts).
import {
  FuzzySuggestModal,
  Modal,
  Platform,
  clickEl,
  stubEl,
  type ModalContent,
  type RecordedComponent,
  type StubEl,
} from "../__mocks__/obsidian";
import { FACE_LABELS, FOCUS_NOTE_PROMPTS, NOTE_DRAFT_MAX } from "../focusNote";
import {
  FOCUS_NOTE_FACES_LABEL,
  FOCUS_NOTE_TEXT_LABEL,
  FOCUS_NOTE_TITLE,
  saveShortcutText,
} from "../focusNoteCard";
import moment from "moment";
import {
  ACTIVE_MINUTES_RULE,
  SKIPPED_STATUS_DESC,
  askSessionForm,
  type SessionFormOptions,
  type SessionTaskChoice,
} from "../sessionModals";
import {
  editedLine,
  formFromLine,
  loggedLines,
  type SessionForm,
  type SessionTask,
} from "../logEditor";
import { parseLogLine } from "../logLine";
import type { MomentLike } from "../momentTypes";

/**
 * The session dialog (0.6.9, C6), run on the recording mock: what it hands
 * back, that it stays open on values it cannot save, and that every way out
 * settles. The rules for the values are logEditor's (tests/logEditor.test.ts).
 */

const FORM: SessionForm = {
  kind: "focus",
  task: null,
  date: "2026-10-02",
  time: "09:30",
  minutes: "25",
  status: "finished",
};

function open(set: Partial<SessionFormOptions> = {}) {
  let settled = false;
  const options: SessionFormOptions = {
    title: "Add a session",
    form: { ...FORM },
    submitText: "Add",
    canDelete: false,
    tasks: () => Promise.resolve([]),
    check: (form) => (form.minutes === "0" ? "Not a session." : null),
    ...set,
  };
  const answer = askSessionForm({} as App, options).then((value) => {
    settled = true;
    return value;
  });
  const modal = Modal.opened;
  if (!modal) throw new Error("the dialog did not open");
  const rows = modal.contentEl.settings;
  const field = (name: string): RecordedComponent => {
    const row = rows.find((r) => r.name === name);
    if (!row) throw new Error(`no row ${name}`);
    return row.components[0];
  };
  const button = (text: string): RecordedComponent => {
    const found = rows[rows.length - 1].components.find((c) => c.buttonText === text);
    if (!found) throw new Error(`no button ${text}`);
    return found;
  };
  const problem = () =>
    modal.contentEl.children.find((c) => c.classes.includes("gp-setting-note"))?.text;
  const part = (cls: string): ModalContent => {
    const found = modal.contentEl.children.find((c) => c.classes.includes(cls));
    if (!found) throw new Error(`no ${cls}`);
    return found;
  };
  /** Date, Start and Active minutes: the three boxes on one line. */
  const times = () => part("gp-session-times");
  const inputs = () => times().elements.filter((el) => el.tag === "input");
  const input = (label: "Date" | "Start" | "Active minutes"): StubEl =>
    inputs()[["Date", "Start", "Active minutes"].indexOf(label)];
  /** A value typed or picked: the box's value, then its input event. */
  const type = (label: "Date" | "Start" | "Active minutes", value: string) => {
    const el = input(label);
    el.value = value;
    for (const listener of el.listeners.input ?? []) listener({} as never);
  };
  const end = () => part("gp-session-times-note").children[0].text;
  const row = (name: string) => {
    const found = rows.find((r) => r.name === name);
    if (!found) throw new Error(`no row ${name}`);
    return found;
  };
  /** The Task button's own element: the name's span inside it, and its hover text. */
  const taskButton = (): StubEl => {
    const el = field("Task").el;
    if (!el) throw new Error("the Task button has no element");
    return el;
  };
  const taskName = () => taskButton().children.map((c) => c.text);
  const taskTitle = () => taskButton().getAttribute("title");
  return {
    taskButton,
    taskName,
    taskTitle,
    options,
    answer,
    modal,
    rows,
    field,
    button,
    problem,
    times,
    inputs,
    input,
    type,
    end,
    row,
    settled: () => settled,
  };
}

beforeEach(() => {
  Modal.opened = null;
  FuzzySuggestModal.opened = null;
});

describe("the session dialog", () => {
  it("shows the six values it edits, filled from the form it was given", () => {
    const d = open({ form: { ...FORM, kind: "long-break", status: "cancelled" } });
    expect(d.rows.slice(0, 3).map((r) => r.name)).toEqual(["Kind", "Task", "Status"]);
    expect(d.field("Kind").value).toBe("long-break");
    expect(d.field("Kind").options.map((o) => o.label)).toEqual([
      "Focus",
      "Short break",
      "Long break",
    ]);
    expect(d.taskName()).toEqual(["No task"]);
    expect(d.input("Date").value).toBe("2026-10-02");
    expect(d.input("Start").value).toBe("09:30");
    expect(d.input("Active minutes").value).toBe("25");
    expect(d.field("Status").value).toBe("cancelled");
    expect(d.field("Status").options.map((o) => o.label)).toEqual(["Finished", "Skipped"]);
  });

  it("puts date, start and minutes on one line, each under its own label", () => {
    const d = open();
    const labels = d.times().elements.filter((el) => el.tag === "label");
    expect(labels.map((el) => el.classes)).toEqual([
      ["gp-session-field"],
      ["gp-session-field"],
      ["gp-session-field"],
    ]);
    expect(labels.map((el) => el.children.map((c) => [c.tag, c.classes, c.text]))).toEqual([
      [["span", ["gp-session-field-label"], "Date"]],
      [["span", ["gp-session-field-label"], "Start"]],
      [["span", ["gp-session-field-label"], "Active minutes"]],
    ]);
    // The rule the layout can't say stays, short and muted, under them.
    const note = d.modal.contentEl.children.find((c) =>
      c.classes.includes("gp-session-times-note")
    );
    expect(note?.children.map((c) => [c.classes, c.text])).toEqual([
      [["gp-session-end"], ""],
      [["gp-session-rule"], ACTIVE_MINUTES_RULE],
    ]);
    // No long descriptions on the rows: only Status keeps its one rule.
    expect(d.row("Task").desc).toBe("");
    expect(d.row("Kind").desc).toBe("");
    expect(d.row("Status").desc).toBe(SKIPPED_STATUS_DESC);
    expect(SKIPPED_STATUS_DESC).not.toMatch(/break/i);
  });

  it("picks the date and the start with the system's pickers, and the minutes as text", () => {
    const d = open();
    expect(d.inputs().map((el) => [el.classes, el.attrs.type])).toEqual([
      [["gp-session-input"], "date"],
      [["gp-session-input"], "time"],
      [["gp-session-input"], "text"],
    ]);
    // No step: a time box then gives HH:MM, the form's own format.
    expect(d.input("Start").attrs.step).toBeUndefined();
    expect(d.input("Active minutes").attrs.inputmode).toBe("numeric");
  });

  it("hands back what was typed, and leaves the form it was given alone", async () => {
    const d = open();
    d.field("Kind").change?.("short-break" as never);
    d.type("Date", "2026-10-01");
    d.type("Start", "08:15");
    d.type("Active minutes", "5");
    d.field("Status").change?.("cancelled" as never);
    d.button("Add").click?.();
    await expect(d.answer).resolves.toEqual({
      action: "save",
      form: {
        kind: "short-break",
        task: null,
        date: "2026-10-01",
        time: "08:15",
        minutes: "5",
        status: "cancelled",
      },
    });
    expect(d.options.form).toEqual(FORM);
  });

  it("stays open and says why when the values cannot be saved", async () => {
    const d = open();
    d.type("Active minutes", "0");
    d.button("Add").click?.();
    await Promise.resolve();
    expect(d.settled()).toBe(false);
    expect(d.problem()).toBe("Not a session.");
    // Fixed, it goes through, and the message clears.
    d.type("Active minutes", "30");
    d.button("Add").click?.();
    await expect(d.answer).resolves.toMatchObject({ action: "save", form: { minutes: "30" } });
    expect(d.problem()).toBe("");
  });

  describe("the end time", () => {
    it("says what endText gives for the values as they stand, as they change", () => {
      const seen: SessionForm[] = [];
      const d = open({
        endText: (form) => {
          seen.push({ ...form });
          return form.minutes === "" ? null : `Ends ${form.date} ${form.time} +${form.minutes}`;
        },
      });
      expect(d.end()).toBe("Ends 2026-10-02 09:30 +25");
      d.type("Start", "10:00");
      expect(d.end()).toBe("Ends 2026-10-02 10:00 +25");
      d.type("Date", "2026-10-01");
      expect(d.end()).toBe("Ends 2026-10-01 10:00 +25");
      d.type("Active minutes", "40");
      expect(d.end()).toBe("Ends 2026-10-01 10:00 +40");
      // Nothing to say: nothing shown.
      d.type("Active minutes", "");
      expect(d.end()).toBe("");
      expect(seen.at(-1)).toMatchObject({ date: "2026-10-01", time: "10:00", minutes: "" });
    });

    it("shows nothing without endText, and nothing when it throws", () => {
      expect(open().end()).toBe("");
      const warn = console.warn;
      console.warn = () => undefined;
      try {
        const d = open({
          endText: () => {
            throw new Error("no");
          },
        });
        expect(d.end()).toBe("");
      } finally {
        console.warn = warn;
      }
    });
  });

  describe("a break", () => {
    const hidden = (d: ReturnType<typeof open>, name: string) =>
      d.row(name).settingEl.classes.includes("gp-hidden");

    it("hides Task and Status, and brings them back with what was chosen", async () => {
      const task: SessionTask = { name: "Write docs", path: "Docs.md" };
      const d = open({ form: { ...FORM, task, status: "cancelled" } });
      expect([hidden(d, "Task"), hidden(d, "Status")]).toEqual([false, false]);
      d.field("Kind").change?.("short-break" as never);
      expect([hidden(d, "Task"), hidden(d, "Status")]).toEqual([true, true]);
      expect(hidden(d, "Kind")).toBe(false);
      d.field("Kind").change?.("long-break" as never);
      expect([hidden(d, "Task"), hidden(d, "Status")]).toEqual([true, true]);
      d.field("Kind").change?.("focus" as never);
      expect([hidden(d, "Task"), hidden(d, "Status")]).toEqual([false, false]);
      expect(d.taskName()).toEqual(["Write docs"]);
      d.button("Add").click?.();
      await expect(d.answer).resolves.toMatchObject({ form: { task, status: "cancelled" } });
    });

    it("opens with them hidden, and answers with the values it was given, as before", async () => {
      const task: SessionTask = { name: "Write docs", path: "Docs.md" };
      const d = open({ form: { ...FORM, kind: "short-break", task, status: "cancelled" } });
      expect([hidden(d, "Task"), hidden(d, "Status")]).toEqual([true, true]);
      d.button("Add").click?.();
      // What the save writes for a break is logEditor's, from these, unchanged.
      await expect(d.answer).resolves.toEqual({
        action: "save",
        form: { ...FORM, kind: "short-break", task, status: "cancelled" },
      });
    });
  });

  describe("a logged line's start, through the pickers (Edit session)", () => {
    const toMoment = (ms: number) => moment(ms) as unknown as MomentLike;
    // A start with seconds, as the timer writes it.
    const LINE =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 09:30:17] [End:: 2026-10-02 09:55:17] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]";
    const logged = loggedLines(LINE)[0];
    const initial = formFromLine(logged, toMoment) as SessionForm;
    const save = async (act: (d: ReturnType<typeof open>) => void) => {
      const d = open({ form: initial, submitText: "Save", canDelete: true });
      act(d);
      d.button("Save").click?.();
      const answer = await d.answer;
      if (answer?.action !== "save") throw new Error("not saved");
      const result = editedLine(logged, initial, answer.form, {
        toMoment,
        nowMs: Date.UTC(2026, 11, 1),
        dayStartHour: 0,
        fileDate: "2026-10-02",
      });
      return result.kind === "ok" ? parseLogLine(result.text)?.values.get("Start") : result.kind;
    };

    it("opens on the line's clock time, the seconds not in the box", () => {
      expect(initial.time).toBe("09:30");
      expect(open({ form: initial }).input("Start").value).toBe("09:30");
    });

    it("keeps the start byte for byte, seconds included, when the time is not changed", async () => {
      await expect(save((d) => d.field("Status").change?.("cancelled" as never))).resolves.toBe(
        "2026-10-02 09:30:17"
      );
      // Picked away and back: still no move.
      await expect(
        save((d) => {
          d.type("Start", "09:45");
          d.type("Start", "09:30");
          d.field("Status").change?.("cancelled" as never);
        })
      ).resolves.toBe("2026-10-02 09:30:17");
      await expect(save(() => undefined)).resolves.toBe("unchanged");
    });

    it("moves it by what the picker says, keeping its seconds", async () => {
      await expect(save((d) => d.type("Start", "09:45"))).resolves.toBe("2026-10-02 09:45:17");
      await expect(save((d) => d.type("Date", "2026-10-01"))).resolves.toBe("error");
    });
  });

  it("picks a task from the list, or no task", async () => {
    const task: SessionTask = {
      name: "Write docs #task/develop/docs",
      path: "Docs.md",
      id: "d0c5",
    };
    const choices: SessionTaskChoice[] = [
      { task, label: "Write docs", note: "Docs", date: "", done: false, current: false },
    ];
    const d = open({ tasks: () => Promise.resolve(choices) });
    d.field("Task").click?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const picker = FuzzySuggestModal.opened;
    if (!picker) throw new Error("the picker did not open");
    // Typing matches the task's text and its note's name.
    expect(picker.getItems().map((item) => picker.getItemText(item))).toEqual([
      "No task",
      "Write docs Docs",
    ]);
    picker.onChooseItem(choices[0]);
    // Shown as the picker lists it; the name that is saved keeps its tag (below).
    expect(d.taskName()).toEqual(["Write docs"]);
    expect(d.taskTitle()).toBe("Write docs #task/develop/docs");
    picker.onChooseItem(null);
    expect(d.taskTitle()).toBe("");
    expect(d.taskName()).toEqual(["No task"]);
    picker.onChooseItem(choices[0]);
    d.button("Add").click?.();
    await expect(d.answer).resolves.toMatchObject({ action: "save", form: { task } });
  });

  describe("the task list (0.7.3)", () => {
    const row = (
      label: string,
      set: Partial<SessionTaskChoice> = {},
      task: SessionTask = { name: `${label} #task/x`, path: `${set.note ?? "Inbox"}.md` }
    ): SessionTaskChoice => ({
      task,
      label,
      note: "Inbox",
      date: "",
      done: false,
      current: false,
      ...set,
    });
    type Picker = {
      getItems(): (SessionTaskChoice | null)[];
      getItemText(choice: SessionTaskChoice | null): string;
      renderSuggestion(match: { item: SessionTaskChoice | null; match: unknown }, el: StubEl): void;
      onChooseItem(choice: SessionTaskChoice | null): void;
    };
    const press = async (d: ReturnType<typeof open>): Promise<Picker> => {
      d.field("Task").click?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const picker = FuzzySuggestModal.opened;
      if (!picker) throw new Error("the picker did not open");
      return picker as unknown as Picker;
    };
    /** A row as drawn: its classes, hover text, and each part's tag, class and text. */
    const drawn = (picker: Picker, choice: SessionTaskChoice | null) => {
      const el = stubEl("suggestion-item");
      picker.renderSuggestion({ item: choice, match: { score: 0, matches: [] } }, el);
      const parts = (node: StubEl): unknown[] =>
        node.children.map((c) => [c.tag, c.classes.join(" "), c.text, ...parts(c)]);
      return { classes: el.classes, title: el.attrs.title, parts: parts(el) };
    };

    it("reads the tasks when the button is pressed, for the Date the form holds then", async () => {
      const asked: SessionForm[] = [];
      const d = open({
        tasks: (form) => {
          asked.push(form);
          return Promise.resolve([]);
        },
      });
      // Not as the dialog opens: nothing is read until the list is wanted.
      expect(asked).toEqual([]);
      d.type("Date", "2026-09-24");
      await press(d);
      expect(asked.map((form) => form.date)).toEqual(["2026-09-24"]);
      d.type("Date", "2026-09-25");
      await press(d);
      expect(asked.map((form) => form.date)).toEqual(["2026-09-24", "2026-09-25"]);
      // A copy: the list's reader cannot change the form.
      asked[1].date = "1999-01-01";
      d.button("Add").click?.();
      await expect(d.answer).resolves.toMatchObject({ form: { date: "2026-09-25" } });
    });

    it("lists No task first, then the rows in the order given", async () => {
      const rows = [
        row("Mine", { current: true, done: true }),
        row("Open", { note: "Garden" }),
        row("Ticked", { done: true }),
      ];
      const picker = await press(open({ tasks: () => Promise.resolve(rows) }));
      expect(picker.getItems()).toEqual([null, ...rows]);
      expect(picker.getItems().map((item) => picker.getItemText(item))).toEqual([
        "No task",
        "Mine Inbox",
        "Open Garden",
        "Ticked Inbox",
      ]);
    });

    it("draws a row as the task's text over its note and date", async () => {
      const picker = await press(open());
      const open1 = row("Plant the tulips", { note: "Garden", date: "scheduled 2026-10-12" });
      expect(drawn(picker, open1)).toEqual({
        classes: ["suggestion-item", "gp-session-task-item"],
        // The whole name as it is saved, which the row may cut short. `title`
        // only: an aria-label would replace the text the row shows.
        title: "Plant the tulips #task/x",
        parts: [
          [
            "div",
            "gp-session-task-text",
            "",
            ["div", "gp-session-task-title", "Plant the tulips"],
            ["div", "gp-session-task-detail", "Garden · scheduled 2026-10-12"],
          ],
        ],
      });
    });

    it("tells two tasks of the same text apart by their notes", async () => {
      const picker = await press(open());
      const detail = (choice: SessionTaskChoice) =>
        (drawn(picker, choice).parts[0] as unknown[][])[4]?.[2];
      expect(detail(row("Review draft", { note: "Paper A" }))).toBe("Paper A");
      expect(detail(row("Review draft", { note: "Paper B", date: "due 2026-10-05" }))).toBe(
        "Paper B · due 2026-10-05"
      );
      // No second line at all for a task with no note and no date.
      expect(drawn(picker, row("By hand", { note: "" })).parts).toEqual([
        ["div", "gp-session-task-text", "", ["div", "gp-session-task-title", "By hand"]],
      ]);
    });

    it("tags the session's own task Current and a finished one Done", async () => {
      const picker = await press(open());
      const tag = (choice: SessionTaskChoice) => {
        const { classes, parts } = drawn(picker, choice);
        return [classes.includes("is-done"), ...parts.slice(1)];
      };
      expect(tag(row("Open"))).toEqual([false]);
      expect(tag(row("Ticked", { done: true }))).toEqual([
        true,
        ["span", "gp-session-task-tag", "Done"],
      ]);
      expect(tag(row("Mine", { current: true }))).toEqual([
        false,
        ["span", "gp-session-task-tag", "Current"],
      ]);
      // One tag: that it is the session's own says more than that it is ticked.
      expect(tag(row("Mine, ticked", { current: true, done: true }))).toEqual([
        true,
        ["span", "gp-session-task-tag", "Current"],
      ]);
    });

    it("draws No task as one plain line", async () => {
      const picker = await press(open());
      expect(drawn(picker, null)).toEqual({
        classes: ["suggestion-item", "gp-session-task-item"],
        title: undefined,
        parts: [["div", "gp-session-task-text", "", ["div", "gp-session-task-title", "No task"]]],
      });
    });

    it("saves the picked row's task exactly: name with its tag, path and ID", async () => {
      const own: SessionTask = { name: "As logged #task/old", path: "Gone.md", id: "old001" };
      const other: SessionTask = { name: "Other #task/new", path: "Notes/New.md", id: undefined };
      const rows = [row("As logged", { current: true }, own), row("Other", { done: true }, other)];
      const d = open({ form: { ...FORM, task: own }, tasks: () => Promise.resolve(rows) });
      const picker = await press(d);
      picker.onChooseItem(rows[1]);
      expect(d.taskTitle()).toBe("Other #task/new");
      picker.onChooseItem(rows[0]);
      d.button("Add").click?.();
      const answer = await d.answer;
      expect(answer).toEqual({ action: "save", form: { ...FORM, task: own } });
      // The Current row hands back the line's own task, not a copy re-read from a note.
      expect(answer?.action === "save" && answer.form.task).toBe(own);
    });

    describe("styles.css", () => {
      const css = readFileSync(resolve(__dirname, "../styles.css"), "utf8");
      const rule = (selector: string): string[] => {
        // The last one: the detail line is also named in the rule it shares
        // with the title, which comes first.
        const at = css.lastIndexOf(`\n${selector} {\n`);
        if (at === -1) throw new Error(`no rule ${selector}`);
        const start = css.indexOf("{", at);
        return css
          .slice(start + 1, css.indexOf("}", start))
          .split(";")
          .map((d) => d.trim())
          .filter((d) => d !== "");
      };

      it("lets the text column shrink beside the tag, and cuts both lines with an ellipsis", () => {
        // Over app.css's .suggestion-item, so the row's own class is added to it.
        expect(rule(".suggestion-item.gp-session-task-item")).toContain("display: flex");
        // A flex item's automatic minimum width is its content's: without
        // min-width: 0 a long name widens the row and no ellipsis appears.
        expect(rule(".gp-session-task-text")).toEqual(["flex: 1 1 0", "min-width: 0"]);
        expect(rule(".gp-session-task-title,\n.gp-session-task-detail")).toEqual([
          "overflow: hidden",
          "text-overflow: ellipsis",
          "white-space: nowrap",
        ]);
        expect(rule(".gp-session-task-tag")).toContain("flex: 0 0 auto");
      });

      it("styles the second line and the tag muted, from the tokens", () => {
        expect(rule(".gp-session-task-detail")).toEqual([
          "margin-top: var(--gp-space-1)",
          "color: var(--text-muted)",
          "font-size: var(--gp-text-caption)",
        ]);
        const tag = rule(".gp-session-task-tag");
        expect(tag).toContain("color: var(--text-muted)");
        expect(tag).toContain("font-size: var(--gp-text-micro)");
        expect(tag).toContain("border-radius: var(--gp-radius-pill)");
      });
    });
  });

  describe("a long task name (0.7.3: it made the dialog scroll sideways)", () => {
    const LONG =
      "Field study paper - Example draft - Rework the abstract, the introduction and the findings, then tighten every figure caption #task/research/example";
    const task: SessionTask = { name: LONG, path: "Paper.md" };

    it("puts the name in a box of its own inside the button, for the ellipsis", () => {
      const d = open({ form: { ...FORM, task } });
      expect(d.row("Task").settingEl.classes).toEqual(["gp-session-task-row"]);
      expect(d.taskButton().classes).toEqual(["gp-session-task"]);
      expect(d.taskButton().children.map((c) => [c.tag, c.classes])).toEqual([
        ["span", ["gp-session-task-name"]],
      ]);
      // The text is the span's alone: text of the button's own would sit
      // outside the box that cuts it.
      expect(d.taskButton().text).toBe("");
      expect(d.field("Task").buttonText).toBeUndefined();
    });

    it("shows the name without its tags, and gives the whole logged name on hover", () => {
      const d = open({ form: { ...FORM, task } });
      expect(d.taskName()).toEqual([LONG.replace(" #task/research/example", "")]);
      expect(d.taskTitle()).toBe(LONG);
      // `title` only: an aria-label would replace the name the button shows.
      expect(Object.keys(d.taskButton().attrs)).toEqual(["title"]);
    });

    it("saves the name as it was logged, tag and all, picked or untouched", async () => {
      const d = open({ form: { ...FORM, task } });
      d.button("Add").click?.();
      await expect(d.answer).resolves.toEqual({ action: "save", form: { ...FORM, task } });
    });

    describe("styles.css", () => {
      const css = readFileSync(resolve(__dirname, "../styles.css"), "utf8");
      const rule = (selector: string): string[] => {
        const at = css.indexOf(`\n${selector} {\n`);
        if (at === -1) throw new Error(`no rule ${selector}`);
        const open = css.indexOf("{", at);
        return css
          .slice(open + 1, css.indexOf("}", open))
          .split(";")
          .map((d) => d.trim())
          .filter((d) => d !== "");
      };

      it("lets the control column and the button shrink, and stops the button at the column", () => {
        // app.css: `.setting-item-control { flex: 1 1 auto }` and a flex
        // item's automatic minimum width is its content's, here one unbroken
        // line (`button { white-space: nowrap }`).
        const control = rule(".gp-session-task-row > .setting-item-control");
        expect(control).toContain("min-width: 0");
        expect(control).toContain("flex: 1 1 0");
        const button = rule(
          ".gp-session-task-row > .setting-item-control > button.gp-session-task"
        );
        expect(button).toContain("min-width: 0");
        expect(button).toContain("max-width: 100%");
      });

      it("keeps the Task label at its own width", () => {
        expect(rule(".gp-session-task-row > .setting-item-info")).toEqual(["flex: 0 0 auto"]);
      });

      it("cuts the name on one line with an ellipsis", () => {
        expect(rule(".gp-session-task-name")).toEqual([
          "min-width: 0",
          "overflow: hidden",
          "text-overflow: ellipsis",
          "white-space: nowrap",
        ]);
      });
    });
  });

  it("still opens the picker when the tasks cannot be read", async () => {
    const d = open({ tasks: () => Promise.reject(new Error("note unreadable")) });
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      d.field("Task").click?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      console.warn = warn;
    }
    const picker = FuzzySuggestModal.opened;
    expect(picker?.getItems()).toEqual([null]);
  });

  it("offers Delete to a logged session only, styled destructive, on its own side", async () => {
    const last = (d: ReturnType<typeof open>) => d.rows[d.rows.length - 1];
    const buttons = (d: ReturnType<typeof open>) => last(d).components.map((c) => c.buttonText);
    const added = open();
    expect(buttons(added)).toEqual(["Cancel", "Add"]);
    expect(last(added).settingEl.classes).toEqual(["gp-session-buttons"]);
    const d = open({ canDelete: true, submitText: "Save" });
    // First, so styles.css's margin puts it alone at the left.
    expect(buttons(d)).toEqual(["Delete", "Cancel", "Save"]);
    expect(last(d).settingEl.classes).toEqual(["gp-session-buttons", "gp-session-has-delete"]);
    expect(d.button("Delete").destructive).toBe(true);
    expect(d.button("Save").cta).toBe(true);
    d.button("Delete").click?.();
    await expect(d.answer).resolves.toEqual({ action: "delete" });
  });

  it("settles with nothing on Cancel and on every other way out", async () => {
    const cancelled = open();
    cancelled.button("Cancel").click?.();
    await expect(cancelled.answer).resolves.toBeNull();
    // Esc, the close button, a click outside: Obsidian closes the modal.
    const closed = open();
    closed.modal.close();
    await expect(closed.answer).resolves.toBeNull();
  });
});

describe("the focus note box in the session dialog", () => {
  const box = (d: ReturnType<typeof open>): ModalContent => {
    const found = d.modal.contentEl.children.find((c) => c.classes.includes("gp-fix-note"));
    if (!found) throw new Error("no box");
    return found;
  };
  const parts = (d: ReturnType<typeof open>) =>
    d.modal.contentEl.children.filter((c) => c.classes.includes("gp-fix-note"));
  const inBox = (d: ReturnType<typeof open>, cls: string): StubEl[] =>
    box(d).elements.filter((el) => el.classes.includes(cls));
  const one = (d: ReturnType<typeof open>, cls: string): StubEl => {
    const [el] = inBox(d, cls);
    return el;
  };
  const face = (d: ReturnType<typeof open>, name: string): StubEl => {
    const found = inBox(d, "gp-note-face").find((el) => el.attrs["data-face"] === name);
    if (!found) throw new Error(`no face ${name}`);
    return found;
  };
  const pressed = (d: ReturnType<typeof open>) =>
    inBox(d, "gp-note-face")
      .filter((el) => el.attrs["aria-pressed"] === "true")
      .map((el) => el.attrs["data-face"]);
  const type = (d: ReturnType<typeof open>, text: string) => {
    const area = one(d, "gp-note-text");
    area.value = text;
    for (const listener of area.listeners.input ?? []) listener({} as never);
  };
  /** A keydown on the box; says whether it was prevented. */
  const key = (d: ReturnType<typeof open>, set: Partial<KeyboardEvent>) => {
    let prevented = false;
    const event = {
      key: "Enter",
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      repeat: false,
      isComposing: false,
      preventDefault: () => (prevented = true),
      ...set,
    };
    for (const listener of one(d, "gp-note-text").listeners.keydown ?? []) listener(event as never);
    return prevented;
  };
  const NOTE = { face: null, text: "" };
  const withNote = (note: SessionForm["note"] = NOTE) => ({ form: { ...FORM, note } });

  it("builds the card's own parts, so the card's rules apply", () => {
    const d = open(withNote());
    expect(box(d).classes).toEqual(["gp-note", "gp-note-in-modal", "gp-fix-note"]);
    const title = one(d, "gp-note-title");
    expect(title.tag).toBe("div");
    expect(box(d).paragraphs).toEqual([FOCUS_NOTE_TITLE]);
    expect(FOCUS_NOTE_TITLE).toBe("Focus note");
    expect(one(d, "gp-note-form").tag).toBe("div");
    expect(one(d, "gp-note-faces").attrs).toMatchObject({
      role: "group",
      "aria-label": FOCUS_NOTE_FACES_LABEL,
    });
    expect(inBox(d, "gp-note-face").map((el) => [el.tag, el.icon, el.attrs])).toEqual(
      (["frown", "meh", "smile"] as const).map((name) => [
        "button",
        name,
        {
          type: "button",
          "data-face": name,
          "aria-label": FACE_LABELS[name],
          "aria-pressed": "false",
        },
      ])
    );
    const area = one(d, "gp-note-text");
    expect(area.tag).toBe("textarea");
    expect(area.attrs).toMatchObject({
      "aria-label": FOCUS_NOTE_TEXT_LABEL,
      // The card's two lines, and the chord named as the card names it.
      rows: "2",
      "aria-keyshortcuts": saveShortcutText().aria,
      maxlength: String(NOTE_DRAFT_MAX),
      placeholder: FOCUS_NOTE_PROMPTS.none,
    });
  });

  it("sits after the six rows' values and before the line that says what's wrong", () => {
    const d = open(withNote());
    const kids = d.modal.contentEl.children;
    expect(kids.indexOf(box(d))).toBeLessThan(
      kids.findIndex((c) => c.classes.includes("gp-setting-note"))
    );
  });

  it("opens on the note it was given", () => {
    const d = open(withNote({ face: "meh", text: "stuck on refs" }));
    expect(pressed(d)).toEqual(["meh"]);
    expect(one(d, "gp-note-text").value).toBe("stuck on refs");
    expect(one(d, "gp-note-text").attrs.placeholder).toBe(FOCUS_NOTE_PROMPTS.meh);
  });

  it("has neither a box nor a hint when the form has no note and no hint was given", () => {
    expect(parts(open())).toEqual([]);
  });

  it("toggles a face, and the placeholder follows it", () => {
    const d = open(withNote());
    clickEl(face(d, "smile"));
    expect(pressed(d)).toEqual(["smile"]);
    expect(one(d, "gp-note-text").attrs.placeholder).toBe(FOCUS_NOTE_PROMPTS.smile);
    clickEl(face(d, "frown"));
    expect(pressed(d)).toEqual(["frown"]);
    expect(one(d, "gp-note-text").attrs.placeholder).toBe(FOCUS_NOTE_PROMPTS.frown);
    clickEl(face(d, "frown"));
    expect(pressed(d)).toEqual([]);
    expect(one(d, "gp-note-text").attrs.placeholder).toBe(FOCUS_NOTE_PROMPTS.none);
  });

  it("answers with what the box holds, the face kept when the words change", async () => {
    const d = open(withNote());
    clickEl(face(d, "meh"));
    type(d, "half a thought");
    d.button("Add").click?.();
    await expect(d.answer).resolves.toMatchObject({
      form: { note: { face: "meh", text: "half a thought" } },
    });
  });

  it("keeps the words when the face changes after them", async () => {
    const d = open(withNote());
    type(d, "half a thought");
    clickEl(face(d, "smile"));
    d.button("Add").click?.();
    await expect(d.answer).resolves.toMatchObject({
      form: { note: { face: "smile", text: "half a thought" } },
    });
  });

  it("assigns a new note for each change: nothing shared with what it was given or answered", async () => {
    const given = { face: "meh" as const, text: "as logged" };
    const d = open(withNote(given));
    type(d, "edited");
    clickEl(face(d, "meh"));
    expect(given).toEqual({ face: "meh", text: "as logged" });
    expect(d.options.form.note).toBe(given);
    // A check sees the note of that moment, and keeps it if it wants.
    const seen: SessionForm["note"][] = [];
    let live: SessionForm | null = null;
    const checked = open({
      ...withNote(),
      check: (form) => {
        live = form;
        seen.push(form.note);
        return form.note?.text === "second" ? null : "Not yet.";
      },
    });
    type(checked, "first");
    checked.button("Add").click?.();
    type(checked, "second");
    expect(seen[0]).toEqual({ face: null, text: "first" });
    checked.button("Add").click?.();
    const answer = await checked.answer;
    // The answer is a copy of what the dialog was editing.
    expect(answer).toMatchObject({ form: { note: { text: "second" } } });
    expect(answer && answer.action === "save" ? answer.form : null).not.toBe(live);
  });

  it("stays open with what was typed when the note can't be saved", async () => {
    const d = open({
      ...withNote(),
      check: (form) => (form.note?.text === "too long" ? "Shorten it." : null),
    });
    type(d, "too long");
    d.button("Add").click?.();
    await Promise.resolve();
    expect(d.settled()).toBe(false);
    expect(d.problem()).toBe("Shorten it.");
    expect(one(d, "gp-note-text").value).toBe("too long");
    type(d, "short");
    d.button("Add").click?.();
    await expect(d.answer).resolves.toMatchObject({ form: { note: { text: "short" } } });
  });

  describe("Mod+Enter in the box", () => {
    it("runs the same submit as the Save button, the check included", async () => {
      const d = open({
        ...withNote(),
        check: (form) => (form.note?.text === "no" ? "Not that." : null),
      });
      type(d, "no");
      expect(key(d, { ctrlKey: true })).toBe(true);
      await Promise.resolve();
      expect(d.settled()).toBe(false);
      expect(d.problem()).toBe("Not that.");
      type(d, "yes");
      expect(key(d, { ctrlKey: true })).toBe(true);
      await expect(d.answer).resolves.toMatchObject({
        action: "save",
        form: { note: { text: "yes" } },
      });
      expect(d.problem()).toBe("");
    });

    it("is Cmd on a Mac", async () => {
      Platform.isMacOS = true;
      try {
        const d = open(withNote());
        expect(key(d, { ctrlKey: true })).toBe(false);
        await Promise.resolve();
        expect(d.settled()).toBe(false);
        expect(key(d, { metaKey: true })).toBe(true);
        await expect(d.answer).resolves.toMatchObject({ action: "save" });
      } finally {
        Platform.isMacOS = false;
      }
    });

    it("leaves plain Enter and Shift+Enter to the box as a new line", async () => {
      const d = open(withNote());
      expect(key(d, {})).toBe(false);
      expect(key(d, { shiftKey: true })).toBe(false);
      expect(key(d, { ctrlKey: true, shiftKey: true })).toBe(false);
      expect(key(d, { key: "a", ctrlKey: true })).toBe(false);
      await Promise.resolve();
      expect(d.settled()).toBe(false);
    });

    it.each([
      ["a composing input method", { isComposing: true }],
      ["WebKit's composing Enter", { keyCode: 229 }],
      ["a key held down", { repeat: true }],
    ])("never submits on %s, and still never types a new line", async (_name, set) => {
      let checks = 0;
      const d = open({
        ...withNote(),
        check: () => {
          checks++;
          return null;
        },
      });
      expect(key(d, { ctrlKey: true, ...set })).toBe(true);
      await Promise.resolve();
      expect(d.settled()).toBe(false);
      expect(checks).toBe(0);
    });
  });

  describe("the kind", () => {
    it("hides the box away from focus, and brings it back with what was typed", async () => {
      const d = open(withNote());
      type(d, "half a thought");
      clickEl(face(d, "meh"));
      expect(box(d).classes).not.toContain("gp-hidden");
      d.field("Kind").change?.("short-break" as never);
      expect(box(d).classes).toContain("gp-hidden");
      d.field("Kind").change?.("long-break" as never);
      expect(box(d).classes).toContain("gp-hidden");
      d.field("Kind").change?.("focus" as never);
      expect(box(d).classes).not.toContain("gp-hidden");
      expect(one(d, "gp-note-text").value).toBe("half a thought");
      expect(pressed(d)).toEqual(["meh"]);
      d.button("Add").click?.();
      await expect(d.answer).resolves.toMatchObject({
        form: { kind: "focus", note: { face: "meh", text: "half a thought" } },
      });
    });

    it("opens hidden on a break, and shows once it is made a focus", () => {
      const d = open({ form: { ...FORM, kind: "short-break", note: NOTE } });
      expect(box(d).classes).toContain("gp-hidden");
      d.field("Kind").change?.("focus" as never);
      expect(box(d).classes).not.toContain("gp-hidden");
    });
  });

  describe("the hint", () => {
    it("is one plain line in the card's wrapper, with no box", () => {
      const d = open({ noteHint: "Can't hold a note." });
      const [hint] = parts(d);
      expect(hint.classes).toEqual(["gp-note", "gp-note-in-modal", "gp-fix-note"]);
      expect(hint.elements.map((el) => [el.tag, el.classes])).toEqual([["p", ["gp-note-hint"]]]);
      expect(hint.paragraphs).toEqual(["Can't hold a note."]);
    });

    it("hides away from focus, and comes back", () => {
      const d = open({ noteHint: "Can't hold a note." });
      const [hint] = parts(d);
      d.field("Kind").change?.("short-break" as never);
      expect(hint.classes).toContain("gp-hidden");
      d.field("Kind").change?.("focus" as never);
      expect(hint.classes).not.toContain("gp-hidden");
    });

    it("opens hidden on a break", () => {
      const d = open({ form: { ...FORM, kind: "short-break" }, noteHint: "Can't hold a note." });
      expect(parts(d)[0].classes).toContain("gp-hidden");
    });
  });
});

// "Picking a logged session" (PickSessionModal) went in 0.7.3: Review sessions
// (reviewModal.ts) lists a day's sessions; tests/reviewModal.test.ts holds it.
