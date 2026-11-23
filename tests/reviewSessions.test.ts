import { describe, it, expect } from "vitest";
import moment from "moment";
import { scanLogAnomalies } from "../logConvert";
import {
  FORM_NOTE_EARLIER_PART_HINT,
  FORM_NOTE_OLD_LINE_HINT,
  loggedLines,
  noteSlot,
} from "../logEditor";
import { parseFocusTotalSeconds } from "../logLine";
import {
  BREAK_LABELS,
  addMonths,
  breakLineText,
  dayGoalMinutes,
  dayMark,
  dayMarkTitle,
  emptyDayText,
  goalFraction,
  latestLoggedDay,
  loggedDayByWeek,
  loggedDays,
  monthGrid,
  monthRange,
  monthTotals,
  monthsWithLogs,
  nearestLoggedDay,
  nextLoggedDay,
  previousLoggedDay,
  reviewDay,
  shortDuration,
  summaryText,
  totalMismatchText,
  weekdayOrder,
  yearChoices,
  yearsWithLogs,
  type DayMark,
} from "../reviewSessions";

/**
 * Review sessions (0.7.3), the pure part: which days have a log, the
 * calendar's months, a day's rows and summary, a day's mark. Lines are made
 * up; none is copied from a real log.
 */

const NAME = (date: string) => `Logs/${date}-gentle-pomodoro-log.md`;
const tail = (id: string) =>
  `[Session:: ${id}] [StartedBy:: start] [EndedBy:: stop] [Planned:: 1500] [Offset:: -240]`;
const focus = (
  hhmm: string,
  end: string,
  total: number,
  extra = "",
  task = "[[Projects/Garden.md|Plant the tulips #task/other/garden]]",
  status = "finished"
) =>
  `- 🍅 Focus [Task:: ${task}] [Start:: 2026-10-02 ${hhmm}:00] [End:: 2026-10-02 ${end}:00] [Scheduled:: 1500] [Pauses:: []] [Total:: ${String(total)}] [Status:: ${status}] [Type:: focus] [Overtime:: 0]${extra}`;
const REST =
  "- ☕ Rest [Start:: 2026-10-02 10:25:00] [End:: 2026-10-02 10:30:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break]";
const LONG_REST =
  "- ☕ Rest [Start:: 2026-10-02 11:00:00] [End:: 2026-10-02 11:15:00] [Scheduled:: 900] [Total:: 900] [Type:: long-break]";
const OLD_REST =
  "- ☕ Rest | Start:: 2026-10-02 12:00:00 | End:: 2026-10-02 12:05:00 | Scheduled:: 300 | Total:: 300";

describe("loggedDays", () => {
  it("gives each daily log's date once, sorted, a name in other digits under its 0-9 date", () => {
    expect(
      loggedDays([
        NAME("2026-10-02"),
        "Logs/٢٠٢٦-٠٩-٣٠-gentle-pomodoro-log.md",
        NAME("2025-12-31"),
        "2026-10-02-gentle-pomodoro-log.md",
        "Logs/notes.md",
        "Logs/2026-13-01-gentle-pomodoro-log.md",
        "Logs/today-gentle-pomodoro-log.md",
      ])
    ).toEqual(["2025-12-31", "2026-09-30", "2026-10-02"]);
    expect(loggedDays([])).toEqual([]);
  });
});

describe("stepping between logged days", () => {
  const DAYS = ["2025-12-30", "2026-01-02", "2026-01-05"];
  it("goes to the previous and next logged day, across a year", () => {
    expect(previousLoggedDay(DAYS, "2026-01-02")).toBe("2025-12-30");
    expect(previousLoggedDay(DAYS, "2026-01-01")).toBe("2025-12-30");
    expect(previousLoggedDay(DAYS, "2025-12-30")).toBeNull();
    expect(nextLoggedDay(DAYS, "2025-12-31")).toBe("2026-01-02");
    expect(nextLoggedDay(DAYS, "2026-01-05")).toBeNull();
  });

  it("finds the nearest: the day itself, else earlier, else later, else none", () => {
    expect(nearestLoggedDay(DAYS, "2026-01-02")).toBe("2026-01-02");
    expect(nearestLoggedDay(DAYS, "2026-01-04")).toBe("2026-01-02");
    expect(nearestLoggedDay(DAYS, "2025-01-01")).toBe("2025-12-30");
    expect(nearestLoggedDay([], "2026-01-01")).toBeNull();
    expect(latestLoggedDay(DAYS)).toBe("2026-01-05");
    expect(latestLoggedDay([])).toBeNull();
  });

  it("moves by week to the same weekday when logged, else the nearest that way", () => {
    const days = ["2026-11-03", "2026-11-10", "2026-11-12", "2026-11-24", "2026-12-01"];
    expect(loggedDayByWeek(days, "2026-11-03", 1)).toBe("2026-11-10");
    // Two weeks down the same column.
    expect(loggedDayByWeek(days, "2026-11-10", 1)).toBe("2026-11-24");
    expect(loggedDayByWeek(days, "2026-11-12", -1)).toBe("2026-11-10");
    // Never past the month by column: the next logged day that way.
    expect(loggedDayByWeek(days, "2026-11-24", 1)).toBe("2026-12-01");
    expect(loggedDayByWeek(days, "2026-11-03", -1)).toBeNull();
  });
});

describe("the calendar", () => {
  it("orders the weekdays from the locale's first", () => {
    expect(weekdayOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(weekdayOrder(6)).toEqual([6, 0, 1, 2, 3, 4, 5]);
  });

  it.each([0, 1])(
    "lays a month out in weeks from weekday %s, with blanks and nothing else",
    (start) => {
      for (const [year, month] of [
        [2026, 11],
        [2026, 2],
        [2024, 2],
        [2025, 12],
        [2026, 1],
      ]) {
        const weeks = monthGrid(year, month, start);
        const cells = weeks.flat();
        const length = moment(`${String(year)}-${String(month).padStart(2, "0")}-01`).daysInMonth();
        expect(cells.filter((c) => c !== null)).toEqual(Array.from({ length }, (_, i) => i + 1));
        for (const week of weeks) expect(week).toHaveLength(7);
        // Each day sits under its own weekday, by the real moment.
        weeks.forEach((week) =>
          week.forEach((day, col) => {
            if (day === null) return;
            const weekday = moment(new Date(year, month - 1, day)).day();
            expect(weekday, `${String(year)}-${String(month)}-${String(day)}`).toBe(
              weekdayOrder(start)[col]
            );
          })
        );
        // No week is all blanks.
        for (const week of weeks) expect(week.some((c) => c !== null)).toBe(true);
      }
    }
  );

  it("gives November 2026 a leading blank on a Monday week and none on a Sunday week", () => {
    // 1 Nov 2026 is a Sunday.
    expect(monthGrid(2026, 11, 0)[0][0]).toBe(1);
    expect(monthGrid(2026, 11, 1)[0].slice(0, 7)).toEqual([null, null, null, null, null, null, 1]);
  });

  it("counts logged days per month and lists the years that have any", () => {
    const days = ["2025-12-30", "2026-01-02", "2026-01-05", "2026-03-01"];
    expect(yearsWithLogs(days)).toEqual([2025, 2026]);
    expect(monthsWithLogs(days, 2026)).toEqual([2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    // A year with no logs: twelve zeros.
    expect(monthsWithLogs(days, 2027)).toEqual(Array.from({ length: 12 }, () => 0));
  });

  it("offers every year from the first logged one to this one, a year without logs not pressable", () => {
    const days = ["2024-03-01", "2026-01-02"];
    expect(yearChoices(days, "2026-11-20")).toEqual([
      { year: 2024, logged: true },
      { year: 2025, logged: false },
      { year: 2026, logged: true },
    ]);
    // Logs only from long ago: up to this year, which has none.
    expect(yearChoices(["2025-12-30"], "2026-01-05")).toEqual([
      { year: 2025, logged: true },
      { year: 2026, logged: false },
    ]);
    expect(yearChoices([], "2026-11-20")).toEqual([{ year: 2026, logged: false }]);
  });

  it("reaches from the first logged month to the later of the last and this one", () => {
    expect(monthRange(["2025-12-30", "2026-01-02"], "2026-11-20")).toEqual({
      first: { year: 2025, month: 12 },
      last: { year: 2026, month: 11 },
    });
    expect(monthRange([], "2026-11-20")).toEqual({
      first: { year: 2026, month: 11 },
      last: { year: 2026, month: 11 },
    });
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });
});

describe("a day's goal", () => {
  const FILE = `---\ngoal_minutes: 90\n---\n${focus("10:00", "10:25", 1500)}\n`;
  it("is the setting for today and later, the file's for an earlier day", () => {
    expect(
      dayGoalMinutes({
        date: "2026-10-02",
        today: "2026-10-02",
        settingMinutes: 120,
        content: FILE,
      })
    ).toBe(120);
    expect(
      dayGoalMinutes({
        date: "2026-10-03",
        today: "2026-10-02",
        settingMinutes: 120,
        content: null,
      })
    ).toBe(120);
    expect(
      dayGoalMinutes({
        date: "2026-10-01",
        today: "2026-10-02",
        settingMinutes: 120,
        content: FILE,
      })
    ).toBe(90);
    expect(
      dayGoalMinutes({
        date: "2026-10-01",
        today: "2026-10-02",
        settingMinutes: 120,
        content: `${focus("10:00", "10:25", 1500)}\n`,
      })
    ).toBeNull();
    expect(
      dayGoalMinutes({
        date: "2026-10-02",
        today: "2026-10-02",
        settingMinutes: "x",
        content: null,
      })
    ).toBe(0);
  });
});

describe("reviewDay", () => {
  const A = "sa1b2c3d4e";
  const B = "sb1b2c3d4e";
  const NOTED = focus("10:00", "10:25", 1500, ` ${tail(A)} [Note:: smile · went well]`);
  const PLAIN = focus("11:30", "11:55", 1500, ` ${tail(B)}`);
  const OLD = focus("13:00", "13:25", 1500);
  const SKIPPED = focus("14:00", "14:10", 600, "", "No Task", "cancelled");
  const PART1 = focus("15:00", "15:20", 1200, ` ${tail("sc1b2c3d4e")}`);
  const PART2 = focus("15:20", "15:30", 600, ` ${tail("sc1b2c3d4e")}`);
  const CONTENT = [NOTED, REST, LONG_REST, OLD_REST, PLAIN, OLD, SKIPPED, PART1, PART2, ""].join(
    "\n"
  );

  const day = (noteEnabled: boolean, goalMinutes: number | null = 120) =>
    reviewDay({ content: CONTENT, date: "2026-10-02", noteEnabled, goalMinutes });

  it("has one row per session line, in file order, each said plainly", () => {
    const rows = day(true).rows;
    expect(rows.map((r) => r.line.text)).toEqual(loggedLines(CONTENT).map((l) => l.text));
    expect(rows.map((r) => [r.kind, r.kindLabel, r.span, r.duration])).toEqual([
      ["focus", "Focus", "10:00–10:25", "25m"],
      ["break", BREAK_LABELS["short-break"], "10:25–10:30", "5m"],
      ["break", BREAK_LABELS["long-break"], "11:00–11:15", "15m"],
      ["break", BREAK_LABELS.break, "12:00–12:05", "5m"],
      ["focus", "Focus", "11:30–11:55", "25m"],
      ["focus", "Focus", "13:00–13:25", "25m"],
      ["focus", "Focus", "14:00–14:10", "10m"],
      ["focus", "Focus", "15:00–15:20", "20m"],
      ["focus", "Focus", "15:20–15:30", "10m"],
    ]);
    expect(rows.map((r) => r.taskName)).toEqual([
      "Plant the tulips",
      null,
      null,
      null,
      "Plant the tulips",
      "Plant the tulips",
      null,
      "Plant the tulips",
      "Plant the tulips",
    ]);
    expect(rows.map((r) => r.skipped)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(rows[0].note).toEqual({ face: "smile", text: "went well" });
    expect(rows.filter((r) => r.note !== null)).toHaveLength(1);
  });

  it("calls a line unlinked by its missing link, never by its name (F36)", () => {
    const named = focus("10:00", "10:25", 1500, "", "[[Projects/Inbox.md|No Task]]");
    const bare = focus("11:00", "11:25", 1500, "", "No Task");
    const rows = reviewDay({
      content: `${named}\n${bare}\n`,
      date: "2026-10-02",
      noteEnabled: false,
      goalMinutes: null,
    }).rows;
    expect(rows.map((r) => r.taskName)).toEqual(["No Task", null]);
  });

  it("writes the span as the start alone without an End, and ? without a Start", () => {
    const noEnd = focus("10:00", "10:25", 1500).replace("[End:: 2026-10-02 10:25:00] ", "");
    const noStart = focus("10:00", "10:25", 1500).replace("2026-10-02 10:00:00", "soon");
    const rows = reviewDay({
      content: `${noEnd}\n${noStart}\n`,
      date: "2026-10-02",
      noteEnabled: false,
      goalMinutes: null,
    }).rows;
    expect(rows.map((r) => r.span)).toEqual(["10:00", "?"]);
  });

  it("holds canNote and the hint to noteSlot and Fix's rule", () => {
    const lines = loggedLines(CONTENT);
    for (const enabled of [true, false]) {
      day(enabled).rows.forEach((row, i) => {
        const slot = noteSlot(lines[i], lines);
        expect(row.slot).toBe(slot);
        const focusRow = lines[i].parsed.kind === "focus";
        expect(row.canNote, `${String(i)} ${String(enabled)}`).toBe(
          focusRow && slot === "open" && (enabled || row.note !== null)
        );
        const hint =
          !focusRow || !enabled
            ? null
            : slot === "old-line"
              ? FORM_NOTE_OLD_LINE_HINT
              : slot === "earlier-part"
                ? FORM_NOTE_EARLIER_PART_HINT
                : null;
        expect(row.noteHint).toBe(hint);
      });
    }
    // Off, a written note can still be edited; an empty open line can't take one.
    expect(day(false).rows[0].canNote).toBe(true);
    expect(day(false).rows[4].canNote).toBe(false);
    expect(day(true).rows[4].canNote).toBe(true);
    expect(day(true).rows[7].noteHint).toBe(FORM_NOTE_EARLIER_PART_HINT);
    expect(day(true).rows[8].canNote).toBe(true);
  });

  it("puts Check log's findings on the line they name, in its words", () => {
    const BAD = focus("16:00", "16:25", 9999, ` ${tail("sd1b2c3d4e")}`);
    const OVER = focus("16:10", "16:30", 1200);
    const content = `${NOTED}\n${BAD}\n${OVER}\n`;
    const found = scanLogAnomalies([{ path: "2026-10-02", content }]);
    expect(found.length).toBeGreaterThan(0);
    const rows = reviewDay({
      content,
      date: "2026-10-02",
      noteEnabled: true,
      goalMinutes: null,
    }).rows;
    rows.forEach((row) => {
      const mine = found.filter((a) => a.line === row.line.index + 1);
      expect(row.warnings.map((w) => w.kind)).toEqual(mine.map((a) => a.kind));
      // Every finding but a measurable Total keeps Check log's own words.
      row.warnings.forEach((w, i) => {
        if (w.kind !== "total") expect(w.text).toBe(mine[i].detail);
        expect(w.fix).toBe(w.kind === "total");
      });
    });
    expect(rows[0].warnings).toEqual([]);
    // BAD: Total 9999 s over a 25-minute span, said plainly, with Fix.
    const total = rows[1].warnings.find((w) => w.kind === "total");
    expect(total).toEqual({
      kind: "total",
      text: "Logged 2h 46m, but the times add up to 25m.",
      fix: true,
    });
    // Check log's own wording is untouched.
    expect(found.find((a) => a.kind === "total")?.detail).toBe(
      "Total is 9999 s, but End − Start − pauses is 1500 s."
    );
    expect(rows[2].warnings.some((w) => w.text.includes("before the session"))).toBe(true);
    expect(rows[2].warnings.every((w) => !w.fix)).toBe(true);
  });

  it("measures a Total against its times less its pauses, and keeps Check's words when it can't", () => {
    const paused = focus("09:00", "09:40", 600, ` ${tail("sf1b2c3d4e")}`).replace(
      "[Pauses:: []]",
      '[Pauses:: ["2026-10-02 09:10:00 - 2026-10-02 09:20:00"]]'
    );
    const content = `${paused}\n`;
    const found = scanLogAnomalies([{ path: "d", content }]);
    expect(found.map((a) => a.kind)).toEqual(["total"]);
    const row = reviewDay({ content, date: "2026-10-02", noteEnabled: true, goalMinutes: null })
      .rows[0];
    // 40m span less a 10m pause is 30m.
    expect(row.warnings[0].text).toBe("Logged 10m, but the times add up to 30m.");
    // Pauses it cannot read: no numbers to say, so Check log's words, no Fix.
    const unreadable = paused.replace("09:10:00 - ", "later - ");
    const row2 = reviewDay({
      content: `${unreadable}\n`,
      date: "2026-10-02",
      noteEnabled: true,
      goalMinutes: null,
      anomalies: [{ kind: "total", path: "d", line: 1, detail: "Check's words." }],
    }).rows[0];
    expect(row2.warnings).toEqual([{ kind: "total", text: "Check's words.", fix: false }]);
  });

  it("says a Total's two lengths to the minute, and to the second only when those match", () => {
    expect(totalMismatchText(9000, 1500)).toBe("Logged 2h 30m, but the times add up to 25m.");
    expect(totalMismatchText(1530, 1500)).toBe("Logged 25m 30s, but the times add up to 25m.");
    expect(totalMismatchText(3600, 3605)).toBe("Logged 1h, but the times add up to 1h 5s.");
  });

  it("says a break in one line, its length after its kind", () => {
    const rows = day(true).rows;
    expect(breakLineText(rows[1])).toBe("Short break · 5m");
    expect(breakLineText(rows[2])).toBe("Long break · 15m");
    expect(breakLineText({ kindLabel: "Break", duration: "" })).toBe("Break");
  });

  it("sums the day as the goal meter does", () => {
    const summary = day(true).summary;
    expect(summary.focusSeconds).toBe(parseFocusTotalSeconds(CONTENT));
    // The skipped session is forfeited, as on the meter.
    expect(summary.focusSeconds).toBe(1500 * 3 + 1200 + 600);
    expect(summary.sessions).toBe(5);
    expect(summary.breaks).toBe(3);
    expect(summary.notes).toBe(1);
    expect(summary.text).toBe("1h 45m focused · goal 2h · 5 sessions · 1 note");
    expect(day(true, 90).summary.text).toBe(
      "1h 45m focused · goal 1h 30m met · 5 sessions · 1 note"
    );
    // Exactly at the goal is met.
    expect(day(true, 105).summary.text).toBe(
      "1h 45m focused · goal 1h 45m met · 5 sessions · 1 note"
    );
    expect(day(true, 106).summary.text).toBe("1h 45m focused · goal 1h 46m · 5 sessions · 1 note");
    expect(day(true, null).summary.text).toBe("1h 45m focused · 5 sessions · 1 note");
    expect(day(true, 0).summary.text).toBe("1h 45m focused · 5 sessions · 1 note");
    expect(goalFraction(day(true).summary)).toBe(0.875);
    expect(goalFraction({ focusSeconds: 9000, goalMinutes: 120 })).toBe(1);
    expect(goalFraction(day(true, null).summary)).toBeNull();
    expect(goalFraction({ focusSeconds: 1800, goalMinutes: 120 })).toBe(0.25);
  });

  it("says lengths and counts the way the line reads", () => {
    expect(shortDuration(6000)).toBe("1h 40m");
    expect(shortDuration(7200)).toBe("2h");
    expect(shortDuration(59)).toBe("0m");
    expect(
      summaryText({ focusSeconds: 1500, goalMinutes: 90, sessions: 1, breaks: 0, notes: 2 })
    ).toBe("25m focused · goal 1h 30m · 1 session · 2 notes");
    expect(emptyDayText("Fri, Oct 2, 2026", false)).toBe("No sessions logged on Fri, Oct 2, 2026.");
    expect(emptyDayText("Fri, Oct 2, 2026", true)).toBe(
      "No sessions with a note on Fri, Oct 2, 2026."
    );
  });

  it("reads nothing among a file's properties", () => {
    const content = `---\nnote: "- 🍅 Focus [Task:: x] [Start:: 2026-10-02 09:00:00] [Total:: 60]"\n---\n${PLAIN}\n`;
    expect(
      reviewDay({ content, date: "2026-10-02", noteEnabled: true, goalMinutes: null }).rows
    ).toHaveLength(1);
  });
});

describe("dayMark", () => {
  const at = (total: number, note = "") =>
    `${focus("10:00", "10:25", total, ` ${tail("se1b2c3d4e")}${note}`)}\n`;
  it("measures focus against the goal as a fraction, capped at a full ring", () => {
    expect(dayMark({ content: "", goalMinutes: 120 }).fraction).toBe(0);
    expect(dayMark({ content: at(360), goalMinutes: 120 }).fraction).toBeCloseTo(0.05);
    expect(dayMark({ content: at(2160), goalMinutes: 120 }).fraction).toBeCloseTo(0.3);
    expect(dayMark({ content: at(3600), goalMinutes: 120 }).fraction).toBe(0.5);
    expect(dayMark({ content: at(5760), goalMinutes: 120 }).fraction).toBeCloseTo(0.8);
    expect(dayMark({ content: at(7199), goalMinutes: 120 }).met).toBe(false);
    const met = dayMark({ content: at(7200), goalMinutes: 120 });
    expect(met.fraction).toBe(1);
    expect(met.met).toBe(true);
    // 160% of the goal: still a full ring, still met.
    const over = dayMark({ content: at(11520), goalMinutes: 120 });
    expect(over.fraction).toBe(1);
    expect(over.met).toBe(true);
    expect(over.seconds).toBe(11520);
    // The day's own goal.
    expect(dayMark({ content: at(1800), goalMinutes: 60 }).fraction).toBe(0.5);
    // A skipped session counts for nothing, as on the meter.
    expect(
      dayMark({
        content: `${focus("10:00", "10:25", 9000, "", "No Task", "cancelled")}\n`,
        goalMinutes: 120,
      }).fraction
    ).toBe(0);
  });

  it("measures a day with no goal against two hours", () => {
    for (const goalMinutes of [null, 0, -30]) {
      const mark = dayMark({ content: at(3600), goalMinutes });
      expect(mark.fraction).toBe(0.5);
      expect(mark.goalMinutes).toBe(120);
      expect(mark.hasGoal).toBe(false);
    }
    expect(dayMark({ content: at(3600), goalMinutes: 240 }).fraction).toBe(0.25);
    expect(dayMark({ content: at(3600), goalMinutes: 240 }).hasGoal).toBe(true);
  });

  it("carries no note in the mark: the calendar shows none", () => {
    const mark = dayMark({ content: at(1500, " [Note:: meh]"), goalMinutes: 120 });
    expect(Object.keys(mark).sort()).toEqual([
      "fraction",
      "goalMinutes",
      "hasGoal",
      "met",
      "seconds",
    ]);
  });

  it("titles a day with its time, its goal and whether it was met", () => {
    expect(dayMarkTitle(dayMark({ content: at(2400), goalMinutes: 120 }))).toBe("40m of a 2h goal");
    expect(dayMarkTitle(dayMark({ content: at(9000), goalMinutes: 120 }))).toBe(
      "2h 30m of a 2h goal · goal met"
    );
    expect(dayMarkTitle(dayMark({ content: at(2400), goalMinutes: null }))).toBe(
      "40m focus · no goal, measured against 2h"
    );
  });
});

describe("monthTotals", () => {
  const mark = (seconds: number, fraction: number): DayMark => ({
    seconds,
    goalMinutes: 120,
    hasGoal: true,
    fraction,
    met: fraction >= 1,
  });
  it("sums each month's marked days and lists their fractions oldest first", () => {
    const days = ["2025-12-31", "2026-01-02", "2026-01-05", "2026-01-09", "2026-03-01"];
    const marks = new Map([
      ["2025-12-31", mark(7200, 1)],
      ["2026-01-05", mark(3600, 0.5)],
      ["2026-01-02", mark(600, 0.08)],
      ["2026-03-01", mark(51600, 1)],
    ]);
    const totals = monthTotals(days, 2026, marks);
    expect(totals).toHaveLength(12);
    // 9 January has no mark yet: it adds nothing.
    expect(totals[0]).toEqual({ seconds: 4200, fractions: [0.08, 0.5] });
    expect(totals[1]).toEqual({ seconds: 0, fractions: [] });
    expect(totals[2]).toEqual({ seconds: 51600, fractions: [1] });
    expect(shortDuration(totals[2].seconds)).toBe("14h 20m");
    // Another year's day stays out.
    expect(monthTotals(days, 2025, marks)[11]).toEqual({ seconds: 7200, fractions: [1] });
  });
});
