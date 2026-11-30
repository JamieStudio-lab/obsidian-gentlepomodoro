import { describe, it, expect, beforeAll, afterAll } from "vitest";
import moment from "moment";
import {
  FORM_DATE_MESSAGE,
  FORM_FUTURE_MESSAGE,
  FORM_MINUTES_MESSAGE,
  FORM_NOTE_LONG_MESSAGE,
  FORM_OTHER_DAY_MESSAGE,
  FORM_TIME_MESSAGE,
  FORM_UNSAFE_MESSAGE,
  MAX_SESSION_MINUTES,
  describeLoggedLine,
  editedLine,
  findLoggedLine,
  formEndText,
  formFromLine,
  insertSessionLine,
  loggedLines,
  newSessionForm,
  noteSlot,
  replaceSessionLine,
  sessionFromForm,
  sessionTaskLabel,
  sessionTaskTitle,
  type LoggedLine,
  type SessionForm,
} from "../logEditor";
import {
  formatLogLine,
  parseFocusTotalSeconds,
  parseLogLine,
  readLogTail,
  readSessionNote,
  setSessionNote,
  type FocusNote,
} from "../logLine";
import {
  DONE_TASK_WINDOW_DAYS,
  doneTaskWindow,
  sessionTaskChoices,
  sessionTaskDetail,
  sessionTaskSearchText,
  type SessionTask as PickedTask,
} from "../logEditor";
import type { TaskItem } from "../types";
import type { MomentLike } from "../momentTypes";
import { offsetAt } from "./logTail";

/**
 * "Add a session" and "Fix a logged session" (0.6.9, C6), the parts that
 * decide what is written: the line, where it goes in the file, and that a
 * line edited meanwhile is never written over. Lines are made up; none is
 * copied from a real log.
 */

const toMoment = (ms: number) => moment(ms) as unknown as MomentLike;
/** A local instant, as a log line writes one. */
const at = (y: number, mo: number, d: number, h: number, mi: number, s = 0) =>
  new Date(y, mo - 1, d, h, mi, s).getTime();
const NOW = at(2026, 10, 2, 18, 0);

const form = (set: Partial<SessionForm> = {}): SessionForm => ({
  kind: "focus",
  task: null,
  date: "2026-10-02",
  time: "09:30",
  minutes: "25",
  status: "finished",
  ...set,
});

/** The Session ID an added session gets here (newSessionId's in the app). */
const ADDED_ID = "sadded0001";
const add = (set: Partial<SessionForm> = {}, nowMs = NOW) =>
  sessionFromForm(form(set), { toMoment, nowMs, newSessionId: () => ADDED_ID });
/** The tail an added session's line ends with (0.7.0): its own ID, "added"
 *  both ways, its length as Planned and the Offset at its start. */
const addedTail = (planned: number, start = new Date(2026, 9, 2, 9, 30)) =>
  ` [Session:: ${ADDED_ID}] [StartedBy:: added] [EndedBy:: added] [Planned:: ${String(planned)}] [Offset:: ${offsetAt(start)}]`;

/** The one line a form writes, or the reason it was refused. */
const lineFor = (set: Partial<SessionForm> = {}, nowMs = NOW): string => {
  const built = add(set, nowMs);
  return built.ok ? formatLogLine(built.session) : `refused: ${built.message}`;
};

const FOCUS_0800 =
  "- 🍅 Focus [Task:: [[Projects/Garden.md|Plant the tulips #task/other/garden]]] [ID:: t9k2xq] [Start:: 2026-10-02 08:00:00] [End:: 2026-10-02 08:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]";
const REST_0825 =
  "- ☕ Rest [Start:: 2026-10-02 08:25:00] [End:: 2026-10-02 08:30:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break]";
const FOCUS_1000 =
  "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 10:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]";
const V1_FOCUS_1100 =
  "- 🍅 Focus | Task:: [[Projects/Course.md|Module 3 #task/class/course]] | ID:: bq7m2w | Start:: 2026-10-02 11:00:00 | End:: 2026-10-02 11:25:00 | Scheduled:: 1500 | Pauses:: [] | Total:: 1500 | Status:: finished";

describe("a new session from the dialog", () => {
  it("starts as one focus of the usual length that has just ended", () => {
    const start = newSessionForm(at(2026, 10, 2, 18, 0, 40), 25, toMoment);
    expect(start).toEqual(form({ time: "17:35" }));
    // Cut to the minute, so the end it implies is never in the future.
    expect(add({ time: "17:35" }, at(2026, 10, 2, 18, 0, 40)).ok).toBe(true);
  });

  it("keeps the usual length inside what the dialog accepts", () => {
    expect(newSessionForm(NOW, 0, toMoment).minutes).toBe("1");
    expect(newSessionForm(NOW, Number.NaN, toMoment).minutes).toBe("25");
    expect(newSessionForm(NOW, 5000, toMoment).minutes).toBe(String(MAX_SESSION_MINUTES));
  });

  it("writes a version 2 line through the writer: Scheduled is the length, Overtime 0", () => {
    expect(
      lineFor({
        task: { name: "Write docs #task/develop/docs", path: "Projects/Docs.md", id: "abc123" },
      })
    ).toBe(
      "- 🍅 Focus [Task:: [[Projects/Docs.md|Write docs #task/develop/docs]]] [ID:: abc123] [Start:: 2026-10-02 09:30:00] [End:: 2026-10-02 09:55:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]" +
        addedTail(1500)
    );
  });

  it("writes no task as the log's own 'No Task', and a skipped focus as cancelled", () => {
    expect(lineFor({ status: "cancelled", minutes: "10" })).toBe(
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 09:30:00] [End:: 2026-10-02 09:40:00] [Scheduled:: 600] [Pauses:: []] [Total:: 600] [Status:: cancelled] [Type:: focus] [Overtime:: 0]" +
        addedTail(600)
    );
  });

  it("writes a break as a Rest line of its kind, with no task", () => {
    const task = { name: "Write docs", path: "Projects/Docs.md" };
    expect(lineFor({ kind: "short-break", minutes: "5", task })).toBe(
      "- ☕ Rest [Start:: 2026-10-02 09:30:00] [End:: 2026-10-02 09:35:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break]" +
        addedTail(300)
    );
    expect(lineFor({ kind: "long-break", minutes: "15" })).toContain("[Type:: long-break]");
  });

  it("gives it nothing only the timer can know: no Cycle, Slept, Dropped or Device (0.7.0)", () => {
    const built = add();
    if (!built.ok) throw new Error(built.message);
    expect(built.session).toMatchObject({
      sessionId: ADDED_ID,
      startedBy: "added",
      endedBy: "added",
      plannedSeconds: 1500,
    });
    for (const key of ["cycle", "sleeps", "droppedSeconds", "device"]) {
      expect(built.session, key).not.toHaveProperty(key);
    }
  });

  it("takes a one-digit hour and spaces around the values", () => {
    expect(lineFor({ time: " 9:05 ", date: " 2026-10-02 " })).toContain(
      "[Start:: 2026-10-02 09:05:00]"
    );
  });

  it.each([
    ["date", { date: "2026-13-01" }, FORM_DATE_MESSAGE],
    ["date", { date: "2026-02-30" }, FORM_DATE_MESSAGE],
    ["date", { date: "2026/10/02" }, FORM_DATE_MESSAGE],
    ["time", { time: "25:00" }, FORM_TIME_MESSAGE],
    ["time", { time: "9.30" }, FORM_TIME_MESSAGE],
    ["time", { time: "09:60" }, FORM_TIME_MESSAGE],
    // Under a minute is not a session (F59): no line for it here either.
    ["minutes", { minutes: "0" }, FORM_MINUTES_MESSAGE],
    ["minutes", { minutes: "1.5" }, FORM_MINUTES_MESSAGE],
    ["minutes", { minutes: "" }, FORM_MINUTES_MESSAGE],
    ["minutes", { minutes: String(MAX_SESSION_MINUTES + 1) }, FORM_MINUTES_MESSAGE],
  ] as const)("refuses a %s it cannot read", (_what, set, message) => {
    expect(lineFor(set)).toBe(`refused: ${message}`);
  });

  it("accepts the shortest and the longest session", () => {
    expect(lineFor({ minutes: "1" })).toContain("[Total:: 60]");
    expect(lineFor({ date: "2026-09-30", minutes: String(MAX_SESSION_MINUTES) })).toContain(
      "[Total:: 86400]"
    );
  });

  it("refuses a session that has not ended yet", () => {
    // 17:40 + 25 minutes is after 18:00; 17:35 + 25 is exactly 18:00.
    expect(lineFor({ time: "17:40" })).toBe(`refused: ${FORM_FUTURE_MESSAGE}`);
    expect(lineFor({ time: "17:35" })).not.toMatch(/^refused/);
  });

  it("names no task 'No task' on the dialog's button, and a task without its tags", () => {
    expect(sessionTaskLabel(null)).toBe("No task");
    expect(sessionTaskLabel({ name: "Write docs #task/develop/docs" })).toBe("Write docs");
    // A name that is only a tag is shown as it is, and a line logged without
    // a task as the log says it (F36).
    expect(sessionTaskLabel({ name: "#task/develop/docs" })).toBe("#task/develop/docs");
    expect(sessionTaskLabel({ name: "No Task" })).toBe("No Task");
  });

  it("gives the whole logged name as the button's hover text, and none for no task", () => {
    expect(sessionTaskTitle(null)).toBe("");
    expect(sessionTaskTitle({ name: "Write docs #task/develop/docs" })).toBe(
      "Write docs #task/develop/docs"
    );
  });
});

describe("where a new line goes in its day's file", () => {
  const NEW_0900 = lineFor({ time: "09:00", minutes: "20" });

  it("starts a new file ending in a line break", () => {
    expect(insertSessionLine("", NEW_0900)).toBe(`${NEW_0900}\n`);
  });

  it("goes after the last session that started no later, every other line kept", () => {
    const file = `# Today\n${FOCUS_0800}\n${REST_0825}\nA note.\n${FOCUS_1000}\n`;
    expect(insertSessionLine(file, NEW_0900)).toBe(
      `# Today\n${FOCUS_0800}\n${REST_0825}\n${NEW_0900}\nA note.\n${FOCUS_1000}\n`
    );
  });

  it("goes before the first session when it is the earliest", () => {
    const early = lineFor({ time: "07:00" });
    const file = `# Today\n${FOCUS_0800}\n${FOCUS_1000}\n`;
    expect(insertSessionLine(file, early)).toBe(
      `# Today\n${early}\n${FOCUS_0800}\n${FOCUS_1000}\n`
    );
  });

  it("goes at the end when it is the latest, before the final line break", () => {
    const late = lineFor({ time: "11:00" });
    expect(insertSessionLine(`${FOCUS_0800}\n${FOCUS_1000}\n`, late)).toBe(
      `${FOCUS_0800}\n${FOCUS_1000}\n${late}\n`
    );
    // A file that ends without one gets one, and no blank line.
    expect(insertSessionLine(`${FOCUS_0800}\n${FOCUS_1000}`, late)).toBe(
      `${FOCUS_0800}\n${FOCUS_1000}\n${late}\n`
    );
  });

  it("goes after a session that started at the same second", () => {
    const same = lineFor({ time: "08:00", minutes: "5" });
    expect(insertSessionLine(`${FOCUS_0800}\n${FOCUS_1000}\n`, same)).toBe(
      `${FOCUS_0800}\n${same}\n${FOCUS_1000}\n`
    );
  });

  it("reads old-format lines' starts too: a file of both kinds sorts as one", () => {
    const file = `${FOCUS_0800}\n${V1_FOCUS_1100}\n`;
    const late = lineFor({ time: "11:30" });
    expect(insertSessionLine(file, NEW_0900)).toBe(
      `${FOCUS_0800}\n${NEW_0900}\n${V1_FOCUS_1100}\n`
    );
    expect(insertSessionLine(file, late)).toBe(`${FOCUS_0800}\n${V1_FOCUS_1100}\n${late}\n`);
  });

  it("keeps a CRLF file CRLF", () => {
    const file = `${FOCUS_0800}\r\n${FOCUS_1000}\r\n`;
    expect(insertSessionLine(file, NEW_0900)).toBe(
      `${FOCUS_0800}\r\n${NEW_0900}\r\n${FOCUS_1000}\r\n`
    );
    const late = lineFor({ time: "11:00" });
    expect(insertSessionLine(`${FOCUS_0800}\r\n`, late)).toBe(`${FOCUS_0800}\r\n${late}\r\n`);
    // The two cases above both splice. A file that does not end in a line
    // break, and one with no session line to place by, are appended to
    // instead — and that path has to read the file's line ending too.
    expect(insertSessionLine(`${FOCUS_0800}\r\n${FOCUS_1000}`, late)).toBe(
      `${FOCUS_0800}\r\n${FOCUS_1000}\r\n${late}\r\n`
    );
    expect(insertSessionLine("# Notes\r\nNothing.\r\n", NEW_0900)).toBe(
      `# Notes\r\nNothing.\r\n${NEW_0900}\r\n`
    );
  });

  it("keeps a byte order mark at the start of the file when it goes first", () => {
    // Left on the old first line, now the second, the mark stops that line
    // being a list item for Obsidian and Dataview.
    const BOM = "\uFEFF";
    expect(insertSessionLine(`${BOM}${FOCUS_1000}\n`, NEW_0900)).toBe(
      `${BOM}${NEW_0900}\n${FOCUS_1000}\n`
    );
    expect(insertSessionLine(`${BOM}${FOCUS_1000}\r\n`, NEW_0900)).toBe(
      `${BOM}${NEW_0900}\r\n${FOCUS_1000}\r\n`
    );
    // Placed after the first line, nothing about the mark changes.
    expect(insertSessionLine(`${BOM}${FOCUS_0800}\n${FOCUS_1000}\n`, NEW_0900)).toBe(
      `${BOM}${FOCUS_0800}\n${NEW_0900}\n${FOCUS_1000}\n`
    );
    const out = insertSessionLine(`${BOM}${FOCUS_1000}\n`, NEW_0900);
    expect(loggedLines(out).map((l) => l.parsed.prefix)).toEqual([`${BOM}- `, "- "]);
  });

  it("goes at the end of a file with no session it can place it by", () => {
    expect(insertSessionLine("# Notes\nNothing yet.", NEW_0900)).toBe(
      `# Notes\nNothing yet.\n${NEW_0900}\n`
    );
  });

  it("adds up to the old total plus the new session", () => {
    const file = `${FOCUS_0800}\n${REST_0825}\n${FOCUS_1000}\n`;
    expect(parseFocusTotalSeconds(insertSessionLine(file, NEW_0900))).toBe(
      parseFocusTotalSeconds(file) + 1200
    );
  });
});

describe("rewriting one line, only as it was read", () => {
  const file = `# Today\r\n${FOCUS_0800}\r\n${REST_0825}\r\n${FOCUS_1000}\r\n`;
  const lines = loggedLines(file);
  const rest = lines[1];

  it("lists the session lines with their place and start", () => {
    expect(lines.map((l) => [l.index, l.text])).toEqual([
      [1, FOCUS_0800],
      [2, REST_0825],
      [3, FOCUS_1000],
    ]);
    expect(rest.start).toBe(at(2026, 10, 2, 8, 25) / 1000);
  });

  it("replaces the line where it was, keeping its line ending", () => {
    expect(replaceSessionLine(file, rest, "NEW")).toBe(
      `# Today\r\n${FOCUS_0800}\r\nNEW\r\n${FOCUS_1000}\r\n`
    );
  });

  it("deletes it, and only it", () => {
    expect(replaceSessionLine(file, rest, null)).toBe(
      `# Today\r\n${FOCUS_0800}\r\n${FOCUS_1000}\r\n`
    );
  });

  it("refuses when the line was changed meanwhile", () => {
    const edited = file.replace("[Total:: 300]", "[Total:: 240]");
    expect(replaceSessionLine(edited, rest, "NEW")).toBeNull();
    expect(replaceSessionLine(edited, rest, null)).toBeNull();
  });

  it("finds it when lines before it came or went", () => {
    const moved = `A line added on top.\r\n${file}`;
    expect(replaceSessionLine(moved, rest, "NEW")).toBe(
      `A line added on top.\r\n# Today\r\n${FOCUS_0800}\r\nNEW\r\n${FOCUS_1000}\r\n`
    );
  });

  it("refuses when it moved and is there twice: it cannot tell which was meant", () => {
    const twice = `A line added on top.\r\n${file}${REST_0825}\r\n`;
    expect(replaceSessionLine(twice, rest, "NEW")).toBeNull();
  });
});

describe("a logged line in the dialog", () => {
  const line = (text: string): LoggedLine => {
    const found = loggedLines(text)[0];
    if (!found) throw new Error("no session line");
    return found;
  };

  it("fills the dialog from a focus line", () => {
    expect(formFromLine(line(FOCUS_0800), toMoment)).toEqual(
      form({
        task: {
          name: "Plant the tulips #task/other/garden",
          path: "Projects/Garden.md",
          id: "t9k2xq",
        },
        time: "08:00",
      })
    );
  });

  it("fills the dialog from a break, a skipped focus and a rounded length", () => {
    expect(formFromLine(line(REST_0825), toMoment)).toMatchObject({
      kind: "short-break",
      task: null,
      minutes: "5",
    });
    const skipped = FOCUS_1000.replace("finished", "cancelled").replace(
      "[Total:: 1500]",
      "[Total:: 1530]"
    );
    expect(formFromLine(line(skipped), toMoment)).toMatchObject({
      status: "cancelled",
      minutes: "26",
      task: { name: "No Task" },
    });
  });

  it("cannot fill it from a line whose start does not read", () => {
    const bad = FOCUS_1000.replace("2026-10-02 10:00:00", "today at ten");
    expect(formFromLine(line(bad), toMoment)).toBeNull();
  });

  it("describes each line in the day's list", () => {
    expect(describeLoggedLine(line(FOCUS_0800))).toBe(
      "08:00 · Focus · 25m · Plant the tulips #task/other/garden"
    );
    expect(describeLoggedLine(line(REST_0825))).toBe("08:25 · Short break · 5m");
    expect(describeLoggedLine(line(FOCUS_1000.replace("finished", "cancelled")))).toBe(
      "10:00 · Focus · 25m · skipped · No Task"
    );
    // Written before Type: it does not say which break.
    expect(
      describeLoggedLine(
        line(
          "- ☕ Rest | Start:: 2025-12-23 15:00:00 | End:: 2025-12-23 15:15:00 | Scheduled:: 900 | Total:: 900"
        )
      )
    ).toBe("15:00 · Break · 15m");
  });
});

describe("a logged line, edited", () => {
  // A focus with a pause, and a Total someone corrected by hand: 1700 where
  // the span less the pause is 1500.
  const PAUSED =
    '- 🍅 Focus [Task:: [[Projects/Garden.md|Plant the tulips #task/other/garden]]] [ID:: t9k2xq] [Start:: 2026-10-02 08:00:17] [End:: 2026-10-02 08:31:17] [Scheduled:: 1500] [Pauses:: ["2026-10-02 08:10:00 - 2026-10-02 08:16:00"]] [Total:: 1700] [Status:: finished] [Type:: focus] [Overtime:: 0]';
  const edit = (text: string, set: Partial<SessionForm>, extra: { dayStartHour?: number } = {}) => {
    const line = loggedLines(text)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    return editedLine(
      line,
      initial,
      { ...initial, ...set },
      { toMoment, nowMs: NOW, dayStartHour: extra.dayStartHour ?? 0, fileDate: "2026-10-02" }
    );
  };
  const textOf = (result: ReturnType<typeof edit>) =>
    result.kind === "ok" ? result.text : result.kind;

  it("changes nothing when nothing was changed", () => {
    expect(edit(PAUSED, {})).toEqual({ kind: "unchanged" });
    expect(edit(V1_FOCUS_1100, {})).toEqual({ kind: "unchanged" });
  });

  it("changes the task alone: every time field keeps its exact text", () => {
    expect(
      textOf(edit(PAUSED, { task: { name: "Weed #task/other/garden", path: "Projects/Weed.md" } }))
    ).toBe(
      '- 🍅 Focus [Task:: [[Projects/Weed.md|Weed #task/other/garden]]] [Start:: 2026-10-02 08:00:17] [End:: 2026-10-02 08:31:17] [Scheduled:: 1500] [Pauses:: ["2026-10-02 08:10:00 - 2026-10-02 08:16:00"]] [Total:: 1700] [Status:: finished] [Type:: focus] [Overtime:: 0]'
    );
  });

  it("writes the new task's own ID: the old task's never stays beside the new link", () => {
    const weed = { name: "Weed #task/other/garden", path: "Projects/Weed.md", id: "w33d01" };
    expect(textOf(edit(PAUSED, { task: weed }))).toBe(
      '- 🍅 Focus [Task:: [[Projects/Weed.md|Weed #task/other/garden]]] [ID:: w33d01] [Start:: 2026-10-02 08:00:17] [End:: 2026-10-02 08:31:17] [Scheduled:: 1500] [Pauses:: ["2026-10-02 08:10:00 - 2026-10-02 08:16:00"]] [Total:: 1700] [Status:: finished] [Type:: focus] [Overtime:: 0]'
    );
    // A line that had no task, so no ID, gains the new one in its place.
    expect(textOf(edit(FOCUS_1000, { task: weed }))).toBe(
      FOCUS_1000.replace(
        "[Task:: No Task]",
        "[Task:: [[Projects/Weed.md|Weed #task/other/garden]]] [ID:: w33d01]"
      )
    );
  });

  it("changes the status alone, and brings an old-format line to version 2 with nothing added", () => {
    expect(textOf(edit(V1_FOCUS_1100, { status: "cancelled" }))).toBe(
      "- 🍅 Focus [Task:: [[Projects/Course.md|Module 3 #task/class/course]]] [ID:: bq7m2w] [Start:: 2026-10-02 11:00:00] [End:: 2026-10-02 11:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: cancelled]"
    );
  });

  it("moves the whole session when the start moves, pauses too, its length untouched", () => {
    expect(textOf(edit(PAUSED, { time: "08:30" }))).toBe(
      '- 🍅 Focus [Task:: [[Projects/Garden.md|Plant the tulips #task/other/garden]]] [ID:: t9k2xq] [Start:: 2026-10-02 08:30:17] [End:: 2026-10-02 09:01:17] [Scheduled:: 1500] [Pauses:: ["2026-10-02 08:40:00 - 2026-10-02 08:46:00"]] [Total:: 1700] [Status:: finished] [Type:: focus] [Overtime:: 0]'
    );
  });

  it("trims a forgotten timer: the new length from its start, no pauses, Overtime past the plan", () => {
    const overnight =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-01 23:00:00] [End:: 2026-10-02 09:00:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 36000] [Status:: finished] [Type:: focus] [Overtime:: 34500]";
    const line = loggedLines(overnight)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const result = editedLine(
      line,
      initial,
      { ...initial, minutes: "40" },
      { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2026-10-01" }
    );
    expect(textOf(result)).toBe(
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-01 23:00:00] [End:: 2026-10-01 23:40:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 2400] [Status:: finished] [Type:: focus] [Overtime:: 900]"
    );
  });

  it("drops the pauses of a session whose length changed, so the line still balances", () => {
    expect(textOf(edit(PAUSED, { minutes: "20" }))).toBe(
      "- 🍅 Focus [Task:: [[Projects/Garden.md|Plant the tulips #task/other/garden]]] [ID:: t9k2xq] [Start:: 2026-10-02 08:00:17] [End:: 2026-10-02 08:20:17] [Scheduled:: 1500] [Pauses:: []] [Total:: 1200] [Status:: finished] [Type:: focus] [Overtime:: 0]"
    );
  });

  it("adds no Overtime to a line written before it existed, even when the length changes", () => {
    expect(textOf(edit(V1_FOCUS_1100, { minutes: "40" }))).not.toContain("Overtime");
  });

  it("refuses a move into another day's log", () => {
    expect(edit(FOCUS_0800, { date: "2026-10-01" })).toEqual({
      kind: "error",
      message: FORM_OTHER_DAY_MESSAGE,
    });
  });

  it("counts days as 'Day starts at' does: 01:30 with a 4:00 start is the day before", () => {
    const late =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-01 23:00:00] [End:: 2026-10-01 23:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]";
    const line = loggedLines(late)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const moved = { ...initial, date: "2026-10-02", time: "01:30" };
    const context = { toMoment, nowMs: NOW, fileDate: "2026-10-01" };
    expect(editedLine(line, initial, moved, { ...context, dayStartHour: 4 }).kind).toBe("ok");
    expect(editedLine(line, initial, moved, { ...context, dayStartHour: 0 })).toEqual({
      kind: "error",
      message: FORM_OTHER_DAY_MESSAGE,
    });
  });

  it("lets a session be trimmed in a file named by calendar date, when it stays on its day", () => {
    // Before 0.6.9 every file was named by the calendar date its sessions
    // started on, so with a 4:00 day start a 01:30 session sits in the file
    // of the day after the day it counts for. Trimming or moving it within
    // that day is not a move to another day's log.
    const forgotten =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-09-02 01:30:00] [End:: 2026-09-02 09:30:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 28800] [Status:: finished] [Type:: focus]";
    const line = loggedLines(forgotten)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const context = { toMoment, nowMs: NOW, dayStartHour: 4, fileDate: "2026-09-02" };
    const result = (set: Partial<SessionForm>) =>
      editedLine(line, initial, { ...initial, ...set }, context);
    expect(textOf(result({ minutes: "25" }))).toBe(
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-09-02 01:30:00] [End:: 2026-09-02 01:55:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus]"
    );
    // Still 2026-09-01 as the day start counts it, or the file's own day.
    expect(result({ time: "02:00" }).kind).toBe("ok");
    expect(result({ date: "2026-09-01", time: "23:00" }).kind).toBe("ok");
    expect(result({ time: "05:00", minutes: "25" }).kind).toBe("ok");
    // A real move is still refused.
    for (const set of [
      { date: "2026-09-03", time: "10:00" },
      { date: "2026-08-31", time: "10:00" },
    ]) {
      expect(result(set)).toEqual({ kind: "error", message: FORM_OTHER_DAY_MESSAGE });
    }
  });

  it("lets a session be trimmed after 'Day starts at' changed under it", () => {
    // Written with a 4:00 start into 2026-10-01's file; the setting is now midnight.
    const early =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 01:30:00] [End:: 2026-10-02 03:30:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 7200] [Status:: finished] [Type:: focus] [Overtime:: 5700]";
    const line = loggedLines(early)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const context = { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2026-10-01" };
    expect(editedLine(line, initial, { ...initial, minutes: "25" }, context).kind).toBe("ok");
  });

  it.each([
    ["20 s, shown as 0 minutes", 20],
    ["27 h, more than the dialog takes", 97200],
  ])("edits the task or status of a line of %s, its Total kept exact", (_name, total) => {
    const start = at(2026, 9, 30, 8, 0) / 1000;
    const stamp = (seconds: number) =>
      moment(seconds * 1000)
        .locale("en")
        .format("YYYY-MM-DD HH:mm:ss");
    const text = `- 🍅 Focus [Task:: No Task] [Start:: ${stamp(start)}] [End:: ${stamp(start + total)}] [Scheduled:: 1500] [Pauses:: []] [Total:: ${String(total)}] [Status:: finished] [Type:: focus] [Overtime:: 0]`;
    const line = loggedLines(text)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const context = { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2026-09-30" };
    const status = editedLine(line, initial, { ...initial, status: "cancelled" }, context);
    expect(textOf(status)).toBe(text.replace("finished", "cancelled"));
    const task = editedLine(
      line,
      initial,
      { ...initial, task: { name: "Weed", path: "Projects/Weed.md" } },
      context
    );
    expect(textOf(task)).toBe(
      text.replace("[Task:: No Task]", "[Task:: [[Projects/Weed.md|Weed]]]")
    );
    expect(parseLogLine(textOf(task))?.values.get("Total")).toBe(String(total));
    // A length typed into the box is checked as always.
    expect(editedLine(line, initial, { ...initial, minutes: "1441" }, context)).toEqual({
      kind: "error",
      message: FORM_MINUTES_MESSAGE,
    });
    expect(textOf(editedLine(line, initial, { ...initial, minutes: "5" }, context))).toContain(
      "[Total:: 300]"
    );
  });

  it("does not take the same minutes written another way for a new length", () => {
    // 1530 s shows as 26; "026" is no reason to drop the pauses or round Total.
    const odd = PAUSED.replace("[Total:: 1700]", "[Total:: 1530]");
    expect(formFromLine(loggedLines(odd)[0], toMoment)?.minutes).toBe("26");
    expect(edit(odd, { minutes: "026" })).toEqual({ kind: "unchanged" });
    expect(textOf(edit(odd, { minutes: "026", status: "cancelled" }))).toBe(
      odd.replace("finished", "cancelled")
    );
  });

  it("refuses an edit that would end in the future", () => {
    expect(edit(FOCUS_0800, { time: "17:50" })).toEqual({
      kind: "error",
      message: FORM_FUTURE_MESSAGE,
    });
  });

  it("refuses values it cannot read, as the new-session dialog does", () => {
    expect(edit(FOCUS_0800, { minutes: "0" })).toEqual({
      kind: "error",
      message: FORM_MINUTES_MESSAGE,
    });
  });

  it("turns a focus into a break: the task, its ID, pauses, status and Overtime go", () => {
    expect(textOf(edit(PAUSED, { kind: "short-break" }))).toBe(
      "- ☕ Rest [Start:: 2026-10-02 08:00:17] [End:: 2026-10-02 08:31:17] [Scheduled:: 1500] [Total:: 1700] [Type:: short-break]"
    );
  });

  it("turns a break into a focus with nothing it never had: no pauses, no Overtime", () => {
    expect(
      textOf(edit(REST_0825, { kind: "focus", task: { name: "Write docs", path: "Docs.md" } }))
    ).toBe(
      "- 🍅 Focus [Task:: [[Docs.md|Write docs]]] [Start:: 2026-10-02 08:25:00] [End:: 2026-10-02 08:30:00] [Scheduled:: 300] [Total:: 300] [Status:: finished] [Type:: focus]"
    );
  });

  it("keeps a field it does not know, and text after the fields", () => {
    const extra = `${FOCUS_1000} [Mood:: calm] ^s1000`;
    expect(textOf(edit(extra, { status: "cancelled" }))).toBe(
      `${FOCUS_1000.replace("finished", "cancelled")} [Mood:: calm] ^s1000`
    );
  });

  it("keeps a block ID at the end of an old-format line it rewrites", () => {
    // An old line's last field runs to the end of the line; the ID is not
    // part of it, and inside `[Status:: …]` no link to it would resolve.
    expect(textOf(edit(`${V1_FOCUS_1100} ^c1100`, { status: "cancelled" }))).toBe(
      "- 🍅 Focus [Task:: [[Projects/Course.md|Module 3 #task/class/course]]] [ID:: bq7m2w] [Start:: 2026-10-02 11:00:00] [End:: 2026-10-02 11:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: cancelled] ^c1100"
    );
  });

  it("drops the checkbox the oldest lines carried, as the converter does", () => {
    const boxed =
      "- [x] 🍅 Focus | Task:: Sort the seeds | Start:: 2025-12-22 12:00:00 | End:: 2025-12-22 12:25:00 | Scheduled:: 1500 | Pauses:: [] | Total:: 1500 | Status:: finished";
    const line = loggedLines(boxed)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const result = editedLine(
      line,
      initial,
      { ...initial, status: "cancelled" },
      { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2025-12-22" }
    );
    expect(textOf(result)).toBe(
      "- 🍅 Focus [Task:: Sort the seeds] [Start:: 2025-12-22 12:00:00] [End:: 2025-12-22 12:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: cancelled]"
    );
  });

  it("refuses a line that would not read back the same", () => {
    // A `]` in an old-format name closes a version 2 field early.
    const odd =
      "- 🍅 Focus | Task:: Fix [the] bug] | Start:: 2026-10-02 11:00:00 | End:: 2026-10-02 11:25:00 | Scheduled:: 1500 | Pauses:: [] | Total:: 1500 | Status:: finished";
    expect(parseLogLine(odd)?.format).toBe("v1");
    expect(edit(odd, { status: "cancelled" })).toEqual({
      kind: "error",
      message: FORM_UNSAFE_MESSAGE,
    });
  });

  it("adds no field the line never had: a hand-written line without Scheduled stays without", () => {
    const bare = FOCUS_1000.replace(" [Scheduled:: 1500]", "");
    expect(textOf(edit(bare, { status: "cancelled" }))).toBe(bare.replace("finished", "cancelled"));
  });

  it("keeps dates written in other digits as they are when the timing does not change", () => {
    // Convert old log lines is what writes them with 0-9 (F14); an edit of
    // the task or status leaves every time field's text alone.
    const arabic = FOCUS_1000.replace(
      /2026-10-02 10:(\d\d):00/g,
      (_m, mm: string) => `٢٠٢٦-١٠-٠٢ ١٠:${mm === "00" ? "٠٠" : "٢٥"}:٠٠`
    );
    expect(arabic).toContain("[Start:: ٢٠٢٦-١٠-٠٢ ١٠:٠٠:٠٠]");
    expect(textOf(edit(arabic, { status: "cancelled" }))).toBe(
      arabic.replace("finished", "cancelled")
    );
  });

  it("will not move a session whose end cannot be read", () => {
    const noEnd = FOCUS_0800.replace("2026-10-02 08:25:00", "soon");
    expect(edit(noEnd, { time: "08:30" })).toEqual({ kind: "error", message: FORM_UNSAFE_MESSAGE });
    // Its task can still change: its timing is copied as written.
    expect(textOf(edit(noEnd, { task: null }))).toContain("[End:: soon]");
  });

  it("writes lines that read back as the same session", () => {
    for (const set of [{ time: "08:30" }, { minutes: "20" }, { status: "cancelled" as const }]) {
      const text = textOf(edit(PAUSED, set));
      const parsed = parseLogLine(text);
      expect(parsed?.format, JSON.stringify(set)).toBe("v2");
      expect(parsed?.rest).toBe("");
    }
  });
});

describe("a 0.7.0 line, fixed: its tail (choice 4)", () => {
  // Made up. A Stop in overtime after one +5 — Scheduled 1500, Planned 1800,
  // Overtime 180 past the plan — with a sleep inside its pause, and a device.
  const STOPPED =
    '- 🍅 Focus [Task:: [[Projects/Writing.md|Draft intro #task/research/paper]]] [ID:: abc123] [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 11:13:00] [Scheduled:: 1500] [Pauses:: ["2026-10-02 10:10:00 - 2026-10-02 10:50:00"]] [Total:: 1980] [Status:: finished] [Type:: focus] [Overtime:: 180] [Session:: sd4f6g8j2k] [StartedBy:: auto] [EndedBy:: stop] [Planned:: 1800] [Cycle:: 3] [Offset:: -240] [Slept:: 2100] [Device:: Work laptop]';
  // An End at planned end, the seven hours past it left out.
  const PLANNED =
    "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 07:00:00] [End:: 2026-10-02 07:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0] [Session:: sh2k4m6n8p] [StartedBy:: start] [EndedBy:: planned-end] [Planned:: 1500] [Cycle:: 1] [Offset:: -240] [Dropped:: 23700]";

  const edit = (text: string, set: Partial<SessionForm>) => {
    const line = loggedLines(text)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const result = editedLine(
      line,
      initial,
      { ...initial, ...set },
      { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2026-10-02" }
    );
    if (result.kind !== "ok") throw new Error(result.kind);
    return result.text;
  };
  /** The tail after the ten fields, as [key, value] pairs, in line order. */
  const tailOf = (text: string) => {
    const fields = parseLogLine(text)?.fields ?? [];
    const at = fields.findIndex((f) => f.key === "Session");
    return at === -1 ? [] : fields.slice(at).map((f) => [f.key, f.value]);
  };
  const without = (text: string, ...keys: string[]) =>
    tailOf(text).filter(([key]) => !keys.includes(key));

  it("keeps the tail byte for byte, each field once, when only the task changes", () => {
    const fixed = edit(STOPPED, { task: { name: "Outline", path: "Projects/Writing.md" } });
    expect(fixed).toBe(
      STOPPED.replace(
        "[Task:: [[Projects/Writing.md|Draft intro #task/research/paper]]] [ID:: abc123]",
        "[Task:: [[Projects/Writing.md|Outline]]]"
      )
    );
    const keys = (parseLogLine(fixed)?.fields ?? []).map((f) => f.key);
    expect(keys.length).toBe(new Set(keys).size);
  });

  it("drops Cycle when a focus is made skipped: only a counted focus has a place", () => {
    const skipped = edit(STOPPED, { status: "cancelled" });
    expect(skipped).toBe(
      STOPPED.replace("[Status:: finished]", "[Status:: cancelled]").replace(" [Cycle:: 3]", "")
    );
    // Made finished again, it gets none back: nothing is added.
    expect(edit(skipped, { status: "finished" })).toBe(STOPPED.replace(" [Cycle:: 3]", ""));
  });

  it("drops Cycle when a focus is made a break, and keeps the rest of the tail", () => {
    const rest = edit(PLANNED, { kind: "short-break" });
    expect(rest).toBe(
      "- ☕ Rest [Start:: 2026-10-02 07:00:00] [End:: 2026-10-02 07:25:00] [Scheduled:: 1500] [Total:: 1500] [Type:: short-break] [Session:: sh2k4m6n8p] [StartedBy:: start] [EndedBy:: planned-end] [Planned:: 1500] [Offset:: -240] [Dropped:: 23700]"
    );
  });

  it("counts new minutes' Overtime past Planned, not Scheduled, and drops Slept with the pauses", () => {
    const longer = edit(STOPPED, { minutes: "40" });
    const parsed = parseLogLine(longer);
    expect(parsed?.values.get("Pauses")).toBe("[]");
    expect(parsed?.values.get("Total")).toBe("2400");
    // 2400 − Planned 1800; past Scheduled it would read 900.
    expect(parsed?.values.get("Overtime")).toBe("600");
    expect(tailOf(longer)).toEqual(without(STOPPED, "Slept", "Dropped"));
    expect(parsed?.values.has("Slept")).toBe(false);
    // And Dropped, which was time past a plan the line no longer runs to.
    const shorter = edit(PLANNED, { minutes: "30" });
    expect(parseLogLine(shorter)?.values.get("Overtime")).toBe("300");
    expect(tailOf(shorter)).toEqual(without(PLANNED, "Dropped"));
  });

  it.each(["1800.5", "1800 s", "18e2", "", "abc"])(
    "reads a Planned of %j as the read API does: unknown, so Overtime is past Scheduled",
    (planned) => {
      // Not a whole number of seconds: readLogTail — the API, Check log,
      // Export — calls it unknown, and so does Fix.
      const odd = STOPPED.replace("[Planned:: 1800]", `[Planned:: ${planned}]`);
      expect(readLogTail(parseLogLine(odd)!)?.planned).toBeNull();
      expect(parseLogLine(edit(odd, { minutes: "40" }))?.values.get("Overtime")).toBe("900");
    }
  );

  it("drops Slept and Dropped when the start moves, and keeps Offset as written", () => {
    const moved = edit(STOPPED, { time: "10:30" });
    expect(parseLogLine(moved)?.values.get("Pauses")).toBe(
      '["2026-10-02 10:40:00 - 2026-10-02 11:20:00"]'
    );
    expect(tailOf(moved)).toEqual(without(STOPPED, "Slept"));
    expect(tailOf(edit(PLANNED, { time: "07:30" }))).toEqual(without(PLANNED, "Dropped"));
  });

  it("adds no tail to a line that has none, and counts its Overtime past Scheduled", () => {
    const old = STOPPED.slice(0, STOPPED.indexOf(" [Session::"));
    const fixed = edit(old, { minutes: "40" });
    expect(tailOf(fixed)).toEqual([]);
    expect(parseLogLine(fixed)?.values.get("Overtime")).toBe("900");
    expect(edit(old, { status: "cancelled" })).toBe(
      old.replace("[Status:: finished]", "[Status:: cancelled]")
    );
  });

  it("drops nothing from a line without Session, whatever fields it was given by hand", () => {
    const handmade = `${FOCUS_1000} [Slept:: 60] [Cycle:: 2]`;
    expect(tailOf(handmade)).toEqual([]);
    expect(edit(handmade, { status: "cancelled", minutes: "20" })).toMatch(
      /\[Overtime:: 0\] \[Slept:: 60\] \[Cycle:: 2\]$/
    );
  });
});

describe("a 0.7.1 line, fixed: its focus note", () => {
  // Made up: a Stop with a focus note on it, as setSessionNote leaves one —
  // the last field, after Device.
  const NOTE = "meh · stuck on (refs) / then ＃idea, 50% done";
  const NOTED = `- 🍅 Focus [Task:: [[Projects/Writing.md|Draft intro]]] [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 10:30:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1800] [Status:: finished] [Type:: focus] [Overtime:: 300] [Session:: sd4f6g8j2k] [StartedBy:: start] [EndedBy:: stop] [Planned:: 1500] [Cycle:: 3] [Offset:: -240] [Device:: Work laptop] [Note:: ${NOTE}]`;

  const edit = (text: string, set: Partial<SessionForm>) => {
    const line = loggedLines(text)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    const result = editedLine(
      line,
      initial,
      { ...initial, ...set },
      { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2026-10-02" }
    );
    if (result.kind !== "ok") throw new Error(result.kind);
    return result.text;
  };
  const lastField = (text: string) => parseLogLine(text)?.fields.slice(-1)[0];

  it.each([
    ["the task", { task: { name: "Outline", path: "Projects/Writing.md" } }],
    ["the start", { time: "10:20" }],
    ["the length", { minutes: "40" }],
    ["skipped", { status: "cancelled" as const }],
  ])("keeps it as written, still last, when %s changes", (_what, set) => {
    const fixed = edit(NOTED, set);
    expect(fixed).not.toBe(NOTED);
    expect(lastField(fixed)).toMatchObject({ key: "Note", value: NOTE });
    expect(fixed.endsWith(` [Note:: ${NOTE}]`)).toBe(true);
    expect(fixed.match(/\[Note::/g)).toHaveLength(1);
  });

  it("drops it, with Cycle, when the focus is made a break: a rest line never carries one", () => {
    const rest = edit(NOTED, { kind: "short-break" });
    expect(rest).toBe(
      "- ☕ Rest [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 10:30:00] [Scheduled:: 1500] [Total:: 1800] [Type:: short-break] [Session:: sd4f6g8j2k] [StartedBy:: start] [EndedBy:: stop] [Planned:: 1500] [Offset:: -240] [Device:: Work laptop]"
    );
    // Made a focus again, it gets none back: Fix never adds a field.
    expect(edit(rest, { kind: "focus" })).not.toContain("Note::");
  });

  it("gives none to an added session", () => {
    expect(lineFor()).not.toContain("Note::");
    expect(lineFor({ kind: "short-break", minutes: "5" })).not.toContain("Note::");
  });
});

describe("the focus note's place on a file's lines (noteSlot)", () => {
  const ID = "sd4f6g8j2k";
  const focusAt = (time: string, tail = "") =>
    `- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 ${time}:00] [End:: 2026-10-02 ${time}:30] [Scheduled:: 1500] [Pauses:: []] [Total:: 30] [Status:: finished] [Type:: focus] [Overtime:: 0]${tail}`;
  const restAt = (time: string, tail = "") =>
    `- ☕ Rest [Start:: 2026-10-02 ${time}:00] [End:: 2026-10-02 ${time}:30] [Scheduled:: 300] [Total:: 30] [Type:: short-break]${tail}`;
  const v1At = (time: string, tail = "") =>
    `- 🍅 Focus | Task:: No Task | Start:: 2026-10-02 ${time}:00 | End:: 2026-10-02 ${time}:30 | Scheduled:: 1500 | Pauses:: [] | Total:: 30 | Status:: finished${tail}`;
  const session = (id = ID) => ` [Session:: ${id}]`;

  const slots = (content: string) => {
    const lines = loggedLines(content);
    return lines.map((line) => noteSlot(line, lines));
  };

  it("opens a line with a valid Session that no later focus line shares", () => {
    expect(slots(`${focusAt("09:00", session())}\n`)).toEqual(["open"]);
    expect(
      slots(`${focusAt("09:00", session())}\n${focusAt("10:00", session("s000000002"))}\n`)
    ).toEqual(["open", "open"]);
  });

  it("calls the parts of a split session earlier, and opens the last", () => {
    const file = [
      focusAt("09:00", session()),
      focusAt("09:10", session()),
      focusAt("09:20", session()),
    ];
    expect(slots(file.join("\n"))).toEqual(["earlier-part", "earlier-part", "open"]);
  });

  it("opens a rest line with a Session: made a focus, it can take a note", () => {
    expect(slots(restAt("09:00", session()))).toEqual(["open"]);
    // A focus line of that session before it does not close it; one after does.
    expect(slots(`${focusAt("09:00", session())}\n${restAt("09:30", session())}`)).toEqual([
      "open",
      "open",
    ]);
    expect(slots(`${restAt("09:00", session())}\n${focusAt("09:30", session())}`)).toEqual([
      "earlier-part",
      "open",
    ]);
  });

  it("does not count a later rest line, or a later line in the old format, as a later part", () => {
    expect(slots(`${focusAt("09:00", session())}\n${restAt("09:30", session())}`)[0]).toBe("open");
    expect(slots(`${focusAt("09:00", session())}\n${v1At("09:30", ` | Session:: ${ID}`)}`)).toEqual(
      ["open", "old-line"]
    );
  });

  it("calls a focus line old when it has no valid Session, or is not version 2", () => {
    expect(slots(focusAt("09:00"))).toEqual(["old-line"]);
    expect(slots(focusAt("09:00", " [Session:: nope]"))).toEqual(["old-line"]);
    expect(slots(v1At("09:00"))).toEqual(["old-line"]);
    expect(slots(v1At("09:00", ` | Session:: ${ID}`))).toEqual(["old-line"]);
    // The old format only ever had its own keys: this one is part of Status.
    expect(parseLogLine(v1At("09:00", ` | Session:: ${ID}`))?.values.has("Session")).toBe(false);
  });

  it("gives a rest line without a valid Session no place at all", () => {
    expect(slots(restAt("09:00"))).toEqual(["none"]);
    expect(slots(restAt("09:00", " [Session:: nope]"))).toEqual(["none"]);
  });

  // Whatever noteSlot calls open is the row setSessionNote writes on.
  const PROPERTIES = `---\nnote: |\n  ${focusAt("08:00", session())}\n---\n`;
  const SPLIT = [focusAt("09:00", session()), focusAt("09:10", session())];
  const HAND_NOTE = [focusAt("09:00", `${session()} [Note:: typed on the earlier part]`), SPLIT[1]];
  const MIXED = [
    focusAt("07:00"),
    restAt("08:30", session("s000000002")),
    ...SPLIT,
    v1At("09:40", ` | Session:: ${ID}`),
    restAt("10:00"),
    focusAt("11:00", session("s000000003")),
  ];
  it.each([
    ["a split session", SPLIT.join("\n")],
    ["a split session, CRLF", `${SPLIT.join("\r\n")}\r\n`],
    ["a split session below properties", PROPERTIES + SPLIT.join("\n")],
    ["a hand-typed Note on an earlier part", HAND_NOTE.join("\n")],
    ["a hand-typed Note on an earlier part, CRLF", HAND_NOTE.join("\r\n")],
    ["a day of everything", MIXED.join("\n")],
    ["a day of everything, CRLF, below properties", PROPERTIES + MIXED.join("\r\n")],
  ])("agrees with setSessionNote's choice of row on %s", (_name, content) => {
    const lines = loggedLines(content);
    const rows = content.split("\n");
    for (const line of lines) {
      const id = line.parsed.values.get("Session");
      if (id === undefined || line.parsed.kind !== "focus") continue;
      const written = setSessionNote(content, id, { face: "smile", text: "a new note" });
      const changed =
        written === null ? -1 : written.split("\n").findIndex((r, i) => r !== rows[i]);
      expect(changed === line.index, line.text).toBe(noteSlot(line, lines) === "open");
      if (written !== null && changed !== -1) {
        // The row it wrote keeps its own line ending, and reads as the note.
        expect(written.split("\n")[changed].endsWith("\r")).toBe(rows[changed].endsWith("\r"));
        expect(readSessionNote(written, id)).toEqual({
          found: true,
          note: { face: "smile", text: "a new note" },
        });
      }
    }
  });

  it("finds a line as replaceSessionLine does: at its index, or the one with its text", () => {
    const a = focusAt("09:00");
    const b = focusAt("10:00");
    const lines = loggedLines(`${a}\n${b}\n${a}\n`);
    expect(findLoggedLine(lines, { index: 2, text: a })?.index).toBe(2);
    expect(findLoggedLine(lines, { index: 0, text: b })?.index).toBe(1);
    // Two copies and neither at the index: it can't be told which.
    expect(findLoggedLine(lines, { index: 1, text: a })).toBeNull();
    expect(findLoggedLine(lines, { index: 0, text: focusAt("12:00") })).toBeNull();
  });
});

describe("the focus note box, saved (editedLine)", () => {
  const TAIL =
    "[Session:: sd4f6g8j2k] [StartedBy:: start] [EndedBy:: stop] [Planned:: 1500] [Cycle:: 3] [Offset:: -240]";
  const BARE = `- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 10:30:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1800] [Status:: finished] [Type:: focus] [Overtime:: 300] ${TAIL}`;
  const NOTED = `${BARE} [Note:: meh · stuck on refs]`;
  const REST = `- ☕ Rest [Start:: 2026-10-02 10:30:00] [End:: 2026-10-02 10:35:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break] [Session:: sd4f6g8j2k] [StartedBy:: auto] [EndedBy:: stop] [Planned:: 300] [Offset:: -240]`;
  const CONTEXT = { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2026-10-02" };

  /** The dialog saved on `text`: it opened on `opening`, and now reads `set`. */
  const save = (text: string, opening: FocusNote, set: Partial<SessionForm>) => {
    const line = loggedLines(text)[0];
    const start = formFromLine(line, toMoment);
    if (!start) throw new Error("unreadable");
    const initial = { ...start, note: opening };
    return editedLine(line, initial, { ...initial, ...set }, CONTEXT);
  };
  const MEH: FocusNote = { face: "meh", text: "stuck on refs" };
  const EMPTY: FocusNote = { face: null, text: "" };
  const okText = (result: ReturnType<typeof save>) => {
    if (result.kind !== "ok") throw new Error(JSON.stringify(result));
    return result.text;
  };

  it("adds a note as the line's last field, and changes nothing else", () => {
    expect(okText(save(BARE, EMPTY, { note: { face: "smile", text: "went well" } }))).toBe(
      `${BARE} [Note:: smile · went well]`
    );
  });

  it("changes only the Note's own text on a note-only edit", () => {
    expect(okText(save(NOTED, MEH, { note: { face: "frown", text: "stuck on [refs]" } }))).toBe(
      NOTED.replace("meh · stuck on refs", "frown · stuck on (refs)")
    );
    expect(okText(save(NOTED, MEH, { note: { face: "meh", text: "" } }))).toBe(
      NOTED.replace("meh · stuck on refs", "meh")
    );
    expect(okText(save(NOTED, MEH, { note: { face: null, text: "stuck on refs" } }))).toBe(
      NOTED.replace("meh · stuck on refs", "stuck on refs")
    );
  });

  it("moves no time, no Slept, Dropped or Cycle on a note-only edit", () => {
    const full = BARE.replace("[Cycle:: 3]", "[Cycle:: 3] [Slept:: 120] [Dropped:: 60]");
    const fixed = okText(save(full, EMPTY, { note: { face: "smile", text: "" } }));
    expect(fixed).toBe(`${full} [Note:: smile]`);
  });

  it("copies a hand-typed Note byte for byte while the box still reads as it opened", () => {
    const typed = "a #tag, 100%% and  two  spaces";
    const hand = `${BARE} [Note:: ${typed}]`;
    const opened: FocusNote = { face: null, text: typed };
    // Nothing else changed: nothing to write, spaces around the words aside.
    expect(save(hand, opened, {})).toEqual({ kind: "unchanged" });
    expect(save(hand, opened, { note: { face: null, text: ` ${typed} ` } })).toEqual({
      kind: "unchanged",
    });
    // Another field changed: the Note stays exactly as it is written.
    expect(okText(save(hand, opened, { status: "cancelled" }))).toContain(`[Note:: ${typed}]`);
  });

  it("keeps a Note over the cap as written while the box still reads as it opened", () => {
    const long = "x".repeat(600);
    const hand = `${BARE} [Note:: ${long}]`;
    const opened: FocusNote = { face: null, text: long };
    expect(save(hand, opened, {})).toEqual({ kind: "unchanged" });
    expect(okText(save(hand, opened, { time: "10:05" }))).toContain(`[Note:: ${long}]`);
  });

  it("refuses words past the cap, and never cuts them", () => {
    const over = "x".repeat(501);
    expect(save(NOTED, MEH, { note: { face: "meh", text: over } })).toEqual({
      kind: "error",
      message: FORM_NOTE_LONG_MESSAGE,
    });
    // Astral characters count as one each, as the cap counts them.
    const exactly = "🌱".repeat(500);
    expect(okText(save(BARE, EMPTY, { note: { face: null, text: exactly } }))).toBe(
      `${BARE} [Note:: ${exactly}]`
    );
    expect(save(BARE, EMPTY, { note: { face: null, text: `${exactly}x` } })).toEqual({
      kind: "error",
      message: FORM_NOTE_LONG_MESSAGE,
    });
    expect(FORM_NOTE_LONG_MESSAGE).toBe(
      "A focus note holds up to 500 characters. Shorten this one to save it."
    );
  });

  it("takes the note off when the box is emptied", () => {
    expect(okText(save(NOTED, MEH, { note: EMPTY }))).toBe(BARE);
    // Words the cleaner empties are no note either.
    expect(okText(save(NOTED, MEH, { note: { face: null, text: " 🍅 " } }))).toBe(BARE);
    // Nothing there, nothing typed: no write.
    expect(save(BARE, EMPTY, { note: { face: null, text: "   " } })).toEqual({ kind: "unchanged" });
  });

  it("lets a second Note go when the box changes, and only then", () => {
    const twice = `${BARE} [Note:: first] [Note:: second]`;
    const opened: FocusNote = { face: null, text: "first" };
    expect(okText(save(twice, opened, { note: { face: null, text: "changed" } }))).toBe(
      `${BARE} [Note:: changed]`
    );
    expect(okText(save(twice, opened, { note: EMPTY }))).toBe(BARE);
    expect(okText(save(twice, opened, { time: "10:05" }))).toContain(
      "[Note:: first] [Note:: second]"
    );
  });

  it("leaves text after the fields where it is", () => {
    expect(okText(save(`${BARE} and a remark`, EMPTY, { note: { face: "meh", text: "" } }))).toBe(
      `${BARE} [Note:: meh] and a remark`
    );
    expect(okText(save(`${NOTED} and a remark`, MEH, { note: EMPTY }))).toBe(
      `${BARE} and a remark`
    );
  });

  it("drops the note when the focus is made a break, whatever the box says", () => {
    const rest = okText(
      save(NOTED, MEH, { kind: "short-break", note: { face: "smile", text: "ignored" } })
    );
    expect(rest).not.toContain("Note::");
    expect(rest).not.toContain("ignored");
    // Over the cap too: a box that isn't saved can't refuse the save.
    const long = save(NOTED, MEH, {
      kind: "long-break",
      note: { face: null, text: "x".repeat(600) },
    });
    expect(okText(long)).not.toContain("Note::");
  });

  it("ignores the box on a line that stays a break", () => {
    expect(
      save(REST, EMPTY, { note: { face: "smile", text: "typed, then switched back" } })
    ).toEqual({ kind: "unchanged" });
    const hand = `${REST} [Note:: typed by hand]`;
    expect(
      okText(save(hand, { face: null, text: "typed by hand" }, { kind: "long-break", note: EMPTY }))
    ).toContain("[Note:: typed by hand]");
  });

  it("writes nothing for words left in the box on a line that stays a break, spacing and all", () => {
    // A rebuild would close up the hand-typed gap: nothing the form says changed.
    const spaced = REST.replace("] [Total", "]  [Total");
    expect(save(spaced, EMPTY, { note: { face: "smile", text: "typed, then back" } })).toEqual({
      kind: "unchanged",
    });
  });

  it("still checks the times when the note changed", () => {
    const note: FocusNote = { face: "smile", text: "went well" };
    expect(save(BARE, EMPTY, { time: "25:99", note })).toEqual({
      kind: "error",
      message: FORM_TIME_MESSAGE,
    });
  });

  it("takes a box that was given no opening note as changed", () => {
    const line = loggedLines(BARE)[0];
    const start = formFromLine(line, toMoment);
    if (!start) throw new Error("unreadable");
    const edited = editedLine(
      line,
      start,
      { ...start, note: { face: "smile", text: "" } },
      CONTEXT
    );
    expect(edited).toEqual({ kind: "ok", text: `${BARE} [Note:: smile]` });
  });

  it("takes a note on a break made a focus", () => {
    const fixed = okText(
      save(REST, EMPTY, { kind: "focus", note: { face: "smile", text: "it was work" } })
    );
    expect(parseLogLine(fixed)?.kind).toBe("focus");
    expect(fixed.endsWith("[Offset:: -240] [Note:: smile · it was work]")).toBe(true);
    // With the box left alone it gets none.
    expect(okText(save(REST, EMPTY, { kind: "focus" }))).not.toContain("Note::");
  });

  it("moves a session and sets its note in one save", () => {
    const fixed = okText(save(NOTED, MEH, { time: "10:05", note: { face: "smile", text: "" } }));
    expect(fixed).toContain("[Start:: 2026-10-02 10:05:00]");
    expect(fixed.endsWith("[Note:: smile]")).toBe(true);
  });

  it("takes words that read as a face as that face, as the card does", () => {
    expect(okText(save(BARE, EMPTY, { note: { face: null, text: "smile · went fine" } }))).toBe(
      `${BARE} [Note:: smile · went fine]`
    );
    // The same note, only arrived at another way: nothing to write.
    expect(save(NOTED, MEH, { note: { face: null, text: "meh · stuck on refs" } })).toEqual({
      kind: "unchanged",
    });
  });

  it("refuses a note on a line with no Session to find it by", () => {
    const old = BARE.replace(/ \[Session:: \w+\]/, "");
    expect(save(old, EMPTY, { note: { face: "meh", text: "x" } })).toEqual({
      kind: "error",
      message: FORM_UNSAFE_MESSAGE,
    });
    const bad = BARE.replace("sd4f6g8j2k", "nope");
    expect(save(bad, EMPTY, { note: { face: "meh", text: "x" } })).toEqual({
      kind: "error",
      message: FORM_UNSAFE_MESSAGE,
    });
  });

  it("adds nothing but the note: no Session, no other tail field", () => {
    const old = BARE.replace(/ \[Session:: .*$/, "");
    // No box on this line, so no note: the form it answers has none.
    const line = loggedLines(old)[0];
    const initial = formFromLine(line, toMoment);
    if (!initial) throw new Error("unreadable");
    expect(initial.note).toBeUndefined();
    const result = editedLine(line, initial, { ...initial, status: "cancelled" }, CONTEXT);
    expect(result).toEqual({ kind: "ok", text: old.replace("finished", "cancelled") });
  });

  it("stays CRLF, as replaceSessionLine keeps each row's ending", () => {
    const content = `${BARE}\r\n${FOCUS_1000}\r\n`;
    const line = loggedLines(content)[0];
    const fixed = okText(save(content, EMPTY, { note: { face: "meh", text: "" } }));
    expect(replaceSessionLine(content, line, fixed)).toBe(
      `${BARE} [Note:: meh]\r\n${FOCUS_1000}\r\n`
    );
  });
});

/**
 * Runs a describe block's tests in another time zone, as tests/logLine.test.ts
 * does: Node re-reads TZ when it is assigned, and moment works on Date.
 */
function inZone(zone: string): void {
  let saved: string | undefined;
  beforeAll(() => {
    saved = process.env.TZ;
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });
}

// Each zone's fall-back night: the hour it repeats, and a 25-minute focus the
// timer wrote in its SECOND pass, ending just after it. [zone, date, the hour
// that repeats, the start (second pass), its end, the move asked for, where
// the end should go, UTC offset in the second pass (minutes, as Date says)].
describe.each([
  ["America/Chicago", "2026-11-01", 1, "01:50", "02:15", "02:00", "02:25", 360],
  ["Europe/Berlin", "2026-10-25", 2, "02:50", "03:15", "03:00", "03:25", -60],
])(
  "a session in the hour a fall-back night repeats, edited, in %s (F2)",
  (zone, date, hour, start, end, moveTo, movedEnd, secondPassOffset) => {
    inZone(zone);
    const line = (from: string, to: string, total: number, pauses = "[]") =>
      `- 🍅 Focus [Task:: No Task] [Start:: ${date} ${from}:00] [End:: ${date} ${to}:00] [Scheduled:: 1500] [Pauses:: ${pauses}] [Total:: ${String(total)}] [Status:: finished] [Type:: focus] [Overtime:: 0]`;
    // Well after both nights, read as an instant: no zone needed.
    const later = Date.UTC(2026, 11, 1);
    const edit = (text: string, set: Partial<SessionForm>) => {
      const logged = loggedLines(text)[0];
      const initial = formFromLine(logged, toMoment);
      if (!initial) throw new Error("unreadable");
      const result = editedLine(
        logged,
        initial,
        { ...initial, ...set },
        { toMoment, nowMs: later, dayStartHour: 0, fileDate: date }
      );
      return result.kind === "ok" ? parseLogLine(result.text)?.values : result.kind;
    };
    const time = (values: ReturnType<typeof edit>, key: string) =>
      typeof values === "string" ? values : values?.get(key)?.slice(11, 16);

    it("runs in that zone", () => {
      const [y, mo, d] = date.split("-").map(Number);
      // The repeated hour's two passes are an hour apart, the later one on standard time.
      expect(new Date(y, mo - 1, d, hour + 2, 0).getTimezoneOffset()).toBe(secondPassOffset);
    });

    it("reads a start in the repeated hour in the pass its Total fits", () => {
      const [y, mo, d] = date.split("-").map(Number);
      const [h, m] = start.split(":").map(Number);
      // The second pass: the wall-clock time at the standard-time offset.
      const second = (Date.UTC(y, mo - 1, d, h, m) + secondPassOffset * 60_000) / 1000;
      expect(loggedLines(line(start, end, 1500))[0].start).toBe(second);
    });

    it("moves the end by what the start moved, not by an hour more", () => {
      const moved = edit(line(start, end, 1500), { time: moveTo });
      expect(time(moved, "Start")).toBe(moveTo);
      expect(time(moved, "End")).toBe(movedEnd);
      expect(typeof moved === "string" ? moved : moved?.get("Total")).toBe("1500");
    });

    it("measures a new length from the start in its own pass", () => {
      const longer = edit(line(start, end, 1500), { minutes: "30" });
      const [h, m] = end.split(":").map(Number);
      expect(time(longer, "End")).toBe(`${String(h).padStart(2, "0")}:${String(m + 5)}`);
    });

    it("moves a pause in the repeated hour with the session", () => {
      // Ten minutes earlier than the line above, with a 5-minute pause: Start
      // and the pause in the second pass, End just after it — 35 minutes,
      // 30 of them active. Moved 20 minutes later, every time moves 20.
      const [h, m] = start.split(":").map(Number);
      const hh = (x: number) => String(x).padStart(2, "0");
      const from = `${hh(h)}:${hh(m - 10)}`;
      const pause = `["${date} ${hh(h)}:${hh(m - 5)}:00 - ${date} ${start}:00"]`;
      const moved = edit(line(from, end, 1800, pause), { time: moveTo });
      expect(time(moved, "Start")).toBe(moveTo);
      expect(typeof moved === "string" ? moved : moved?.get("Pauses")).toBe(
        `["${date} ${moveTo.slice(0, 3)}05:00 - ${date} ${moveTo.slice(0, 3)}10:00"]`
      );
      expect(time(moved, "End")).toBe(
        `${moveTo.slice(0, 3)}${String(parseInt(end.slice(3), 10) + 20)}`
      );
    });

    it("keeps the first pass when that is what the span fits, or when nothing fits", () => {
      // Ends in the second pass, 25 minutes after a start in the first.
      const [h] = start.split(":").map(Number);
      const hh = (x: number) => String(x).padStart(2, "0");
      const first = line(`${hh(h)}:50`, `${hh(h)}:15`, 1500);
      const moved = edit(first, { time: `${hh(h)}:55` });
      expect(time(moved, "Start")).toBe(`${hh(h)}:55`);
      expect(time(moved, "End")).toBe(`${hh(h)}:20`);
      // A Total corrected by hand fits no reading: read as written, first pass.
      const [y, mo, d] = date.split("-").map(Number);
      const [sh, sm] = start.split(":").map(Number);
      const firstPass = new Date(y, mo - 1, d, sh, sm).getTime() / 1000;
      expect(loggedLines(line(start, end, 1700))[0].start).toBe(firstPass);
      // Start and End both in the repeated hour fit in either pass: the first.
      const both = line(`${hh(h)}:10`, `${hh(h)}:35`, 1500);
      expect(loggedLines(both)[0].start).toBe(new Date(y, mo - 1, d, h, 10).getTime() / 1000);
    });

    const hh = (x: number) => String(x).padStart(2, "0");
    const pauses = (...spans: [string, string][]) =>
      `[${spans.map(([a, b]) => `"${date} ${a}:00 - ${date} ${b}:00"`).join(", ")}]`;

    it("moves a second-pass start within the repeated hour by what the form says, however far", () => {
      // An hour from the top of the repeated hour, in its second pass, to just after it.
      const second = line(`${hh(hour)}:00`, `${hh(hour + 1)}:00`, 3600);
      for (const minute of ["20", "30", "40", "55"]) {
        const moved = edit(second, { time: `${hh(hour)}:${minute}` });
        expect(time(moved, "Start"), minute).toBe(`${hh(hour)}:${minute}`);
        expect(time(moved, "End"), minute).toBe(`${hh(hour + 1)}:${minute}`);
      }
    });

    it("moves a first-pass start earlier within the repeated hour by what the form says, however far", () => {
      // 01:50 in the first pass to 02:30 after the hour: 100 minutes.
      const first = line(`${hh(hour)}:50`, `${hh(hour + 1)}:30`, 6000);
      const moved = edit(first, { time: `${hh(hour)}:10` });
      expect(time(moved, "Start")).toBe(`${hh(hour)}:10`);
      // Forty minutes earlier, in the second pass now: 01:50.
      expect(time(moved, "End")).toBe(`${hh(hour)}:50`);
    });

    it("moves a pause across the fall-back moment with the session", () => {
      // 01:40 in the first pass, paused from 01:55 to 01:05 in the second —
      // ten minutes across the moment the clocks go back — to 02:15: 85 active.
      const across = line(
        `${hh(hour)}:40`,
        `${hh(hour + 1)}:15`,
        5100,
        pauses([`${hh(hour)}:55`, `${hh(hour)}:05`])
      );
      const moved = edit(across, { time: `${hh(hour)}:45` });
      expect(typeof moved === "string" ? moved : moved?.get("Pauses")).toBe(
        pauses([`${hh(hour)}:00`, `${hh(hour)}:10`])
      );
      expect(time(moved, "End")).toBe(`${hh(hour + 1)}:20`);

      // From 00:55, before the repeated hour, to 01:05 in its second pass:
      // a pause of seventy minutes, which only Total can tell.
      const into = line(
        `${hh(hour - 1)}:50`,
        `${hh(hour + 1)}:10`,
        4200,
        pauses([`${hh(hour - 1)}:55`, `${hh(hour)}:05`])
      );
      const later = edit(into, { time: `${hh(hour)}:50` });
      expect(typeof later === "string" ? later : later?.get("Pauses")).toBe(
        pauses([`${hh(hour)}:55`, `${hh(hour + 1)}:05`])
      );
      expect(time(later, "End")).toBe(`${hh(hour + 2)}:10`);
    });

    it("lets Total be out by a second plus a second per pause, as Check does, and no more", () => {
      // The second pass, two pauses: 70 minutes less 10 paused is 3600 s.
      const twoPauses = (total: number) =>
        line(
          `${hh(hour)}:00`,
          `${hh(hour + 1)}:10`,
          total,
          pauses([`${hh(hour)}:10`, `${hh(hour)}:15`], [`${hh(hour)}:20`, `${hh(hour)}:25`])
        );
      const [y, mo, d] = date.split("-").map(Number);
      const firstPass = new Date(y, mo - 1, d, hour, 0).getTime() / 1000;
      // Out by 3 s: still the second pass, so 90 minutes from it end after the hour.
      expect(loggedLines(twoPauses(3603))[0].start).toBe(firstPass + 3600);
      expect(time(edit(twoPauses(3603), { minutes: "90" }), "End")).toBe(`${hh(hour + 1)}:30`);
      // Out by 4 s: no reading fits, so the first pass, an hour earlier.
      expect(loggedLines(twoPauses(3604))[0].start).toBe(firstPass);
      expect(time(edit(twoPauses(3604), { minutes: "90" }), "End")).toBe(`${hh(hour)}:30`);
    });

    it("shows the dialog the End the edit writes (formEndText)", () => {
      const text = line(start, end, 1500);
      const logged = loggedLines(text)[0];
      const initial = formFromLine(logged, toMoment);
      if (!initial) throw new Error("unreadable");
      const shown = (set: Partial<SessionForm>) =>
        formEndText({ ...initial, ...set }, toMoment, { line: logged, initial });
      const clock = (hhmm: string) =>
        `Ends ${moment(`${date} ${hhmm}`, "YYYY-MM-DD HH:mm").format("LT")}`;
      expect(shown({})).toBe(clock(end));
      expect(shown({ time: moveTo })).toBe(clock(time(edit(text, { time: moveTo }), "End") ?? ""));
      expect(shown({ time: moveTo })).toBe(clock(movedEnd));
      expect(shown({ minutes: "30" })).toBe(
        clock(time(edit(text, { minutes: "30" }), "End") ?? "")
      );
    });
  }
);

describe("the end the session dialog shows (formEndText, 0.7.3)", () => {
  const clock = (h: number, m: number, d = 2) => moment(at(2026, 10, d, h, m)).format("LT");

  it("is the start plus the minutes for a new session, as sessionFromForm writes it", () => {
    expect(formEndText(form(), toMoment)).toBe(`Ends ${clock(9, 55)}`);
    const built = add({ time: "23:50", minutes: "20" }, at(2026, 10, 4, 0, 0));
    expect(built.ok && built.session.endTime.valueOf()).toBe(at(2026, 10, 3, 0, 10));
    expect(formEndText(form({ time: "23:50", minutes: "20" }), toMoment)).toBe(
      `Ends ${clock(0, 10, 3)} (+1 day)`
    );
  });

  it("counts the days from the session's own day, not from today", () => {
    // Long ago, past midnight: still "+1 day", never "today" arithmetic.
    expect(
      formEndText(form({ date: "2020-01-01", time: "23:00", minutes: "120" }), toMoment)
    ).toMatch(/\(\+1 day\)$/);
    expect(
      formEndText(
        form({ date: "2026-10-02", time: "00:00", minutes: String(MAX_SESSION_MINUTES) }),
        toMoment
      )
    ).toBe(`Ends ${clock(0, 0, 3)} (+1 day)`);
  });

  it.each([
    ["an empty date", { date: "" }],
    ["a date that isn't one", { date: "2026-13-40" }],
    ["an empty time", { time: "" }],
    ["a time that isn't one", { time: "9.30" }],
    ["no minutes", { minutes: "" }],
    ["too few minutes", { minutes: "0" }],
    ["too many minutes", { minutes: String(MAX_SESSION_MINUTES + 1) }],
  ])("shows nothing for %s", (_name, set) => {
    expect(formEndText(form(set), toMoment)).toBeNull();
  });

  describe("for a logged line, the End editedLine writes", () => {
    // 09:00 to 09:35, paused 09:10 to 09:20: 25 minutes active.
    const PAUSED =
      '- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 09:00:00] [End:: 2026-10-02 09:35:00] [Scheduled:: 1500] [Pauses:: ["2026-10-02 09:10:00 - 2026-10-02 09:20:00"]] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]';
    const logged = loggedLines(PAUSED)[0];
    const initial = formFromLine(logged, toMoment) as SessionForm;
    const shown = (set: Partial<SessionForm>) =>
      formEndText({ ...initial, ...set }, toMoment, { line: logged, initial });
    const written = (set: Partial<SessionForm>) => {
      const result = editedLine(
        logged,
        initial,
        { ...initial, ...set },
        { toMoment, nowMs: NOW, dayStartHour: 0, fileDate: "2026-10-02" }
      );
      const end =
        result.kind === "ok"
          ? parseLogLine(result.text)?.values.get("End")
          : PAUSED.match(/End:: ([^\]]+)/)?.[1];
      return `Ends ${moment(end, "YYYY-MM-DD HH:mm:ss").format("LT")}`;
    };

    it.each([
      ["as it opened, its pause kept", {}, clock(9, 35)],
      ["another task: the times stay", { status: "cancelled" as const }, clock(9, 35)],
      ["moved, the pause with it", { time: "10:00" }, clock(10, 35)],
      ["a new length: from the start, no pauses", { minutes: "30" }, clock(9, 30)],
      ["moved and a new length", { time: "10:00", minutes: "30" }, clock(10, 30)],
      ["the length typed as it was", { minutes: "025" }, clock(9, 35)],
    ])("%s", (_name, set, expected) => {
      expect(shown(set)).toBe(`Ends ${expected}`);
      expect(shown(set)).toBe(written(set));
    });

    it("shows nothing for values the save would refuse", () => {
      expect(shown({ time: "" })).toBeNull();
      expect(shown({ minutes: "0" })).toBeNull();
      // Left as it opened, a length the box couldn't take is not checked.
      const short =
        "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 09:00:00] [End:: 2026-10-02 09:00:20] [Scheduled:: 1500] [Pauses:: []] [Total:: 20] [Status:: finished] [Type:: focus]";
      const line = loggedLines(short)[0];
      const opened = formFromLine(line, toMoment) as SessionForm;
      expect(opened.minutes).toBe("0");
      expect(formEndText(opened, toMoment, { line, initial: opened })).toBe(`Ends ${clock(9, 0)}`);
    });

    it("shows nothing when the line's own end can't be read", () => {
      const noEnd =
        "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 09:00:00] [End:: later] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus]";
      const line = loggedLines(noEnd)[0];
      const opened = formFromLine(line, toMoment) as SessionForm;
      expect(formEndText(opened, toMoment, { line, initial: opened })).toBeNull();
      // Moving it is refused (FORM_UNSAFE_MESSAGE), so nothing either.
      expect(
        formEndText({ ...opened, time: "10:00" }, toMoment, { line, initial: opened })
      ).toBeNull();
      // A new length is from its start, which is known.
      expect(formEndText({ ...opened, minutes: "30" }, toMoment, { line, initial: opened })).toBe(
        `Ends ${clock(9, 30)}`
      );
    });
  });
});

describe("formEndText: review round 1 (0.7.3)", () => {
  const clock = (h: number, m: number, d = 2) => moment(at(2026, 10, d, h, m)).format("LT");

  it("counts the days from the moved start, not the line's old one", () => {
    const text =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 09:00:00] [End:: 2026-10-02 09:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus]";
    const line = loggedLines(text)[0];
    const opened = formFromLine(line, toMoment) as SessionForm;
    expect(
      formEndText({ ...opened, date: "2026-10-03" }, toMoment, { line, initial: opened })
    ).toBe(`Ends ${clock(9, 25, 3)}`);
  });

  it("says how many days when a session crosses two midnights", () => {
    const text =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 23:30:00] [End:: 2026-10-04 00:30:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 90000] [Status:: finished] [Type:: focus]";
    const line = loggedLines(text)[0];
    const opened = formFromLine(line, toMoment) as SessionForm;
    expect(formEndText(opened, toMoment, { line, initial: opened })).toBe(
      `Ends ${clock(0, 30, 4)} (+2 days)`
    );
  });
});

describe("the session dialog's task rows (0.7.3)", () => {
  /** A task line as loadTasks hands it over. */
  const item = (path: string, text: string, set: Partial<TaskItem> = {}): TaskItem => {
    const clean = text.replace(/\s*(?:[⏳📅✅]\s*\d{4}-\d{2}-\d{2}|🆔\s*\w+)/gu, "").trim();
    return {
      text,
      cleanText: clean,
      displayText: clean.replace(/\s*#\S+/gu, ""),
      status: "todo",
      path,
      scheduled: /⏳\s*(\S+)/u.exec(text)?.[1] ?? null,
      due: /📅\s*(\S+)/u.exec(text)?.[1] ?? null,
      effectiveDateStr: null,
      taskId: /🆔\s*(\w+)/u.exec(text)?.[1],
      ...set,
    };
  };
  const done = (path: string, text: string): TaskItem =>
    item(path, text, { status: "done", doneDate: /✅\s*(\S+)/u.exec(text)?.[1] });

  describe("doneTaskWindow", () => {
    it("runs from the session's date to 30 days after it, by the calendar", () => {
      expect(DONE_TASK_WINDOW_DAYS).toBe(30);
      expect(doneTaskWindow("2026-10-02")).toEqual({ from: "2026-10-02", to: "2026-11-01" });
      expect(doneTaskWindow("2026-12-15")).toEqual({ from: "2026-12-15", to: "2027-01-14" });
      expect(doneTaskWindow("2028-02-01")).toEqual({ from: "2028-02-01", to: "2028-03-02" });
      expect(doneTaskWindow(" ٢٠٢٦-١٠-٠٢ ")).toEqual({ from: "2026-10-02", to: "2026-11-01" });
    });

    it("is null for a Date that is not one", () => {
      for (const bad of ["", "yesterday", "2026-10-2", "2026-02-31", "2026-13-01", "02/10/2026"]) {
        expect(doneTaskWindow(bad)).toBeNull();
      }
    });
  });

  const OPEN = item("Projects/Garden.md", "Plant the tulips #task/garden ⏳ 2026-10-12 🆔 t9k2xq");
  const DUE = item("Projects/Home.md", "Call the plumber #task/home 📅 2026-10-03");
  const DONE = done("Projects/Home.md", "Sweep the porch #task/home ⏳ 2026-10-01 ✅ 2026-10-02");
  const PLAIN = item("Inbox.md", "Buy stamps");

  it("lists the tasks as loaded, each with the timer's own name, its note and its date", () => {
    expect(sessionTaskChoices([OPEN, DUE, PLAIN, DONE], null, null)).toEqual([
      {
        // The name keeps its tag: the reviews take a session's area from it.
        task: { name: "Plant the tulips #task/garden", path: "Projects/Garden.md", id: "t9k2xq" },
        label: "Plant the tulips",
        note: "Garden",
        date: "scheduled 2026-10-12",
        done: false,
        current: false,
      },
      {
        task: { name: "Call the plumber #task/home", path: "Projects/Home.md", id: undefined },
        label: "Call the plumber",
        note: "Home",
        date: "due 2026-10-03",
        done: false,
        current: false,
      },
      {
        task: { name: "Buy stamps", path: "Inbox.md", id: undefined },
        label: "Buy stamps",
        note: "Inbox",
        date: "",
        done: false,
        current: false,
      },
      {
        task: { name: "Sweep the porch #task/home", path: "Projects/Home.md", id: undefined },
        label: "Sweep the porch",
        note: "Home",
        // The done date, not the day it was planned for.
        date: "done 2026-10-02",
        done: true,
        current: false,
      },
    ]);
  });

  it("reads a row's second line and its search text from the note and the date", () => {
    const [open, , plain] = sessionTaskChoices([OPEN, DUE, PLAIN], null, null);
    expect(sessionTaskDetail(open)).toBe("Garden · scheduled 2026-10-12");
    expect(sessionTaskDetail(plain)).toBe("Inbox");
    expect(sessionTaskDetail({ ...plain, note: "" })).toBe("");
    // Typing a note's name finds its tasks; the date is not searched.
    expect(sessionTaskSearchText(open)).toBe("Plant the tulips Garden");
    expect(sessionTaskSearchText({ ...plain, note: "" })).toBe("Buy stamps");
    expect(sessionTaskSearchText(null)).toBe("No task");
  });

  describe("the session's own task", () => {
    it("comes first, as the line has it, and is the very object the form holds", () => {
      const current: PickedTask = { name: "Old name #task/home", path: "Projects/Home.md" };
      const found = done("Projects/Home.md", "Old name, edited since #task/home ✅ 2026-09-01");
      const choices = sessionTaskChoices([OPEN, DUE], current, found);
      expect(choices.map((c) => [c.label, c.current])).toEqual([
        ["Old name", true],
        ["Plant the tulips", false],
        ["Call the plumber", false],
      ]);
      // Picking it changes nothing on the line: name, path and ID as logged.
      expect(choices[0].task).toBe(current);
      expect(choices[0]).toMatchObject({ note: "Home", date: "done 2026-09-01", done: true });
    });

    it("is offered as logged when its note or its line is gone", () => {
      const current: PickedTask = { name: "Gone #task/x", path: "Old/Gone note.md", id: "g0ne01" };
      expect(sessionTaskChoices([OPEN], current, null)[0]).toEqual({
        task: current,
        label: "Gone",
        note: "Gone note",
        date: "",
        done: false,
        current: true,
      });
    });

    it("is never listed twice: a 🆔 task by its ID", () => {
      const current: PickedTask = { name: "Tulips, as logged", path: OPEN.path, id: "t9k2xq" };
      const choices = sessionTaskChoices([OPEN, DUE], current, OPEN);
      expect(choices.map((c) => c.label)).toEqual(["Tulips, as logged", "Call the plumber"]);
    });

    it("keeps another copy of a 🆔 task copied forward, and the same 🆔 in another note", () => {
      const ticked = done(OPEN.path, "Plant the tulips, first try 🆔 t9k2xq ✅ 2026-10-02");
      const elsewhere = item("Projects/Other.md", OPEN.text);
      const current: PickedTask = {
        name: "Plant the tulips, first try",
        path: OPEN.path,
        id: "t9k2xq",
      };
      const choices = sessionTaskChoices([OPEN, elsewhere, ticked], current, ticked);
      expect(choices.map((c) => [c.label, c.note, c.current])).toEqual([
        ["Plant the tulips, first try", "Garden", true],
        ["Plant the tulips", "Garden", false],
        ["Plant the tulips", "Other", false],
      ]);
    });

    it("is never listed twice: a task without a 🆔 by its note and its line's key", () => {
      // The line as loaded carries a count the found one lacks: one task (taskLineKey).
      const counted = item(DUE.path, "Call the plumber #task/home 🍅 3 📅 2026-10-03");
      const sameTextElsewhere = item("Projects/Flat.md", DUE.text);
      const current: PickedTask = { name: "Call the plumber #task/home", path: DUE.path };
      const choices = sessionTaskChoices([counted, sameTextElsewhere, PLAIN], current, DUE);
      expect(choices.map((c) => [c.label, c.note, c.current])).toEqual([
        ["Call the plumber", "Home", true],
        ["Call the plumber", "Flat", false],
        ["Buy stamps", "Inbox", false],
      ]);
    });

    it("does not take a 🆔 task for one without, though their words agree", () => {
      const withId = item(DUE.path, "Call the plumber #task/home 📅 2026-10-03 🆔 plm001");
      const current: PickedTask = { name: "Call the plumber #task/home", path: DUE.path };
      expect(sessionTaskChoices([withId], current, DUE)).toHaveLength(2);
    });

    it("with its line not found, drops only a listed line that would save the very same task", () => {
      const current: PickedTask = { name: "Call the plumber #task/home", path: DUE.path };
      const other = item(DUE.path, "Call the plumber back #task/home 📅 2026-10-03");
      const withId = item(DUE.path, "Call the plumber #task/home 🆔 plm001");
      const choices = sessionTaskChoices([DUE, other, withId], current, null);
      expect(choices.map((c) => [c.task.name, c.task.id, c.current])).toEqual([
        ["Call the plumber #task/home", undefined, true],
        ["Call the plumber back #task/home", undefined, false],
        ["Call the plumber #task/home", "plm001", false],
      ]);
    });

    it("has no row of its own for a line logged without a task", () => {
      // No path is no task, whatever the name says (F36): the picker's first row is that.
      for (const unlinked of [{ name: "No Task" }, { name: "Thinking, typed by hand" }, null]) {
        expect(sessionTaskChoices([PLAIN], unlinked, null).map((c) => c.current)).toEqual([false]);
      }
      // A task that is NAMED "No Task" is linked, and has its row.
      const named = sessionTaskChoices([], { name: "No Task", path: "Inbox.md" }, null);
      expect(named.map((c) => [c.label, c.note, c.current])).toEqual([["No Task", "Inbox", true]]);
    });
  });
});
