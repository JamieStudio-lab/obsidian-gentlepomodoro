import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";
import { TFile } from "obsidian";
// The recording Notice, imported from the mock by path so `tsc` sees its
// `shown` list (tests/settingTab.test.ts explains why this is the same module).
import { Notice } from "../__mocks__/obsidian";
import {
  appendToLog,
  effectiveFocusBaseSeconds,
  lastLogLine,
  shouldFireGoalNotice,
  taskLinkAfterMove,
  LogManager,
} from "../logManager";
import { convertLogContent, scanLogAnomalies } from "../logConvert";
import {
  UNFINISHED_SESSIONS_KEY,
  UNWRITTEN_LINES_KEY,
  UNWRITTEN_LINE_NOTICE,
  readUnwrittenLines,
  type RecoveryAnswer,
} from "../sessionRecovery";
import { DEVICE_NAME_KEY, saveDeviceName } from "../deviceStorage";
import { memoryStorage } from "./memoryStorage";
import { formatLogLine, parseFocusTotalSeconds, parseLogLine, type SessionLog } from "../logLine";
import type GentlePomoPlugin from "../main";
import { FocusNoteStore, type FocusNoteHooks, type FocusNoteTarget } from "../focusNote";
import type { MomentLike } from "../momentTypes";
import { fakeVault, linkCache, type FakeVault } from "./fakeVault";
import { ZERO_SESSION_ID, offsetAt, zeroSessionIds } from "./logTail";

// Minimal moment-like stub with what logLine.ts uses. UTC throughout, so test
// output doesn't depend on the host timezone; `locale` is recorded but, like
// the "en" moment stamp asks for, formats in ASCII.
class TestMoment implements MomentLike {
  constructor(public date: Date) {}

  format(fmt: string): string {
    const pad = (n: number, len = 2) => String(n).padStart(len, "0");
    return fmt
      .replace("YYYY", String(this.date.getUTCFullYear()))
      .replace("MM", pad(this.date.getUTCMonth() + 1))
      .replace("DD", pad(this.date.getUTCDate()))
      .replace("HH", pad(this.date.getUTCHours()))
      .replace("mm", pad(this.date.getUTCMinutes()))
      .replace("ss", pad(this.date.getUTCSeconds()));
  }

  diff(other: MomentLike): number {
    return this.date.getTime() - other.valueOf();
  }
  valueOf(): number {
    return this.date.getTime();
  }
  hour(): number {
    return this.date.getUTCHours();
  }
  // UTC throughout: a tail's Offset is 0.
  utcOffset(): number {
    return 0;
  }
  clone(): MomentLike {
    return new TestMoment(new Date(this.date.getTime()));
  }
  locale(_: string): MomentLike {
    return this;
  }
  subtract(n: number, unit: string): MomentLike {
    const ms = unit.startsWith("h") ? n * 3_600_000 : unit.startsWith("d") ? n * 86_400_000 : n;
    return new TestMoment(new Date(this.date.getTime() - ms));
  }
  startOf(_: string): MomentLike {
    return this;
  }
  endOf(_: string): MomentLike {
    return this;
  }
  add(_n: number, _u: string): MomentLike {
    return this;
  }
  isBefore(): boolean {
    return false;
  }
  isSame(): boolean {
    return false;
  }
  isSameOrBefore(): boolean {
    return false;
  }
}

const m = (iso: string) => new TestMoment(new Date(`${iso}Z`));

const focus = (overrides: Partial<SessionLog> = {}): SessionLog => ({
  mode: "focus",
  taskName: "Write docs",
  taskPath: "Projects/Docs.md",
  scheduledDurationMinutes: 25,
  startTime: m("2025-12-23T10:00:00"),
  endTime: m("2025-12-23T10:25:00"),
  pauses: [],
  status: "finished",
  ...overrides,
});

// The schema users' Dataview queries are pinned to. 0.6.9 moved every field
// into brackets (version 2) — the names, their order and the value text are
// version 1's, with Overtime added at the end of a focus line.
describe("formatLogLine — focus (version 2)", () => {
  it("formats a finished focus session with task link and ID", () => {
    expect(formatLogLine(focus({ taskId: "abc123" }))).toBe(
      "- 🍅 Focus [Task:: [[Projects/Docs.md|Write docs]]] [ID:: abc123] " +
        "[Start:: 2025-12-23 10:00:00] [End:: 2025-12-23 10:25:00] " +
        "[Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] " +
        "[Overtime:: 0]"
    );
  });

  it("omits ID when not present", () => {
    const line = formatLogLine(focus());
    expect(line).not.toContain("ID::");
    expect(line).toContain("[Task:: [[Projects/Docs.md|Write docs]]] [Start:: ");
  });

  it("uses plain text instead of wiki-link when no path is given", () => {
    expect(formatLogLine(focus({ taskPath: undefined }))).toContain("[Task:: Write docs] [Start::");
  });

  it("writes 'No Task' for an unlinked session", () => {
    expect(formatLogLine(focus({ taskName: "No Task", taskPath: undefined }))).toContain(
      "[Task:: No Task] [Start::"
    );
    expect(formatLogLine(focus({ taskName: "", taskPath: undefined }))).toContain(
      "[Task:: No Task] [Start::"
    );
  });

  it("links a task that is literally called 'No Task' (unlinked is no path, not a name)", () => {
    expect(formatLogLine(focus({ taskName: "No Task", taskId: "abc123" }))).toContain(
      "[Task:: [[Projects/Docs.md|No Task]]] [ID:: abc123]"
    );
  });

  it("subtracts pause duration from Total", () => {
    const line = formatLogLine(
      focus({
        endTime: m("2025-12-23T10:30:00"), // 30 minutes wall-clock
        pauses: [{ start: m("2025-12-23T10:10:00"), end: m("2025-12-23T10:15:00") }], // 5 min paused
      })
    );
    // 30 min - 5 min pause = 25 min = 1500s
    expect(line).toContain("[Total:: 1500]");
  });

  it("serializes pause intervals as JSON array of formatted ranges", () => {
    const line = formatLogLine(
      focus({
        endTime: m("2025-12-23T10:30:00"),
        pauses: [{ start: m("2025-12-23T10:10:00"), end: m("2025-12-23T10:15:00") }],
      })
    );
    expect(line).toContain('[Pauses:: ["2025-12-23 10:10:00 - 2025-12-23 10:15:00"]]');
  });

  it("emits 'cancelled' status when set", () => {
    expect(formatLogLine(focus({ status: "cancelled" }))).toContain("[Status:: cancelled]");
  });

  it("works Total out from the written seconds, so a line balances exactly", () => {
    // 10:00:00.900 → 10:25:00.100 is 1499.2 s, and up to 0.6.8 it read 1499
    // beside a Start and End 1500 s apart. A pause cut the same way.
    expect(
      formatLogLine(
        focus({
          startTime: m("2025-12-23T10:00:00.900"),
          endTime: m("2025-12-23T10:25:00.100"),
        })
      )
    ).toContain("[Total:: 1500]");
    expect(
      formatLogLine(
        focus({
          startTime: m("2025-12-23T10:00:00.900"),
          endTime: m("2025-12-23T10:30:00.100"),
          pauses: [{ start: m("2025-12-23T10:10:00.100"), end: m("2025-12-23T10:15:00.900") }],
        })
      )
    ).toContain("[Total:: 1500]");
  });

  it("never writes a negative Total (a clock stepped back mid-session)", () => {
    const line = formatLogLine(
      focus({ startTime: m("2025-12-23T10:10:00"), endTime: m("2025-12-23T09:00:00") })
    );
    expect(line).toContain("[Total:: 0]");
  });

  it("writes the overtime it is given, in whole seconds and never below 0", () => {
    expect(formatLogLine(focus({ overtimeSeconds: 312.9 }))).toMatch(/\[Overtime:: 312\]$/);
    expect(formatLogLine(focus({ overtimeSeconds: -5 }))).toMatch(/\[Overtime:: 0\]$/);
    expect(formatLogLine(focus({ overtimeSeconds: Number.NaN }))).toMatch(/\[Overtime:: 0\]$/);
  });

  it("puts the task name through the sanitizer, tags kept", () => {
    expect(
      formatLogLine(focus({ taskName: "Read [[Some Paper]] [draft] x:: y #task/research/x" }))
    ).toContain("[Task:: [[Projects/Docs.md|Read Some Paper (draft) x: y #task/research/x]]]");
  });
});

describe("formatLogLine — break (version 2)", () => {
  const rest = (overrides: Partial<SessionLog> = {}): SessionLog => ({
    mode: "break",
    taskName: "No Task",
    scheduledDurationMinutes: 5,
    startTime: m("2025-12-23T10:25:00"),
    endTime: m("2025-12-23T10:30:00"),
    pauses: [],
    status: "finished",
    breakType: "short",
    ...overrides,
  });

  it("emits the shorter rest format with short-break Type", () => {
    expect(formatLogLine(rest())).toBe(
      "- ☕ Rest [Start:: 2025-12-23 10:25:00] [End:: 2025-12-23 10:30:00] " +
        "[Scheduled:: 300] [Total:: 300] [Type:: short-break]"
    );
  });

  it("emits long-break Type when breakType is 'long'", () => {
    expect(
      formatLogLine(
        rest({
          scheduledDurationMinutes: 15,
          startTime: m("2025-12-23T11:00:00"),
          endTime: m("2025-12-23T11:15:00"),
          breakType: "long",
        })
      )
    ).toBe(
      "- ☕ Rest [Start:: 2025-12-23 11:00:00] [End:: 2025-12-23 11:15:00] " +
        "[Scheduled:: 900] [Total:: 900] [Type:: long-break]"
    );
  });

  it("defaults to short-break when breakType is missing", () => {
    expect(formatLogLine(rest({ breakType: undefined }))).toContain("[Type:: short-break]");
  });

  it("carries no Overtime, even when given one", () => {
    expect(formatLogLine(rest({ overtimeSeconds: 60 }))).not.toContain("Overtime");
  });
});

describe("parseFocusTotalSeconds", () => {
  const v2 = (total: number, status = "finished", name = "A") =>
    `- 🍅 Focus [Task:: ${name}] [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 10:25:00] ` +
    `[Scheduled:: 1500] [Pauses:: []] [Total:: ${total}] [Status:: ${status}] [Type:: focus] [Overtime:: 0]`;
  const v1 = (total: number, status = "finished", name = "A") =>
    `- 🍅 Focus | Task:: ${name} | Start:: 2026-10-02 10:00:00 | End:: 2026-10-02 10:25:00 | ` +
    `Scheduled:: 1500 | Pauses:: [] | Total:: ${total} | Status:: ${status} | Type:: focus`;

  it("sums Total across all focus lines (version 2)", () => {
    const content = [
      v2(1500),
      "- ☕ Rest [Start:: 2026-10-02 10:25:00] [End:: 2026-10-02 10:30:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break]",
      v2(1200),
    ].join("\n");
    expect(parseFocusTotalSeconds(content)).toBe(2700);
  });

  it("sums Total across all focus lines (version 1, every earlier version)", () => {
    const content = [
      "- 🍅 Focus | Task:: A | Start:: ... | Total:: 1500 | Status:: finished",
      "- ☕ Rest | Start:: ... | Total:: 300",
      "- 🍅 Focus | Task:: B | Start:: ... | Total:: 1200 | Status:: finished",
    ].join("\n");

    expect(parseFocusTotalSeconds(content)).toBe(2700);
  });

  it("adds up a file holding both formats the same as either alone", () => {
    // The transition: today's file may start in version 1 and continue in 2.
    expect(parseFocusTotalSeconds([v1(1500), v2(1200), v1(600, "cancelled")].join("\n"))).toBe(
      2700
    );
    expect(parseFocusTotalSeconds([v2(1500), v1(1200), v2(600, "cancelled")].join("\n"))).toBe(
      2700
    );
  });

  it("reads the lines of a CRLF file", () => {
    expect(parseFocusTotalSeconds([v1(1500), v2(1200), ""].join("\r\n"))).toBe(2700);
  });

  it("reads the oldest lines too: a checkbox before the marker, no ID, no Type", () => {
    const content = [
      "- [x] 🍅 Focus | Task:: A | Start:: 2025-12-20 08:15:10 | End:: 2025-12-20 08:16:10 | Scheduled:: 1500 | Pauses:: [] | Total:: 60 | Status:: finished",
      "- [ ] ☕ Rest | Start:: 2025-12-20 21:40:00 | End:: 2025-12-20 21:40:05 | Scheduled:: 300 | Total:: 5",
    ].join("\n");
    expect(parseFocusTotalSeconds(content)).toBe(60);
  });

  it("excludes cancelled focus lines from the total (skipped sessions are forfeited)", () => {
    // Skip = discard: a skipped session's minutes count toward neither the
    // meter nor the goal notice. Stop logs `finished` and still counts.
    const content = [
      "- 🍅 Focus | Task:: A | Start:: ... | Total:: 1500 | Status:: finished",
      "- 🍅 Focus | Task:: B | Start:: ... | Total:: 600 | Status:: cancelled",
      v2(900, "cancelled"),
    ].join("\n");

    expect(parseFocusTotalSeconds(content)).toBe(1500);
  });

  it("counts focus lines without a Status:: field (hand-edited entries)", () => {
    // Only an explicit `cancelled` is excluded — manual additions keep working.
    expect(parseFocusTotalSeconds("- 🍅 Focus | Task:: A | Start:: ... | Total:: 900")).toBe(900);
    expect(parseFocusTotalSeconds("- 🍅 Focus [Task:: A] [Total:: 900]")).toBe(900);
  });

  it("reads the line's own Total and Status, not ones inside the task name", () => {
    // Up to 0.6.8 the first "Total::" anywhere won, so a task called
    // "Write report [Total:: 7]" counted 7 s, and "Status:: cancelled" in a
    // name dropped a finished session.
    for (const line of [v1, v2]) {
      expect(parseFocusTotalSeconds(line(1500, "finished", "Write report [Total:: 7]"))).toBe(1500);
      expect(parseFocusTotalSeconds(line(1500, "finished", "Triage [Status:: cancelled] x"))).toBe(
        1500
      );
    }
    expect(
      parseFocusTotalSeconds(v1(1500, "finished", "Odd | Total:: 7 | Status:: cancelled"))
    ).toBe(1500);
  });

  it("ignores rest lines and lines without a Total:: field", () => {
    const content = [
      "- ☕ Rest | Start:: ... | Total:: 300",
      "- ☕ Rest [Start:: 2026-10-02 10:25:00] [Total:: 300]",
      "Some notes here.",
      "A line that mentions 🍅 Focus | Total:: 900 but is not a session",
      "- 🍅 Focus | Task:: A | Status:: cancelled", // no Total::
    ].join("\n");

    expect(parseFocusTotalSeconds(content)).toBe(0);
  });

  it("returns 0 for empty content", () => {
    expect(parseFocusTotalSeconds("")).toBe(0);
  });
});

describe("shouldFireGoalNotice", () => {
  const TODAY = "2025-05-18";

  it("fires when seconds cross the goal and notice hasn't fired today", () => {
    expect(shouldFireGoalNotice(7200, 120, true, null, TODAY)).toBe(true);
    expect(shouldFireGoalNotice(7200, 120, true, "2025-05-17", TODAY)).toBe(true);
  });

  it("does NOT fire when goal is 0 (disabled)", () => {
    expect(shouldFireGoalNotice(99999, 0, true, null, TODAY)).toBe(false);
  });

  it("does NOT fire when notice is disabled", () => {
    expect(shouldFireGoalNotice(7200, 120, false, null, TODAY)).toBe(false);
  });

  it("does NOT fire when below the threshold", () => {
    expect(shouldFireGoalNotice(7199, 120, true, null, TODAY)).toBe(false);
  });

  it("does NOT fire when already fired today (date matches)", () => {
    expect(shouldFireGoalNotice(7200, 120, true, TODAY, TODAY)).toBe(false);
  });

  it("fires again on the next day even if lastGoalHitDate is set", () => {
    // lastGoalHitDate is yesterday, today is new -> fires
    expect(shouldFireGoalNotice(7200, 120, true, "2025-05-17", TODAY)).toBe(true);
  });
});

describe("effectiveFocusBaseSeconds", () => {
  const TODAY = "2025-05-18";

  it("counts a base fetched today", () => {
    expect(effectiveFocusBaseSeconds(7200, TODAY, TODAY)).toBe(7200);
  });

  it("zeroes a base fetched yesterday (app kept open across midnight)", () => {
    expect(effectiveFocusBaseSeconds(7200, "2025-05-17", TODAY)).toBe(0);
  });

  it("zeroes a base that was never fetched", () => {
    expect(effectiveFocusBaseSeconds(0, null, TODAY)).toBe(0);
    expect(effectiveFocusBaseSeconds(7200, null, TODAY)).toBe(0);
  });

  it("keeps yesterday's total from firing a spurious day-2 goal notice", () => {
    // Day 1: 3h focused, 2h goal hit, lastGoalHitDate = day 1. The app stays
    // open across midnight, so the cached base still holds day 1's total when
    // day 2's first short session starts. Unguarded, 10800 + 60 crossed the
    // goal and lastGoalHitDate !== today, so the notice fired spuriously.
    const staleBase = 10800;
    const liveSeconds = 60;
    const current = effectiveFocusBaseSeconds(staleBase, "2025-05-17", TODAY) + liveSeconds;
    expect(shouldFireGoalNotice(current, 120, true, "2025-05-17", TODAY)).toBe(false);
  });

  it("still fires once the fresh fetch crosses the goal for real", () => {
    // Later on day 2 the refetched base is today's own total and the goal is
    // genuinely met — the notice must not have been consumed by the rollover.
    expect(effectiveFocusBaseSeconds(7200, TODAY, TODAY)).toBe(7200);
    expect(shouldFireGoalNotice(7200, 120, true, "2025-05-17", TODAY)).toBe(true);
  });
});

describe("LogManager.writeLog — daily-log write robustness", () => {
  // logManager.ts uses Obsidian's global `moment`; stub it to a fixed instant so
  // the log filename and formatted line are deterministic. Each session ends
  // five minutes in (endSession's endAt): one under a minute writes no line.
  const FIXED = new Date("2025-12-23T10:00:00Z");
  const END = FIXED.getTime() + 5 * 60_000;

  beforeEach(() => {
    (globalThis as unknown as { moment: (at?: number) => MomentLike }).moment = (at?: number) =>
      new TestMoment(at === undefined ? FIXED : new Date(at));
    zeroSessionIds();
  });

  afterEach(() => {
    delete (globalThis as unknown as { moment?: () => MomentLike }).moment;
    vi.restoreAllMocks();
  });

  // A finished short-break session avoids the focus-only task-name refresh path,
  // keeping the test focused on the file write.
  const runBreakSession = async (vault: unknown) => {
    const plugin = {
      settings: { logFolderPath: "Logs" },
      app: { vault },
    } as unknown as GentlePomoPlugin;
    const lm = new LogManager(plugin);
    lm.startSession("break", "No Task", 5, undefined, undefined, "short");
    await lm.endSession("finished", { endAt: END });
  };

  // With the tail 0.7.0 writes on every line LogManager writes: this end
  // says nothing of how it ended, and TestMoment is UTC.
  const expectedLine =
    "- ☕ Rest [Start:: 2025-12-23 10:00:00] [End:: 2025-12-23 10:05:00] " +
    "[Scheduled:: 300] [Total:: 300] [Type:: short-break] " +
    `[Session:: ${ZERO_SESSION_ID}] [StartedBy:: start] [Offset:: 0]`;

  it("appends through Vault.process when the file is in the index (F39)", async () => {
    const file = Object.assign(new TFile(), {
      path: "Logs/2025-12-23-gentle-pomodoro-log.md",
    });
    let content = "- earlier line";
    const process = vi.fn((_: TFile, fn: (data: string) => string) => {
      content = fn(content);
      return Promise.resolve(content);
    });
    const append = vi.fn();
    const adapterAppend = vi.fn();
    const vault = {
      adapter: { exists: vi.fn().mockResolvedValue(true), append: adapterAppend },
      getAbstractFileByPath: vi.fn().mockReturnValue(file),
      process,
      append,
      create: vi.fn(),
      createFolder: vi.fn(),
    };

    await runBreakSession(vault);

    expect(process).toHaveBeenCalledTimes(1);
    expect(content).toBe(`- earlier line\n${expectedLine}\n`);
    expect(append).not.toHaveBeenCalled();
    expect(adapterAppend).not.toHaveBeenCalled();
  });

  it("falls back to the adapter when the index lags the filesystem", async () => {
    // Index says "no such file" but create() rejects "already exists" because the
    // file is on disk — the old adapter.exists()+getAbstractFileByPath() mix
    // dropped the session here. We must fall back to adapter.append.
    const adapterAppend = vi.fn().mockResolvedValue(undefined);
    const vault = {
      adapter: {
        exists: vi.fn().mockResolvedValue(true),
        read: vi.fn().mockResolvedValue("- earlier line"),
        append: adapterAppend,
      },
      getAbstractFileByPath: vi.fn().mockReturnValue(null),
      append: vi.fn(),
      create: vi.fn().mockRejectedValue(new Error("File already exists.")),
      createFolder: vi.fn(),
    };

    await runBreakSession(vault);

    expect(adapterAppend).toHaveBeenCalledWith(
      "Logs/2025-12-23-gentle-pomodoro-log.md",
      `\n${expectedLine}\n`
    );
  });

  it("creates a new file ending in a line break (F39)", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const vault = {
      adapter: { exists: vi.fn().mockResolvedValue(true), append: vi.fn() },
      getAbstractFileByPath: vi.fn().mockReturnValue(null),
      append: vi.fn(),
      create,
      createFolder: vi.fn(),
    };

    await runBreakSession(vault);

    expect(create).toHaveBeenCalledWith(
      "Logs/2025-12-23-gentle-pomodoro-log.md",
      `${expectedLine}\n`
    );
  });

  it("creates the log folder when missing", async () => {
    const createFolder = vi.fn().mockResolvedValue(undefined);
    const vault = {
      adapter: { exists: vi.fn().mockResolvedValue(false), append: vi.fn() },
      getAbstractFileByPath: vi.fn().mockReturnValue(null),
      append: vi.fn(),
      create: vi.fn().mockResolvedValue(undefined),
      createFolder,
    };

    await runBreakSession(vault);

    expect(createFolder).toHaveBeenCalledWith("Logs");
  });

  it("invalidates the plugin focus-total TTL when a focus line lands", async () => {
    // The goal notice fires from the refetch landing; this invalidation is what
    // makes that refetch happen at the session boundary (with the end bell)
    // instead of up to a TTL later.
    const invalidate = vi.fn();
    const vault = {
      adapter: { exists: vi.fn().mockResolvedValue(true), append: vi.fn() },
      getAbstractFileByPath: vi.fn().mockReturnValue(null),
      append: vi.fn(),
      create: vi.fn().mockResolvedValue(undefined),
      createFolder: vi.fn(),
    };
    const plugin = {
      settings: { logFolderPath: "Logs" },
      app: { vault },
      invalidateFocusTotalCache: invalidate,
    } as unknown as GentlePomoPlugin;
    const lm = new LogManager(plugin);

    // A skipped (cancelled) focus session invalidates too — its line is still
    // written, and the prompt refetch is what drops the forfeited minutes from
    // the meter right away.
    lm.startSession("focus", "No Task", 25);
    await lm.endSession("cancelled", { endAt: END });
    expect(invalidate).toHaveBeenCalledTimes(1);

    // Break sessions don't touch the focus-total caches.
    lm.startSession("break", "No Task", 5, undefined, undefined, "short");
    await lm.endSession("finished", { endAt: END });
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("does not throw out of endSession when every write attempt fails", async () => {
    // A write failure must not break the timer state machine — endSession resolves.
    const vault = {
      adapter: {
        exists: vi.fn().mockResolvedValue(true),
        read: vi.fn().mockResolvedValue(""),
        append: vi.fn().mockRejectedValue(new Error("disk full")),
      },
      getAbstractFileByPath: vi.fn().mockReturnValue(null),
      append: vi.fn(),
      create: vi.fn().mockRejectedValue(new Error("File already exists.")),
      createFolder: vi.fn(),
    };

    Notice.shown.length = 0;
    await expect(runBreakSession(vault)).resolves.toBeUndefined();
    expect(Notice.shown.some((s) => s.includes("couldn't write the session log"))).toBe(true);
  });
});

describe("appendToLog and lastLogLine (F39)", () => {
  it("adds a line break in front only when the text does not end in one", () => {
    expect(appendToLog("", ["a"])).toBe("a\n");
    expect(appendToLog("x", ["a"])).toBe("x\na\n");
    // A file an editor or sync tool ended with a line break: no blank line.
    expect(appendToLog("x\n", ["a"])).toBe("x\na\n");
  });

  it("keeps a CRLF file CRLF, lines and ending alike", () => {
    expect(appendToLog("x\r\n", ["a", "b"])).toBe("x\r\na\r\nb\r\n");
    expect(appendToLog("x\r\ny", ["a"])).toBe("x\r\ny\r\na\r\n");
  });

  it("joins several lines with the file's line ending, and adds nothing for none", () => {
    expect(appendToLog("x", ["a", "b"])).toBe("x\na\nb\n");
    expect(appendToLog("x", [])).toBe("x");
  });

  it("finds the last line that is not blank", () => {
    expect(lastLogLine("a\nb\n\n")).toBe("b");
    expect(lastLogLine("a\r\nb\r\n")).toBe("b");
    expect(lastLogLine("\n \n")).toBeNull();
  });
});

describe("LogManager — writing the log through failures (F38, F53)", () => {
  // A disk and an index that can disagree, as on mobile and after a sync:
  // `indexed` is what getAbstractFileByPath sees, `disk` what the adapter
  // does. create() is exists-then-write, as Obsidian's is.
  const PATH = "Logs/2026-10-02-gentle-pomodoro-log.md";
  const FIXED = new Date("2026-10-02T10:00:00Z");

  beforeEach(() => {
    (globalThis as unknown as { moment: (at?: number) => MomentLike }).moment = (at?: number) =>
      new TestMoment(at === undefined ? FIXED : new Date(at));
    Notice.shown.length = 0;
    zeroSessionIds();
  });
  afterEach(() => {
    delete (globalThis as unknown as { moment?: () => MomentLike }).moment;
    vi.restoreAllMocks();
  });

  function disk(files: Record<string, string> = {}, indexed: string[] = Object.keys(files)) {
    const contents = new Map(Object.entries(files));
    const index = new Set(indexed);
    const fileAt = (path: string) => Object.assign(new TFile(), { path });
    const vault = {
      contents,
      index,
      getAbstractFileByPath: (path: string) => (index.has(path) ? fileAt(path) : null),
      process: vi.fn((file: TFile, fn: (data: string) => string) => {
        const next = fn(contents.get(file.path) ?? "");
        contents.set(file.path, next);
        return Promise.resolve(next);
      }),
      create: vi.fn((path: string, data: string) => {
        if (contents.has(path)) return Promise.reject(new Error("File already exists."));
        contents.set(path, data);
        index.add(path);
        return Promise.resolve(fileAt(path));
      }),
      createFolder: vi.fn((_path: string) => Promise.resolve()),
      adapter: {
        exists: vi.fn((path: string) => Promise.resolve(path === "Logs" || contents.has(path))),
        read: vi.fn((path: string) => Promise.resolve(contents.get(path) ?? "")),
        append: vi.fn((path: string, data: string) => {
          contents.set(path, (contents.get(path) ?? "") + data);
          return Promise.resolve();
        }),
      },
    };
    return vault;
  }

  function manager(vault: unknown, storage = memoryStorage()) {
    const plugin = {
      settings: { logFolderPath: "Logs", dayStartHour: 0 },
      app: { vault },
      invalidateFocusTotalCache: vi.fn(),
    } as unknown as GentlePomoPlugin;
    return { lm: new LogManager(plugin, { storage, plannedMs: () => null }), storage, plugin };
  }

  /** A five-minute break, ended `minute` minutes past 10:00. */
  async function breakEndingAt(lm: LogManager, minute: number) {
    const start = FIXED.getTime() + (minute - 5) * 60_000;
    (globalThis as unknown as { moment: (at?: number) => MomentLike }).moment = (at?: number) =>
      new TestMoment(new Date(at === undefined ? start : at));
    lm.startSession("break", "No Task", 5, undefined, undefined, "short");
    await lm.endSession("finished", { endAt: start + 5 * 60_000 });
  }
  const restLine = (minute: number) =>
    `- ☕ Rest [Start:: 2026-10-02 10:${String(minute - 5).padStart(2, "0")}:00] ` +
    `[End:: 2026-10-02 10:${String(minute).padStart(2, "0")}:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break] ` +
    `[Session:: ${ZERO_SESSION_ID}] [StartedBy:: start] [Offset:: 0]`;

  it("keeps a CRLF file CRLF when it appends to it", async () => {
    const vault = disk({ [PATH]: "- earlier\r\n" });
    await breakEndingAt(manager(vault).lm, 10);
    expect(vault.contents.get(PATH)).toBe(`- earlier\r\n${restLine(10)}\r\n`);
  });

  it("does not append a line a timed-out create has already written (F38)", async () => {
    // The create's write landed, then the adapter's 60 s kill rejected it.
    // The fallback used to append the same line again, counting it twice.
    const vault = disk();
    vault.create.mockImplementationOnce((path: string, data: string) => {
      vault.contents.set(path, data);
      return Promise.reject(new Error("File system operation timed out."));
    });
    await breakEndingAt(manager(vault).lm, 10);
    expect(vault.adapter.append).not.toHaveBeenCalled();
    expect(vault.contents.get(PATH)).toBe(`${restLine(10)}\n`);
  });

  it("does not append a split session's lines a timed-out create has already written (F38)", async () => {
    // A split session writes its lines as one block. The fallback has to
    // compare the block's LAST line with the file's; compared by its first,
    // a block that landed reads as missing and is appended a second time.
    const vault = disk();
    vault.create.mockImplementationOnce((path: string, data: string) => {
      vault.contents.set(path, data);
      return Promise.reject(new Error("File system operation timed out."));
    });
    const { lm, plugin } = manager(vault);
    plugin.settings.taskSwitchLogging = "split";
    let now = FIXED.getTime();
    (globalThis as unknown as { moment: (at?: number) => MomentLike }).moment = (at?: number) =>
      new TestMoment(new Date(at === undefined ? now : at));
    lm.startSession("focus", "Task A", 25);
    now += 10 * 60_000;
    lm.updateTask("Task B");
    now += 15 * 60_000;
    expect(await lm.endSession("finished", { endAt: now })).toBe(true);

    const written = (vault.contents.get(PATH) ?? "").split("\n").filter((line) => line !== "");
    expect(written.map((line) => parseLogLine(line)?.task?.name)).toEqual(["Task A", "Task B"]);
    expect(vault.adapter.append).not.toHaveBeenCalled();
  });

  it("falls back only when the file is there: any other failure keeps the line", async () => {
    const vault = disk();
    vault.create.mockImplementationOnce(() => Promise.reject(new Error("EACCES")));
    const { lm, storage } = manager(vault);
    await breakEndingAt(lm, 10);
    expect(vault.adapter.read).not.toHaveBeenCalled();
    expect(vault.adapter.append).not.toHaveBeenCalled();
    expect(vault.contents.has(PATH)).toBe(false);
    expect(storage.load(UNWRITTEN_LINES_KEY)).toEqual([
      { path: PATH, folder: "Logs", lines: [restLine(10)], focus: false },
    ]);
  });

  it("keeps a line that cannot be written, says so, and puts the line in the console (F53)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const vault = disk();
    vault.create.mockImplementation(() => Promise.reject(new Error("EACCES")));
    const { lm, storage } = manager(vault);
    await breakEndingAt(lm, 10);

    expect(Notice.shown).toEqual([UNWRITTEN_LINE_NOTICE]);
    expect(String(error.mock.calls[0]?.[0])).toContain(restLine(10));
    expect(readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY))).toHaveLength(1);
  });

  it("writes a kept line before the next one, and forgets it once written", async () => {
    const vault = disk();
    vault.create.mockImplementationOnce(() => Promise.reject(new Error("EACCES")));
    const { lm, storage } = manager(vault);
    await breakEndingAt(lm, 10);
    await breakEndingAt(lm, 20);

    expect(vault.contents.get(PATH)).toBe(`${restLine(10)}\n${restLine(20)}\n`);
    expect(storage.load(UNWRITTEN_LINES_KEY)).toBeNull();
    expect(Notice.shown).toContain(
      "Gentle pomodoro: wrote 1 session line(s) that couldn't be written earlier."
    );
  });

  it("writes kept lines at the next start, from this device's storage", async () => {
    const storage = memoryStorage();
    const failing = disk();
    failing.create.mockImplementation(() => Promise.reject(new Error("EACCES")));
    await breakEndingAt(manager(failing, storage).lm, 10);

    // Obsidian restarts; the folder can be written now.
    const vault = disk();
    const written = await manager(vault, storage).lm.retryUnwrittenLines();
    expect(written).toBe(1);
    expect(vault.contents.get(PATH)).toBe(`${restLine(10)}\n`);
    expect(storage.load(UNWRITTEN_LINES_KEY)).toBeNull();
  });

  it("does not write a kept line again that landed after all", async () => {
    // A write reported as failed whose data reached the disk anyway (F38's
    // timeout): the retry finds the line in the file and leaves it there once.
    const storage = memoryStorage();
    storage.save(UNWRITTEN_LINES_KEY, [
      { path: PATH, folder: "Logs", lines: [restLine(10), restLine(20)], focus: false },
    ]);
    const vault = disk({ [PATH]: `${restLine(10)}\n` });
    expect(await manager(vault, storage).lm.retryUnwrittenLines()).toBe(2);
    expect(vault.contents.get(PATH)).toBe(`${restLine(10)}\n${restLine(20)}\n`);
  });

  it("knows a kept line that landed by its Session and Start, though a note was added since (0.7.1)", async () => {
    // The line landed on a timeout (F38) and stayed kept; another device then
    // saved a focus note on it and Sync brought that back. Matched by text,
    // the retry appended the line a second time: the session counted twice.
    const storage = memoryStorage();
    storage.save(UNWRITTEN_LINES_KEY, [
      { path: PATH, folder: "Logs", lines: [restLine(10), restLine(20)], focus: false },
    ]);
    // restLine(20) shares restLine(10)'s Session (zeroSessionIds) and differs
    // in Start, as a split session's parts do: it is still missing.
    const vault = disk({ [PATH]: `${restLine(10)} [Note:: meh · from the laptop]\n` });
    await manager(vault, storage).lm.retryUnwrittenLines();
    expect(vault.contents.get(PATH)).toBe(
      `${restLine(10)} [Note:: meh · from the laptop]\n${restLine(20)}\n`
    );
  });

  it("matches a kept line without a Session ID by its exact text, as before", async () => {
    const storage = memoryStorage();
    const bare = restLine(10).replace(/ \[Session:: [^\]]*\]/, "");
    storage.save(UNWRITTEN_LINES_KEY, [
      { path: PATH, folder: "Logs", lines: [bare], focus: false },
    ]);
    const vault = disk({ [PATH]: `${bare} #edited\n` });
    await manager(vault, storage).lm.retryUnwrittenLines();
    expect(vault.contents.get(PATH)).toBe(`${bare} #edited\n${bare}\n`);
  });

  it("runs one retry at a time: a second call while one runs joins it", async () => {
    // Startup and a session's own write can both ask at once. Two runs would
    // each take the first kept entry, and each drop one for it — so the
    // second entry was dropped without being written.
    const storage = memoryStorage();
    storage.save(UNWRITTEN_LINES_KEY, [
      { path: PATH, folder: "Logs", lines: [restLine(10)], focus: false },
      { path: PATH, folder: "Logs", lines: [restLine(20)], focus: false },
    ]);
    const vault = disk();
    const { lm } = manager(vault, storage);

    const first = lm.retryUnwrittenLines();
    const second = lm.retryUnwrittenLines();
    expect(second).toBe(first);
    expect(await Promise.all([first, second])).toEqual([2, 2]);
    expect(vault.contents.get(PATH)).toBe(`${restLine(10)}\n${restLine(20)}\n`);
    expect(storage.load(UNWRITTEN_LINES_KEY)).toBeNull();
    expect(Notice.shown).toEqual([
      "Gentle pomodoro: wrote 2 session line(s) that couldn't be written earlier.",
    ]);
    // Settled, the next call is a run of its own.
    const next = lm.retryUnwrittenLines();
    expect(next).not.toBe(first);
    expect(await next).toBe(0);
  });

  it("keeps a kept line that still fails, and still writes the new one", async () => {
    const storage = memoryStorage();
    storage.save(UNWRITTEN_LINES_KEY, [
      {
        path: "Old/2026-10-01-gentle-pomodoro-log.md",
        folder: "Old",
        lines: ["- kept"],
        focus: false,
      },
    ]);
    const vault = disk();
    vault.createFolder.mockImplementation(() => Promise.reject(new Error("read-only")));
    const { lm } = manager(vault, storage);
    await breakEndingAt(lm, 10);
    expect(vault.contents.get(PATH)).toBe(`${restLine(10)}\n`);
    expect(readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY))).toEqual([
      {
        path: "Old/2026-10-01-gentle-pomodoro-log.md",
        folder: "Old",
        lines: ["- kept"],
        focus: false,
      },
    ]);
  });

  it("never lets a retry that throws stop the session's own line", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const storage = memoryStorage();
    storage.save(UNWRITTEN_LINES_KEY, [
      { path: PATH, folder: "Logs", lines: ["- x"], focus: true },
    ]);
    const vault = disk();
    const { lm, plugin } = manager(vault, storage);
    (plugin as unknown as { invalidateFocusTotalCache: () => void }).invalidateFocusTotalCache =
      () => {
        throw new Error("gone");
      };
    await expect(lm.retryUnwrittenLines()).resolves.toBe(0);
    storage.save(UNWRITTEN_LINES_KEY, null);
    await breakEndingAt(lm, 10);
    expect(vault.contents.get(PATH)).toBe(`- x\n${restLine(10)}\n`);
  });

  it("tells the user the line will be tried again (F53)", () => {
    // The wording is the promise: the Notice is all a phone user sees, and
    // the old one sent them to check a folder that was fine.
    expect(UNWRITTEN_LINE_NOTICE).toMatch(/try again/i);
    expect(UNWRITTEN_LINE_NOTICE).not.toMatch(/check the log folder/i);
  });

  it("marks a kept focus line as focus, so today's total is read again once it lands", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const vault = disk();
    vault.create.mockImplementationOnce(() => Promise.reject(new Error("EACCES")));
    const { lm, storage } = manager(vault);
    const start = FIXED.getTime();
    lm.startSession("focus", "No Task", 25);
    await lm.endSession("finished", { endAt: start + 25 * 60_000 });
    const kept = readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY));
    expect(kept).toHaveLength(1);
    expect(kept[0].focus).toBe(true);
  });

  it("stops at the first kept entry that still fails, keeping it and the ones after it, in order", async () => {
    // Written out of order, a later line would land above an earlier one in
    // a day's file; dropped, it would be lost.
    const storage = memoryStorage();
    const first = {
      path: "Old/2026-10-01-gentle-pomodoro-log.md",
      folder: "Old",
      lines: ["- first"],
      focus: false,
    };
    const second = { path: PATH, folder: "Logs", lines: ["- second"], focus: false };
    storage.save(UNWRITTEN_LINES_KEY, [first, second]);
    const vault = disk();
    vault.createFolder.mockImplementation((path: string) =>
      path === "Old" ? Promise.reject(new Error("read-only")) : Promise.resolve()
    );
    const { lm } = manager(vault, storage);
    expect(await lm.retryUnwrittenLines()).toBe(0);
    expect(vault.contents.has(PATH)).toBe(false);
    expect(readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY))).toEqual([first, second]);
  });

  it("retries through the adapter fallback without repeating a line the file holds anywhere", async () => {
    // The file is on disk but the index lags (so create says "already
    // exists"), and another device has appended a later line since the kept
    // ones landed: the last-line check alone would append them again.
    const storage = memoryStorage();
    storage.save(UNWRITTEN_LINES_KEY, [
      { path: PATH, folder: "Logs", lines: [restLine(10), restLine(20)], focus: false },
    ]);
    const landed = `${restLine(10)}\n${restLine(20)}\n${restLine(30)}\n`;
    const vault = disk({ [PATH]: landed }, []);
    expect(await manager(vault, storage).lm.retryUnwrittenLines()).toBe(2);
    expect(vault.adapter.append).not.toHaveBeenCalled();
    expect(vault.contents.get(PATH)).toBe(landed);
  });

  it("reads today's total again once a kept focus line is written", async () => {
    const storage = memoryStorage();
    storage.save(UNWRITTEN_LINES_KEY, [
      { path: PATH, folder: "Logs", lines: ["- x"], focus: true },
    ]);
    const { lm, plugin } = manager(disk(), storage);
    await lm.retryUnwrittenLines();
    expect(plugin.invalidateFocusTotalCache).toHaveBeenCalledTimes(1);
  });

  it("does not read today's total again after a write that failed — only once the line lands", async () => {
    // A failed write put nothing on disk, so a re-read would find the old
    // total; the read belongs to the moment the kept line is written.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const vault = disk();
    vault.create.mockImplementationOnce(() => Promise.reject(new Error("EACCES")));
    const { lm, plugin } = manager(vault);
    lm.startSession("focus", "No Task", 25);
    await lm.endSession("finished", { endAt: FIXED.getTime() + 25 * 60_000 });
    expect(plugin.invalidateFocusTotalCache).not.toHaveBeenCalled();

    expect(await lm.retryUnwrittenLines()).toBe(1);
    expect(plugin.invalidateFocusTotalCache).toHaveBeenCalledTimes(1);
  });
});

describe("LogManager.refreshLoggedTaskNamesById", () => {
  // The command re-reads each logged task with a 🆔 from its line, so renames
  // reach old logs. The line also carries the 🍅 counter's count, which is not
  // a rename: up to 0.6.8 the command wrote the current count into every line.
  // It asks first (tests/taskIdentity.test.ts drives the dialog); here every
  // run is confirmed.
  const line = (name: string, id: string) =>
    `- 🍅 Focus | Task:: [[Projects/Docs.md|${name}]] | ID:: ${id} | Start:: 2026-09-30 09:00:00 | ` +
    "End:: 2026-09-30 09:25:00 | Scheduled:: 1500 | Pauses:: [] | Total:: 1500 | " +
    "Status:: finished | Type:: focus";
  const yes = () => Promise.resolve(true);
  const managerFor = (vault: FakeVault) =>
    new LogManager({
      settings: { logFolderPath: "Logs" },
      app: { vault, metadataCache: linkCache(vault) },
    } as unknown as GentlePomoPlugin);

  it("renames a line whose task was renamed, and leaves one that differs only by the count", async () => {
    const before = [
      line("Write docs", "abc123"),
      line("Write docs 🍅 4", "abc123"),
      line("Old name", "abc123"),
      line("Read paper", "def456"),
    ].join("\n");
    const vault = fakeVault({
      "Projects/Docs.md":
        "- [ ] Write docs 🍅 9 🆔 abc123 ⏳ 2026-10-01\n- [ ] Read paper 🆔 def456\n",
      "Logs/2026-09-30-gentle-pomodoro-log.md": before,
    });
    Notice.shown.length = 0;

    await managerFor(vault).refreshLoggedTaskNamesById(yes);

    expect(vault.contents["Logs/2026-09-30-gentle-pomodoro-log.md"]).toBe(
      [
        line("Write docs", "abc123"),
        line("Write docs 🍅 4", "abc123"),
        line("Write docs 🍅 9", "abc123"),
        line("Read paper", "def456"),
      ].join("\n")
    );
    expect(Notice.shown).toEqual(["Gentle pomodoro: updated 1 line(s) in 1 file(s)."]);
  });

  const v2Line = (name: string, id: string) =>
    `- 🍅 Focus [Task:: [[Projects/Docs.md|${name}]]] [ID:: ${id}] [Start:: 2026-10-02 09:00:00] ` +
    "[End:: 2026-10-02 09:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] " +
    "[Status:: finished] [Type:: focus] [Overtime:: 0]";

  it("renames version 2 lines too, each line kept in its own format", async () => {
    const vault = fakeVault({
      "Projects/Docs.md": "- [ ] Write the docs 🆔 abc123\n",
      "Logs/2026-10-02-gentle-pomodoro-log.md": [
        line("Write docs", "abc123"),
        v2Line("Write docs", "abc123"),
      ].join("\n"),
    });
    Notice.shown.length = 0;

    await managerFor(vault).refreshLoggedTaskNamesById(yes);

    expect(vault.contents["Logs/2026-10-02-gentle-pomodoro-log.md"]).toBe(
      [line("Write the docs", "abc123"), v2Line("Write the docs", "abc123")].join("\n")
    );
    expect(Notice.shown).toEqual(["Gentle pomodoro: updated 2 line(s) in 1 file(s)."]);
  });

  it("leaves a line whose name differs only by the count when the name has brackets or '::'", async () => {
    // The line holds the name sanitized — (bug), "a: b" — and the task has
    // [bug] and "a:: b". Compared raw, that read as a rename and wrote the
    // current count into the line, which is what 0.6.9 stopped.
    const vault = fakeVault({
      "Projects/Docs.md": "- [ ] Fix [bug] a:: b 🍅 9 🆔 abc123\n",
      "Logs/2026-10-02-gentle-pomodoro-log.md": v2Line("Fix (bug) a: b 🍅 4", "abc123"),
    });
    const confirm = vi.fn(yes);
    Notice.shown.length = 0;

    await managerFor(vault).refreshLoggedTaskNamesById(confirm);

    expect(vault.contents["Logs/2026-10-02-gentle-pomodoro-log.md"]).toBe(
      v2Line("Fix (bug) a: b 🍅 4", "abc123")
    );
    expect(vault.writes).toEqual([]);
    expect(confirm).not.toHaveBeenCalled();
    expect(Notice.shown).toEqual(["Gentle pomodoro: no task names to update."]);
  });

  it("leaves a version 1 line's raw brackets alone unless the task was renamed", async () => {
    // Older versions wrote the name raw. Read as written it never matched the
    // sanitized task name, so every such line took the current count.
    const vault = fakeVault({
      "Projects/Docs.md": "- [ ] Fix [bug] a:: b 🍅 9 🆔 abc123\n- [ ] Read [[P]] now 🆔 def456\n",
      "Logs/2026-09-30-gentle-pomodoro-log.md": [
        line("Fix [bug] a:: b 🍅 4", "abc123"),
        line("Read [[P]] 🍅 2", "def456"),
      ].join("\n"),
    });
    Notice.shown.length = 0;

    await managerFor(vault).refreshLoggedTaskNamesById(yes);

    expect(vault.contents["Logs/2026-09-30-gentle-pomodoro-log.md"]).toBe(
      [line("Fix [bug] a:: b 🍅 4", "abc123"), line("Read P now", "def456")].join("\n")
    );
    expect(Notice.shown).toEqual(["Gentle pomodoro: updated 1 line(s) in 1 file(s)."]);
  });
});

describe("LogManager.updateLoggedTaskName — both formats", () => {
  const v1 = (name: string, id: string) =>
    `- 🍅 Focus | Task:: [[Projects/Docs.md|${name}]] | ID:: ${id} | Start:: 2026-09-30 09:00:00 | ` +
    "End:: 2026-09-30 09:25:00 | Scheduled:: 1500 | Pauses:: [] | Total:: 1500 | Status:: finished | Type:: focus";
  const v2 = (name: string, id: string) =>
    `- 🍅 Focus [Task:: [[Projects/Docs.md|${name}]]] [ID:: ${id}] [Start:: 2026-10-02 09:00:00] ` +
    "[End:: 2026-10-02 09:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] " +
    "[Status:: finished] [Type:: focus] [Overtime:: 0]";
  const REST =
    "- ☕ Rest [Start:: 2026-10-02 09:25:00] [End:: 2026-10-02 09:30:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break]";
  const LOG = "Logs/2026-10-02-gentle-pomodoro-log.md";

  const rename = async (before: string[], name: string) => {
    const vault = fakeVault({ "Projects/Docs.md": "", [LOG]: before.join("\n") });
    const plugin = {
      settings: { logFolderPath: "Logs" },
      app: { vault, metadataCache: linkCache(vault) },
    } as unknown as GentlePomoPlugin;
    await new LogManager(plugin).updateLoggedTaskName({
      taskId: "abc123",
      name,
      taskPath: "Projects/Docs.md",
      createdDate: null,
      line: `- [ ] ${name} 🆔 abc123`,
      copies: [],
    });
    return vault.contents[LOG].split("\n");
  };

  it("rewrites the 🆔's lines in their own format and nothing else", async () => {
    const after = await rename(
      [
        v1("Old", "abc123"),
        v2("Old", "abc123"),
        v1("Other", "def456"),
        v2("Other", "abc1234"),
        REST,
      ],
      "New name"
    );
    expect(after).toEqual([
      v1("New name", "abc123"),
      v2("New name", "abc123"),
      v1("Other", "def456"),
      v2("Other", "abc1234"),
      REST,
    ]);
  });

  it("writes the name through the sanitizer, and '$' patterns as they are", async () => {
    const after = await rename(
      [v1("Old", "abc123"), v2("Old", "abc123")],
      "Read [[P]] [x] $& $1 a:: b"
    );
    expect(after).toEqual([
      v1("Read P (x) $& $1 a: b", "abc123"),
      v2("Read P (x) $& $1 a: b", "abc123"),
    ]);
  });

  it("keeps the link when the new name is 'No Task' (unlinked is no path)", async () => {
    const after = await rename([v2("Old", "abc123")], "No Task");
    expect(after).toEqual([v2("No Task", "abc123")]);
  });

  // A 0.7.0 line: every rewrite changes the Task value by its span alone, so
  // the tail after it stays byte for byte (0.7.0).
  const TAIL =
    " [Session:: s7k2m9qx4w] [StartedBy:: auto] [EndedBy:: stop] [Planned:: 1800] [Cycle:: 2] [Offset:: -240] [Slept:: 60] [Device:: Work laptop]";

  it("renames a 0.7.0 line's task and keeps its tail as written", async () => {
    const after = await rename([v2("Old", "abc123") + TAIL], "New name");
    expect(after).toEqual([v2("New name", "abc123") + TAIL]);
  });

  // 0.7.1: the focus note is the tail's last field, and every rewrite here
  // touches the Task value alone.
  const NOTED = `${TAIL} [Note:: meh · stuck on (refs) / ＃idea | 50%]`;

  it("renames a line with a focus note and keeps the note byte for byte", async () => {
    const after = await rename([v2("Old", "abc123") + NOTED, REST], "New [name]");
    expect(after).toEqual([v2("New (name)", "abc123") + NOTED, REST]);
    const moved = taskLinkAfterMove(
      v2("Old", "abc123") + NOTED,
      "Projects/Docs.md",
      "Done/Docs.md"
    );
    expect(moved).toBe(
      v2("Old", "abc123").replace("[[Projects/Docs.md|", "[[Done/Docs.md|") + NOTED
    );
  });

  it("leaves a 0.7.0 line alone in Convert and Check, and its tail through a moved note", () => {
    const file = `${v2("Old", "abc123")}${TAIL}\n${REST} [Session:: s3n8d1wa2b] [StartedBy:: auto] [EndedBy:: time-up] [Planned:: 300] [Offset:: -240]\n`;
    const converted = convertLogContent(file);
    expect(converted.content).toBe(file);
    expect(converted.counts.alreadyV2).toBe(2);
    // Check holds the tail to its line: TAIL's 60 s of Slept needs a pause to
    // lie in, and `Pauses:: []` has none — what a 0.6.9 Fix can leave.
    expect(scanLogAnomalies([{ path: LOG, content: file }]).map((a) => a.kind)).toEqual(["slept"]);
    const paused = file.replace(
      "[Pauses:: []] [Total:: 1500]",
      '[Pauses:: ["2026-10-02 09:10:00 - 2026-10-02 09:11:00"]] [Total:: 1440]'
    );
    expect(scanLogAnomalies([{ path: LOG, content: paused }])).toEqual([]);
    const moved = taskLinkAfterMove(v2("Old", "abc123") + TAIL, "Projects/Docs.md", "Done/Docs.md");
    expect(moved.endsWith(TAIL)).toBe(true);
    expect(moved).toContain("[[Done/Docs.md|Old]]");
  });
});

describe("LogManager — the day a session is filed under (real moment)", () => {
  // The locale files register on the instance they require, so moment and its
  // locales both come through require.
  const require = createRequire(import.meta.url);
  const realMoment = require("moment") as { locale(key?: string): string };
  require("moment/locale/ar");
  realMoment.locale("en");

  let previousMoment: unknown;
  beforeEach(() => {
    const g = globalThis as unknown as { moment?: unknown };
    previousMoment = g.moment;
    g.moment = realMoment;
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (globalThis as unknown as { moment?: unknown }).moment = previousMoment;
    realMoment.locale("en");
  });

  const at = (d: number, h: number, mi: number) => vi.setSystemTime(new Date(2026, 9, d, h, mi, 0));

  function writable(files: Record<string, string> = {}, dayStartHour?: number) {
    const vault = fakeVault(files);
    const created: string[] = [];
    Object.assign(vault, {
      adapter: { exists: () => Promise.resolve(true), append: vi.fn() },
      append: (file: TFile, data: string) => {
        vault.contents[file.path] += data;
        return Promise.resolve();
      },
      create: (path: string, data: string) => {
        created.push(path);
        vault.contents[path] = data;
        return Promise.resolve();
      },
      createFolder: vi.fn(),
    });
    const plugin = {
      settings: { logFolderPath: "Logs", dayStartHour },
      app: { vault },
      invalidateFocusTotalCache: vi.fn(),
    } as unknown as GentlePomoPlugin;
    return { vault, created, lm: new LogManager(plugin) };
  }

  it.each([
    [0, "Logs/2026-10-03-gentle-pomodoro-log.md"],
    [4, "Logs/2026-10-02-gentle-pomodoro-log.md"],
    [undefined, "Logs/2026-10-03-gentle-pomodoro-log.md"],
  ])("files a session started at 01:30 with the day starting at %s in %s", async (hour, path) => {
    const { vault, created, lm } = writable({}, hour);
    at(3, 1, 30);
    lm.startSession("focus", "No Task", 25);
    at(3, 1, 55);
    await lm.endSession("finished");

    expect(created).toEqual([path]);
    // The line keeps the calendar time it started at.
    expect(vault.contents[path]).toContain(
      "[Start:: 2026-10-03 01:30:00] [End:: 2026-10-03 01:55:00]"
    );
  });

  it("names the file and stamps the line in English digits whatever the app language", async () => {
    zeroSessionIds();
    const { vault, created, lm } = writable();
    realMoment.locale("ar");
    at(2, 10, 0);
    lm.startSession("focus", "No Task", 25);
    at(2, 10, 25);
    await lm.endSession("finished", { overtimeSeconds: 0, plannedSeconds: 1500 });

    expect(created).toEqual(["Logs/2026-10-02-gentle-pomodoro-log.md"]);
    // The tail's numbers too (0.7.0): a negative Offset's digits included.
    expect(vault.contents[created[0]]).toBe(
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 10:25:00] " +
        "[Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0] " +
        `[Session:: ${ZERO_SESSION_ID}] [StartedBy:: start] [Planned:: 1500] ` +
        `[Offset:: ${offsetAt(new Date(2026, 9, 2, 10, 0))}]\n`
    );
    expect(vault.contents[created[0]]).toMatch(/^[\x20-\x7E🍅\n]*$/u);
  });

  it("writes the overtime endSession is given", async () => {
    const { vault, created, lm } = writable();
    at(2, 10, 0);
    lm.startSession("focus", "No Task", 25);
    at(2, 10, 30);
    await lm.endSession("finished", { overtimeSeconds: 300 });
    // Overtime is no longer last (0.7.0): the tail follows it.
    expect(vault.contents[created[0]]).toMatch(
      /\[Total:: 1800\] \[Status:: finished\] \[Type:: focus\] \[Overtime:: 300\] \[Session:: /
    );
  });

  const mixed = [
    "- 🍅 Focus | Task:: A | Start:: 2026-10-02 09:00:00 | End:: 2026-10-02 09:25:00 | Scheduled:: 1500 | Pauses:: [] | Total:: 1500 | Status:: finished | Type:: focus",
    "- 🍅 Focus [Task:: B] [Start:: 2026-10-02 10:00:00] [End:: 2026-10-02 10:20:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1200] [Status:: finished] [Type:: focus] [Overtime:: 0]",
    "- 🍅 Focus [Task:: C] [Start:: 2026-10-02 11:00:00] [End:: 2026-10-02 11:10:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 600] [Status:: cancelled] [Type:: focus] [Overtime:: 0]",
  ].join("\n");

  it("totals today's file whatever format its lines are in", async () => {
    const { lm } = writable({ "Logs/2026-10-02-gentle-pomodoro-log.md": mixed });
    at(2, 12, 0);
    expect(await lm.getTodayFocusSeconds()).toBe(2700);
  });

  it("reads yesterday's file for today until the day starts", async () => {
    const files = { "Logs/2026-10-02-gentle-pomodoro-log.md": mixed };
    at(3, 2, 0);
    expect(await writable(files, 4).lm.getTodayFocusSeconds()).toBe(2700);
    expect(await writable(files, 0).lm.getTodayFocusSeconds()).toBe(0);
  });

  describe("on the day 0.6.9 is installed under a language with its own digits (F4)", () => {
    // 0.6.8 named the file, and wrote Start and End, in the app language's
    // digits; Total was always English digits.
    const nativeFile = "Logs/٢٠٢٦-١٠-٠٢-gentle-pomodoro-log.md";
    const morning =
      "- 🍅 Focus | Task:: No Task | Start:: ٢٠٢٦-١٠-٠٢ ٠٩:٠٠:٠٠ | End:: ٢٠٢٦-١٠-٠٢ ٠٩:٤٥:٠٠ | " +
      "Scheduled:: 1500 | Pauses:: [] | Total:: 2700 | Status:: finished | Type:: focus";
    const afternoon =
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 13:00:00] [End:: 2026-10-02 13:25:00] " +
      "[Scheduled:: 1500] [Pauses:: []] [Total:: 1500] [Status:: finished] [Type:: focus] [Overtime:: 0]";

    it("counts the morning's file 0.6.8 named in those digits", async () => {
      const { lm } = writable({ [nativeFile]: morning });
      realMoment.locale("ar");
      at(2, 11, 0);
      expect(await lm.getTodayFocusSeconds()).toBe(2700);
    });

    it("adds it to the file the timer writes now, so the meter loses neither", async () => {
      const { lm } = writable({
        [nativeFile]: morning,
        "Logs/2026-10-02-gentle-pomodoro-log.md": afternoon,
      });
      realMoment.locale("ar");
      at(2, 14, 0);
      expect(await lm.getTodayFocusSeconds()).toBe(4200);
    });

    it("reads the English-digit file once where the language writes English digits", async () => {
      const { lm } = writable({ "Logs/2026-10-02-gentle-pomodoro-log.md": afternoon });
      at(2, 14, 0);
      expect(await lm.getTodayFocusSeconds()).toBe(1500);
    });
  });
});

describe("LogManager — how a session ends (0.6.9)", () => {
  let previousMoment: unknown;
  beforeEach(() => {
    const g = globalThis as unknown as { moment?: unknown };
    previousMoment = g.moment;
    g.moment = createRequire(import.meta.url)("moment");
    vi.useFakeTimers({ toFake: ["Date"] });
    Notice.shown.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    (globalThis as unknown as { moment?: unknown }).moment = previousMoment;
  });

  const LOG = "Logs/2026-10-02-gentle-pomodoro-log.md";
  const at = (h: number, mi: number, s = 0) => vi.setSystemTime(new Date(2026, 9, 2, h, mi, s));
  const time = (h: number, mi: number, s = 0) => new Date(2026, 9, 2, h, mi, s).getTime();

  function manager(files: Record<string, string> = {}) {
    const vault = fakeVault({ [LOG]: "", ...files });
    Object.assign(vault, {
      adapter: { exists: () => Promise.resolve(true), append: vi.fn() },
      append: (file: TFile, data: string) => {
        vault.contents[file.path] += data;
        return Promise.resolve();
      },
      create: vi.fn(),
      createFolder: vi.fn(),
    });
    const plugin = {
      settings: { logFolderPath: "Logs", dayStartHour: 0 },
      app: { vault },
      invalidateFocusTotalCache: vi.fn(),
    } as unknown as GentlePomoPlugin & { invalidateFocusTotalCache: () => void };
    const lines = () => vault.contents[LOG].split("\n").filter(Boolean);
    return { vault, plugin, lm: new LogManager(plugin), lines };
  }

  it("writes nothing under a minute and says it did not count (F59)", async () => {
    const { lm, lines } = manager();
    at(9, 0, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 0, 59);
    expect(await lm.endSession("finished")).toBe(false);
    lm.startSession("break", "No Task", 5, undefined, undefined, "short");
    at(9, 1, 30);
    expect(await lm.endSession("finished")).toBe(false);
    expect(lines()).toEqual([]);
    expect(lm.openSessionDay()).toBeNull();
  });

  it("writes a minute and says it counted; nothing open says it did not", async () => {
    const { lm, lines } = manager();
    expect(await lm.endSession("finished")).toBe(false);
    at(9, 0, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 1, 0);
    expect(await lm.endSession("finished")).toBe(true);
    expect(lines()).toHaveLength(1);
    expect(parseLogLine(lines()[0])?.values.get("Total")).toBe("60");
  });

  it("says how long the counted session's line was, for the 🍅 counter's time (0.7.4)", async () => {
    const { lm } = manager();
    expect(lm.lastLineSeconds).toBe(0);
    at(9, 0, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 10, 0);
    lm.pauseSession();
    at(9, 15, 0);
    lm.resumeSession();
    at(9, 30, 0);
    expect(await lm.endSession("finished")).toBe(true);
    // Active time, as Total has it: 30 minutes less the 5 paused.
    expect(lm.lastLineSeconds).toBe(25 * 60);

    // One that does not count leaves it alone.
    at(10, 0, 0);
    lm.startSession("focus", "No Task", 25);
    at(10, 0, 30);
    expect(await lm.endSession("finished")).toBe(false);
    expect(lm.lastLineSeconds).toBe(25 * 60);
  });

  it("with no log folder, writes nothing but a whole session still counts", async () => {
    // The 🍅 and the long-break count do not depend on keeping a log.
    const { lm, plugin, vault } = manager();
    plugin.settings.logFolderPath = "";
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 25);
    expect(await lm.endSession("finished")).toBe(true);
    expect(vault.contents[LOG]).toBe("");
  });

  it("judges a minute by active time, as Total does", async () => {
    const { lm, lines } = manager();
    at(9, 0, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 0, 40);
    lm.pauseSession();
    at(9, 30, 0);
    lm.resumeSession();
    at(9, 30, 19);
    expect(await lm.endSession("finished")).toBe(false);
    expect(lines()).toEqual([]);
  });

  it("ends at endAt: an open pause closes there, and pauses after it are cut (F3)", async () => {
    const { lm, lines } = manager();
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 10);
    lm.pauseSession();
    at(9, 15);
    lm.resumeSession();
    at(9, 20);
    lm.pauseSession();
    at(11, 0);
    await lm.endSession("finished", { endAt: time(9, 22), overtimeSeconds: 0 });
    const parsed = parseLogLine(lines()[0]);
    expect(parsed?.values.get("End")).toBe("2026-10-02 09:22:00");
    expect(parsed?.values.get("Pauses")).toBe(
      JSON.stringify([
        "2026-10-02 09:10:00 - 2026-10-02 09:15:00",
        "2026-10-02 09:20:00 - 2026-10-02 09:22:00",
      ])
    );
    expect(parsed?.values.get("Total")).toBe(String(15 * 60));
  });

  it("drops a pause that began at or after endAt", async () => {
    const { lm, lines } = manager();
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 30);
    lm.pauseSession();
    at(10, 0);
    await lm.endSession("finished", { endAt: time(9, 25) });
    const parsed = parseLogLine(lines()[0]);
    expect(parsed?.values.get("Pauses")).toBe("[]");
    expect(parsed?.values.get("Total")).toBe("1500");
  });

  it("never resumes across modes: a stray focus is dropped when a break starts (F21)", async () => {
    const { lm, lines } = manager();
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 30);
    lm.startSession("break", "No Task", 5, undefined, undefined, "short");
    at(9, 35);
    await lm.endSession("finished");
    expect(lines()).toHaveLength(1);
    expect(parseLogLine(lines()[0])).toMatchObject({ kind: "rest" });
    expect(parseLogLine(lines()[0])?.values.get("Start")).toBe("2026-10-02 09:30:00");
  });

  it("still resumes the same mode from a pause", async () => {
    const { lm, lines } = manager();
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 10);
    lm.pauseSession();
    at(9, 15);
    lm.startSession("focus", "No Task", 25);
    at(9, 30);
    await lm.endSession("finished");
    const parsed = parseLogLine(lines()[0]);
    expect(parsed?.values.get("Start")).toBe("2026-10-02 09:00:00");
    expect(parsed?.values.get("Total")).toBe("1500");
  });

  it("closes the session even when the end throws, so the next one starts fresh (F22)", async () => {
    const { lm, plugin, lines } = manager();
    plugin.invalidateFocusTotalCache = () => {
      throw new Error("boom");
    };
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 25);
    await expect(lm.endSession("finished")).rejects.toThrow("boom");
    expect(lm.openSessionDay()).toBeNull();

    plugin.invalidateFocusTotalCache = () => {};
    at(10, 0);
    lm.startSession("focus", "No Task", 25);
    at(10, 25);
    await lm.endSession("finished");
    expect(parseLogLine(lines()[1])?.values.get("Start")).toBe("2026-10-02 10:00:00");
  });

  it("logs the linked name when the task's note cannot be read (F22)", async () => {
    const { lm, vault, lines } = manager({ "Projects/Docs.md": "- [ ] Renamed 🆔 abc123\n" });
    vault.read = () => Promise.reject(new Error("File system operation timed out."));
    at(9, 0);
    lm.startSession("focus", "Write docs", 25, "Projects/Docs.md", "abc123");
    at(9, 25);
    expect(await lm.endSession("finished")).toBe(true);
    expect(parseLogLine(lines()[0])?.task?.name).toBe("Write docs");
  });

  it("discards without a trace, and knows the day an open session is filed under", async () => {
    const { lm, plugin, lines } = manager();
    vi.setSystemTime(new Date(2026, 9, 3, 1, 30));
    lm.startSession("focus", "No Task", 25);
    expect(lm.openSessionDay()).toBe("2026-10-03");
    plugin.settings.dayStartHour = 4;
    expect(lm.openSessionDay()).toBe("2026-10-02");
    lm.discardSession();
    expect(lm.openSessionDay()).toBeNull();
    expect(await lm.endSession("finished")).toBe(false);
    expect(lines()).toEqual([]);
  });
});

describe("LogManager on a real clock — what a session writes (F18, F27–F30, F32, F45–F47)", () => {
  // A real LogManager on real moment and a fake Date, writing a fake vault.
  // Until 0.6.9 nothing drove its state machine, its write or today's total
  // this way, and a mutant of each passed every test (F58).
  let previousMoment: unknown;
  beforeEach(() => {
    const g = globalThis as unknown as { moment?: unknown };
    previousMoment = g.moment;
    g.moment = createRequire(import.meta.url)("moment");
    vi.useFakeTimers({ toFake: ["Date"] });
    Notice.shown.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (globalThis as unknown as { moment?: unknown }).moment = previousMoment;
  });

  const LOG = "Logs/2026-10-02-gentle-pomodoro-log.md";
  const at = (h: number, mi: number, day = 2) => vi.setSystemTime(new Date(2026, 9, day, h, mi, 0));

  /** A vault that can make files and folders, on top of fakeVault. `created`
   *  lists every file made; `writes` (fakeVault's) every one changed. */
  function writable(files: Record<string, string> = {}, logFolderPath = "Logs") {
    const base = fakeVault(files);
    const created: string[] = [];
    const vault = Object.assign(base, {
      adapter: {
        exists: vi.fn((_path: string) => Promise.resolve(true)),
        read: (path: string) => Promise.resolve(base.contents[path] ?? ""),
        append: vi.fn((path: string, data: string) => {
          base.contents[path] = (base.contents[path] ?? "") + data;
          return Promise.resolve();
        }),
      },
      create: vi.fn((path: string, data: string) => {
        created.push(path);
        base.contents[path] = data;
        return Promise.resolve();
      }),
      createFolder: vi.fn((_path: string) => Promise.resolve()),
    });
    const plugin = {
      settings: { logFolderPath, dayStartHour: 0 },
      app: { vault, metadataCache: linkCache(base) },
      invalidateFocusTotalCache: vi.fn(),
    } as unknown as GentlePomoPlugin;
    return { vault, created, plugin, lm: new LogManager(plugin) };
  }

  /** The one session line `path` holds, read. */
  function onlyLine(vault: FakeVault, path = LOG) {
    const lines = (vault.contents[path] ?? "").split("\n").filter(Boolean);
    expect(lines).toHaveLength(1);
    return parseLogLine(lines[0]);
  }

  describe("the session state machine (F18, F27)", () => {
    it("pause then resume: Start kept, the pause listed once, Total without it", async () => {
      const { vault, lm } = writable();
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      at(10, 10);
      lm.pauseSession();
      at(10, 15);
      lm.startSession("focus", "No Task", 25); // what the engine's start() does on a resume
      at(10, 30);
      await lm.endSession("finished");

      const line = onlyLine(vault);
      expect(line?.values.get("Start")).toBe("2026-10-02 10:00:00");
      expect(line?.values.get("Pauses")).toBe('["2026-10-02 10:10:00 - 2026-10-02 10:15:00"]');
      expect(line?.values.get("Total")).toBe("1500");
    });

    it("ending while paused closes the pause at the end", async () => {
      const { vault, lm } = writable();
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      at(10, 20);
      lm.pauseSession();
      at(10, 30);
      await lm.endSession("finished");

      const line = onlyLine(vault);
      expect(line?.values.get("End")).toBe("2026-10-02 10:30:00");
      expect(line?.values.get("Pauses")).toBe('["2026-10-02 10:20:00 - 2026-10-02 10:30:00"]');
      expect(line?.values.get("Total")).toBe("1200");
    });

    it("writes the status it is given", async () => {
      // Skip hands in "cancelled", which leaves the session out of the goal.
      const { vault, lm } = writable();
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      at(10, 12);
      await lm.endSession("cancelled");
      expect(onlyLine(vault)?.values.get("Status")).toBe("cancelled");
    });

    it("a task picked mid-session is the one logged, its note and 🆔 too", async () => {
      // Start first, pick the task after: a common way to begin, and until
      // 0.6.9 only a stub had seen updateTask called.
      const { vault, lm } = writable({ "Projects/Docs.md": "- [ ] Write docs 🆔 abc123\n" });
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      lm.updateTask("Write docs", "Projects/Docs.md", "abc123");
      at(10, 25);
      await lm.endSession("finished");

      const line = onlyLine(vault);
      expect(line?.task).toMatchObject({ path: "Projects/Docs.md", name: "Write docs" });
      expect(line?.values.get("ID")).toBe("abc123");
    });
  });

  describe("the write (F30, F32, F45, F46)", () => {
    it("takes a rename made while nothing watched the note", async () => {
      // The automatic rename follows a task only while it is linked; the line
      // itself reads the name off the 🆔's line as it is written (F32).
      const { vault, lm } = writable({ "Projects/Docs.md": "- [ ] Write the docs 🆔 abc123\n" });
      at(10, 0);
      lm.startSession("focus", "Write docs", 25, "Projects/Docs.md", "abc123");
      at(10, 25);
      await lm.endSession("finished");
      expect(onlyLine(vault)?.task?.name).toBe("Write the docs");
    });

    it("files a session that crosses midnight under the day it STARTED", async () => {
      // The reviews rebuild the path from the date; 29 real sessions crossed
      // midnight, every one in its start day's file (F45).
      const { vault, created, lm } = writable();
      at(23, 50, 1);
      lm.startSession("focus", "No Task", 25);
      at(0, 15, 2);
      await lm.endSession("finished");
      expect(created).toEqual(["Logs/2026-10-01-gentle-pomodoro-log.md"]);
      expect(onlyLine(vault, created[0])?.values.get("End")).toBe("2026-10-02 00:15:00");
    });

    it("writes nothing, anywhere, with no log folder set — and the session still counts", async () => {
      // The shipped default. An empty path is the vault root to normalizePath,
      // so a missing guard wrote every session there (F46).
      const { vault, created, lm } = writable({}, "");
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      at(10, 25);
      expect(await lm.endSession("finished")).toBe(true);
      expect(created).toEqual([]);
      expect(vault.writes).toEqual([]);
      expect(vault.createFolder).not.toHaveBeenCalled();
    });

    it("keeps the line when a sync makes the folder between the check and createFolder", async () => {
      // Obsidian's createFolder checks again itself and throws "Folder already
      // exists." — the first session in a freshly synced vault (F30).
      const { vault, lm } = writable();
      vault.adapter.exists.mockResolvedValueOnce(false);
      vault.createFolder.mockRejectedValueOnce(new Error("Folder already exists."));
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      at(10, 25);
      await lm.endSession("finished");
      expect(onlyLine(vault)?.values.get("Total")).toBe("1500");
      expect(Notice.shown).toEqual([]);
    });

    it("writes no file when the folder cannot be made: the line is kept, and the user told", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { vault, created, lm } = writable();
      vault.adapter.exists.mockResolvedValue(false);
      vault.createFolder.mockRejectedValue(new Error("EACCES"));
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      at(10, 25);
      await lm.endSession("finished");
      expect(created).toEqual([]);
      expect(Notice.shown).toEqual([UNWRITTEN_LINE_NOTICE]);
    });
  });

  describe("today's total (F28, F29)", () => {
    const focusLine = (total: number) =>
      "- 🍅 Focus [Task:: No Task] [Start:: 2026-10-02 09:00:00] [End:: 2026-10-02 09:25:00] " +
      `[Scheduled:: 1500] [Pauses:: []] [Total:: ${total}] [Status:: finished] [Type:: focus] [Overtime:: 0]`;

    it("does not serve yesterday's total after midnight, even inside the cache's 30 s", async () => {
      // The plugin's tracker stamps whatever this returns as today's, so a
      // stale answer here fed yesterday's hours to the goal notice at 00:00.
      const { lm } = writable({
        "Logs/2026-10-01-gentle-pomodoro-log.md": focusLine(5400),
        [LOG]: focusLine(600),
      });
      vi.setSystemTime(new Date(2026, 9, 1, 23, 59, 50));
      expect(await lm.getTodayFocusSeconds()).toBe(5400);
      vi.setSystemTime(new Date(2026, 9, 2, 0, 0, 5));
      expect(await lm.getTodayFocusSeconds()).toBe(600);
    });

    it("reads the file again once the cache runs out, and at once after invalidateTodayTotal", async () => {
      const { vault, lm } = writable({ [LOG]: focusLine(600) });
      at(10, 0);
      expect(await lm.getTodayFocusSeconds()).toBe(600);

      // A session lands: the write invalidates, and the total is read again now.
      vault.contents[LOG] += `\n${focusLine(900)}`;
      lm.invalidateTodayTotal();
      expect(await lm.getTodayFocusSeconds()).toBe(1500);

      // Changed by hand: the cached total until the cache runs out.
      vault.contents[LOG] += `\n${focusLine(100)}`;
      expect(await lm.getTodayFocusSeconds()).toBe(1500);
      at(10, 5);
      expect(await lm.getTodayFocusSeconds()).toBe(1600);
    });

    it("a folder with no file today reads 0, and keeps reading 0 from the cache", async () => {
      const { lm, plugin } = writable({ [LOG]: focusLine(600) });
      at(10, 0);
      expect(await lm.getTodayFocusSeconds()).toBe(600);
      plugin.settings.logFolderPath = "Elsewhere";
      lm.invalidateTodayTotal();
      expect(await lm.getTodayFocusSeconds()).toBe(0);
      expect(await lm.getTodayFocusSeconds()).toBe(0);
    });
  });

  describe("the rewrites with no log folder set (F47)", () => {
    const logged =
      "- 🍅 Focus [Task:: [[Projects/A.md|Old]]] [ID:: abc123] [Start:: 2026-09-01 10:00:00] " +
      "[End:: 2026-09-01 10:25:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1500] " +
      "[Status:: finished] [Type:: focus] [Overtime:: 0]";
    const files = { "Daily/2026-09-01.md": logged, "Projects/A.md": "- [ ] New 🆔 abc123\n" };

    it("a rename writes nothing, anywhere", async () => {
      // Held twice over: the folder check, and filesInFolder, which finds no
      // folder at an empty path. Either alone holds it, so the mutant run
      // lists dropping the check as equivalent.
      const { vault, lm } = writable(files, "");
      await lm.updateLoggedTaskName({
        taskId: "abc123",
        name: "New",
        taskPath: "Projects/A.md",
        createdDate: null,
        line: "- [ ] New 🆔 abc123",
        copies: [],
      });
      expect(vault.writes).toEqual([]);
    });

    it("Refresh says so and writes nothing", async () => {
      const { vault, lm } = writable(files, "");
      const confirm = vi.fn(() => Promise.resolve(true));
      await lm.refreshLoggedTaskNamesById(confirm);
      expect(vault.writes).toEqual([]);
      expect(confirm).not.toHaveBeenCalled();
      expect(Notice.shown).toEqual(["Gentle pomodoro: log folder path is not set."]);
    });
  });
});

describe("LogManager on a real clock — the tail it writes (0.7.0)", () => {
  let previousMoment: unknown;
  beforeEach(() => {
    const g = globalThis as unknown as { moment?: unknown };
    previousMoment = g.moment;
    g.moment = createRequire(import.meta.url)("moment");
    vi.useFakeTimers({ toFake: ["Date"] });
    Notice.shown.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (globalThis as unknown as { moment?: unknown }).moment = previousMoment;
  });

  const LOG = "Logs/2026-10-02-gentle-pomodoro-log.md";
  const at = (h: number, mi: number, s = 0) => vi.setSystemTime(new Date(2026, 9, 2, h, mi, s));
  const ms = (h: number, mi: number) => new Date(2026, 9, 2, h, mi).getTime();

  /** A LogManager writing today's log in a fake vault, with this device's storage. */
  function writable(storage: ReturnType<typeof memoryStorage> | null = memoryStorage()) {
    const vault = fakeVault({ [LOG]: "" });
    Object.assign(vault, {
      adapter: { exists: () => Promise.resolve(true) },
      create: vi.fn((path: string, data: string) => {
        vault.contents[path] = data;
        return Promise.resolve();
      }),
      createFolder: () => Promise.resolve(),
    });
    const plugin = {
      settings: { logFolderPath: "Logs", dayStartHour: 0, taskSwitchLogging: "last-task" },
      app: { vault, metadataCache: linkCache(vault) },
      invalidateFocusTotalCache: vi.fn(),
    } as unknown as GentlePomoPlugin;
    const device = storage ? { storage, plannedMs: () => null } : null;
    return { vault, plugin, storage, lm: new LogManager(plugin, device) };
  }
  /** Each session line `vault` holds, read. */
  const read = (vault: FakeVault, path = LOG) =>
    (vault.contents[path] ?? "")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const parsed = parseLogLine(line);
        if (!parsed) throw new Error(`not a session line: ${line}`);
        return parsed.values;
      });
  async function focus(lm: LogManager, from: [number, number], to: [number, number]) {
    at(...from);
    lm.startSession("focus", "No Task", 25);
    at(...to);
    await lm.endSession("finished");
  }

  it("gives each session an ID of its own, minted when it opens", async () => {
    const { vault, lm } = writable();
    await focus(lm, [9, 0], [9, 25]);
    await focus(lm, [10, 0], [10, 25]);
    const [first, second] = read(vault).map((line) => line.get("Session"));
    expect(first).toMatch(/^s[0-9abcdefghjkmnpqrstvwxyz]{9}$/);
    expect(second).toMatch(/^s[0-9abcdefghjkmnpqrstvwxyz]{9}$/);
    expect(first).not.toBe(second);
  });

  it("shares one ID across a split session's lines", async () => {
    const { vault, plugin, lm } = writable();
    plugin.settings.taskSwitchLogging = "split";
    at(9, 0);
    lm.startSession("focus", "A", 25, "Projects/A.md");
    at(9, 10);
    lm.updateTask("B", "Projects/B.md");
    at(9, 25);
    await lm.endSession("finished");
    const ids = read(vault).map((line) => line.get("Session"));
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it("gives the 🍅 counter's time every part of a split session logged for the last task (0.7.4)", async () => {
    // A, then B, then A again: the log credits A with 15 minutes, and the
    // time on A's line must say the same. The last part alone was 5.
    const { vault, plugin, lm } = writable();
    plugin.settings.taskSwitchLogging = "split";
    at(9, 0);
    lm.startSession("focus", "A", 25, "Projects/A.md");
    at(9, 10);
    lm.updateTask("B", "Projects/B.md");
    at(9, 20);
    lm.updateTask("A", "Projects/A.md");
    at(9, 25);
    await lm.endSession("finished");
    expect(read(vault)).toHaveLength(3);
    expect(lm.lastLineSeconds).toBe(15 * 60);
  });

  it("gives the time to the task linked at the end, not to the last line's (review: B's minutes on A)", async () => {
    // A 10m, B 14m30s, A 30s: the last part is under a minute and is merged
    // into B's, so the last LINE is B's 15 minutes. A is owed its own 10.
    const { vault, plugin, lm } = writable();
    plugin.settings.taskSwitchLogging = "split";
    at(9, 0, 0);
    lm.startSession("focus", "A", 25, "Projects/A.md");
    at(9, 10, 0);
    lm.updateTask("B", "Projects/B.md");
    at(9, 24, 30);
    lm.updateTask("A", "Projects/A.md");
    at(9, 25, 0);
    await lm.endSession("finished");
    expect(read(vault).map((line) => line.get("Total"))).toEqual(["600", "900"]);
    expect(lm.lastLineSeconds).toBe(600);
  });

  it("keeps a 🆔 task's earlier parts when it was renamed mid-session (review)", async () => {
    const { plugin, lm } = writable();
    plugin.settings.taskSwitchLogging = "split";
    at(9, 0);
    lm.startSession("focus", "Write docs", 25, "Projects/A.md", "abc123");
    at(9, 10);
    lm.updateTask("B", "Projects/B.md");
    at(9, 15);
    lm.updateTask("Write the docs", "Projects/A.md", "abc123");
    at(9, 25);
    await lm.endSession("finished");
    expect(lm.lastLineSeconds).toBe(20 * 60);
  });

  it("keeps the parts from before a task got its 🆔 mid-session (review round 2)", async () => {
    const { plugin, lm } = writable();
    plugin.settings.taskSwitchLogging = "split";
    at(9, 0);
    lm.startSession("focus", "Write docs", 25, "Projects/A.md");
    at(9, 10);
    lm.updateTask("Other", "Projects/A.md");
    at(9, 20);
    lm.updateTask("Write docs", "Projects/A.md");
    at(9, 22);
    // The line gained a 🆔: the same task, told to the log as a rename.
    lm.updateTask("Write docs", "Projects/A.md", "abc123", true);
    at(9, 25);
    await lm.endSession("finished");
    // 10 minutes before the switch and 5 after it; "Other", same note, none.
    expect(lm.lastLineSeconds).toBe(15 * 60);
  });

  it("starts the time anew with every session that counts (review: nothing held it to that)", async () => {
    const { lm } = writable();
    at(9, 0);
    lm.startSession("focus", "A", 25, "Projects/A.md");
    at(9, 25);
    await lm.endSession("finished");
    at(10, 0);
    lm.startSession("focus", "A", 25, "Projects/A.md");
    at(10, 10);
    await lm.endSession("finished");
    expect(lm.lastLineSeconds).toBe(10 * 60);
  });

  it("says what opened a session, and a resume keeps it", async () => {
    const { vault, lm } = writable();
    at(9, 0);
    lm.startSession("focus", "No Task", 25, undefined, undefined, null, "reset");
    at(9, 5);
    lm.pauseSession();
    at(9, 6);
    lm.startSession("focus", "No Task", 25, undefined, undefined, null, "start");
    at(9, 26);
    await lm.endSession("finished");
    expect(read(vault)[0].get("StartedBy")).toBe("reset");
  });

  it("writes how it ended as the engine says, and leaves out what it does not", async () => {
    const { vault, lm } = writable();
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 30);
    await lm.endSession("finished", {
      overtimeSeconds: 300,
      endedBy: "stop",
      plannedSeconds: 1500,
      cycle: 3,
      droppedSeconds: 0,
    });
    at(10, 0);
    lm.startSession("focus", "No Task", 25);
    at(10, 25);
    await lm.endSession("finished");
    const [stopped, bare] = read(vault);
    // After the nine fields an unlinked focus has (no ID).
    expect([...stopped.keys()].slice(9)).toEqual([
      "Session",
      "StartedBy",
      "EndedBy",
      "Planned",
      "Cycle",
      "Offset",
    ]);
    expect(stopped.get("EndedBy")).toBe("stop");
    expect(stopped.get("Planned")).toBe("1500");
    expect(stopped.get("Cycle")).toBe("3");
    expect([...bare.keys()].slice(9)).toEqual(["Session", "StartedBy", "Offset"]);
  });

  it("keeps a sleep the engine paused for as Slept, and an ordinary pause as none", async () => {
    const { vault, storage, lm } = writable();
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    at(9, 30);
    // The sleep check, waking at 09:40: paused from the last tick, 09:10.
    lm.pauseSession(ms(9, 10), ms(9, 40));
    expect(storage?.load("gentle-pomodoro-open-session")).toMatchObject({
      sleeps: [[ms(9, 10), ms(9, 40)]],
    });
    at(9, 45); // resumed five minutes after waking
    lm.startSession("focus", "No Task", 25);
    at(9, 50);
    lm.pauseSession(); // a pause of the user's own
    at(9, 55);
    lm.startSession("focus", "No Task", 25);
    at(10, 0);
    await lm.endSession("finished");
    const [line] = read(vault);
    expect(line.get("Pauses")).toBe(
      JSON.stringify([
        "2026-10-02 09:10:00 - 2026-10-02 09:45:00",
        "2026-10-02 09:50:00 - 2026-10-02 09:55:00",
      ])
    );
    expect(line.get("Slept")).toBe("1800");
    expect(line.get("Total")).toBe(String(60 * 60 - 40 * 60));
  });

  it("keeps no sleep without both ends, or with a wake before the pause", async () => {
    const { vault, storage, lm } = writable();
    at(9, 0);
    lm.startSession("focus", "No Task", 25);
    lm.pauseSession(undefined, ms(9, 30));
    at(9, 5);
    lm.startSession("focus", "No Task", 25);
    lm.pauseSession(ms(9, 10), ms(9, 10));
    expect(storage?.load("gentle-pomodoro-open-session")).toMatchObject({ sleeps: [] });
    at(9, 15);
    lm.startSession("focus", "No Task", 25);
    at(9, 45);
    await lm.endSession("finished");
    expect(read(vault)[0].has("Slept")).toBe(false);
  });

  it("writes this device's name as Device, cleaned, as it is at each write", async () => {
    const { vault, storage, lm } = writable();
    if (!storage) throw new Error("no storage");
    saveDeviceName(storage, "  🍅 Work [laptop] #2 ");
    expect(storage.load(DEVICE_NAME_KEY)).toBe("🍅 Work [laptop] #2");
    await focus(lm, [9, 0], [9, 25]);
    saveDeviceName(storage, "Phone");
    await focus(lm, [10, 0], [10, 25]);
    saveDeviceName(storage, "   ");
    expect(storage.load(DEVICE_NAME_KEY)).toBeNull();
    await focus(lm, [11, 0], [11, 25]);
    storage.save(DEVICE_NAME_KEY, 42); // not text: no name
    await focus(lm, [12, 0], [12, 25]);
    expect(read(vault).map((line) => line.get("Device") ?? null)).toEqual([
      "Work (laptop) 2",
      "Phone",
      null,
      null,
    ]);
  });

  it("writes no Device without this device's storage", async () => {
    const { vault, lm } = writable(null);
    await focus(lm, [9, 0], [9, 25]);
    expect(read(vault)[0].has("Device")).toBe(false);
  });

  it("keeps the tail on a line a write failed on, and writes it later as it was", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { vault, storage, lm } = writable();
    if (!storage) throw new Error("no storage");
    saveDeviceName(storage, "Work laptop");
    vi.spyOn(vault, "process").mockRejectedValueOnce(new Error("EACCES"));
    await focus(lm, [9, 0], [9, 25]);
    const kept = readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY));
    expect(kept).toHaveLength(1);
    const keptLine = kept[0].lines[0];
    expect(parseLogLine(keptLine)?.values.get("Session")).toMatch(/^s/);
    // Renamed since: the kept line keeps the name it was written with.
    saveDeviceName(storage, "Phone");
    expect(await lm.retryUnwrittenLines()).toBe(1);
    expect(vault.contents[LOG]).toContain(keptLine);
    expect(read(vault)[0].get("Device")).toBe("Work laptop");
  });
});

/**
 * A real LogManager in another time zone. Node re-reads TZ when it is
 * assigned, and moment works on Date, so the fake clock follows it.
 */
describe.each<[string, string, [number, number, number], string, string | null]>([
  // 2026-11-01: 02:00 CDT → 01:00 CST. A session from 01:50 to 02:15 CDT's wall clock.
  ["America/Chicago", "2026-11-01", [1, 50, 0], "-300", "-60"],
  // 2026-10-25: 03:00 CEST → 02:00 CET.
  ["Europe/Berlin", "2026-10-25", [2, 50, 0], "120", "-60"],
  ["Asia/Kolkata", "2026-10-25", [2, 50, 0], "330", null],
])("LogManager's Offset in %s (0.7.0)", (zone, date, [h, mi, s], offset, change) => {
  let saved: string | undefined;
  let previousMoment: unknown;
  beforeEach(() => {
    saved = process.env.TZ;
    process.env.TZ = zone;
    const g = globalThis as unknown as { moment?: unknown };
    previousMoment = g.moment;
    g.moment = createRequire(import.meta.url)("moment");
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    (globalThis as unknown as { moment?: unknown }).moment = previousMoment;
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });

  it("writes the offset at the start, and the change when the clocks moved during it", async () => {
    const vault = fakeVault({});
    Object.assign(vault, {
      adapter: { exists: () => Promise.resolve(true) },
      create: (path: string, data: string) => {
        vault.contents[path] = data;
        return Promise.resolve();
      },
      createFolder: () => Promise.resolve(),
    });
    const plugin = {
      settings: { logFolderPath: "Logs", dayStartHour: 0 },
      app: { vault },
      invalidateFocusTotalCache: vi.fn(),
    } as unknown as GentlePomoPlugin;
    const lm = new LogManager(plugin);
    const [y, mo, d] = date.split("-").map(Number);
    const start = new Date(y, mo - 1, d, h, mi, s).getTime();
    vi.setSystemTime(start);
    lm.startSession("focus", "Night reading", 25);
    vi.setSystemTime(start + 25 * 60_000);
    await lm.endSession("finished");
    const line = parseLogLine((vault.contents[`Logs/${date}-gentle-pomodoro-log.md`] ?? "").trim());
    expect(line?.values.get("Total")).toBe("1500");
    expect(line?.values.get("Offset")).toBe(offset);
    expect(line?.values.get("OffsetChange") ?? null).toBe(change);
  });
});

describe("LogManager — the focus note's write path (0.7.1)", () => {
  let previousMoment: unknown;
  beforeEach(() => {
    const g = globalThis as unknown as { moment?: unknown };
    previousMoment = g.moment;
    g.moment = createRequire(import.meta.url)("moment");
    vi.useFakeTimers({ toFake: ["Date"] });
    Notice.shown.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (globalThis as unknown as { moment?: unknown }).moment = previousMoment;
  });

  const LOG = "Logs/2026-10-02-gentle-pomodoro-log.md";
  const at = (h: number, mi: number, s = 0) => vi.setSystemTime(new Date(2026, 9, 2, h, mi, s));
  const ms = (h: number, mi: number) => new Date(2026, 9, 2, h, mi).getTime();

  /** A LogManager writing today's log in a fake vault, its hooks recorded. */
  function noted(files: Record<string, string> = { [LOG]: "" }, folders: string[] = []) {
    const vault = fakeVault(files, folders);
    Object.assign(vault, {
      adapter: { exists: () => Promise.resolve(true) },
      create: vi.fn((path: string, data: string) => {
        vault.contents[path] = data;
        return Promise.resolve();
      }),
      createFolder: () => Promise.resolve(),
    });
    const plugin = {
      settings: { logFolderPath: "Logs", dayStartHour: 0, taskSwitchLogging: "last-task" },
      app: { vault, metadataCache: linkCache(vault) },
      invalidateFocusTotalCache: vi.fn(),
    } as unknown as GentlePomoPlugin;
    const storage = memoryStorage();
    const lm = new LogManager(plugin, { storage, plannedMs: () => null });
    const ended: FocusNoteTarget[] = [];
    const started = vi.fn();
    const closed: string[] = [];
    const recovered: FocusNoteTarget[] = [];
    const linesWritten: string[][] = [];
    // Every hook, in the order it was heard: "started <id>", "ended <id>",
    // "closed <id>", "recovered <id>", "written <ids>" (0.7.5).
    const heard: string[] = [];
    lm.setFocusNoteHooks({
      ended: (target) => {
        heard.push(`ended ${target.sessionId}`);
        ended.push(target);
      },
      focusStarted: (open) => {
        heard.push(`started ${open.sessionId}`);
        started(open);
      },
      focusClosed: (sessionId) => {
        heard.push(`closed ${sessionId}`);
        closed.push(sessionId);
      },
      recovered: (target) => {
        heard.push(`recovered ${target.sessionId}`);
        recovered.push(target);
      },
      linesWritten: (ids) => {
        heard.push(`written ${ids.join(",")}`);
        linesWritten.push([...ids]);
      },
    });
    return { vault, plugin, storage, lm, ended, started, closed, recovered, linesWritten, heard };
  }
  /** Every hook as a no-op, `overrides` aside. */
  const hooks = (overrides: Partial<FocusNoteHooks> = {}): FocusNoteHooks => ({
    ended: vi.fn(),
    focusStarted: vi.fn(),
    focusClosed: vi.fn(),
    recovered: vi.fn(),
    linesWritten: vi.fn(),
    ...overrides,
  });
  async function focus(
    lm: LogManager,
    from: [number, number],
    to: [number, number, number?],
    task = "No Task"
  ) {
    at(...from);
    lm.startSession("focus", task, 25);
    at(...to);
    return lm.endSession("finished");
  }
  const sessionOf = (vault: FakeVault, row = 0, path = LOG) =>
    parseLogLine((vault.contents[path] ?? "").split("\n").filter(Boolean)[row] ?? "")?.values.get(
      "Session"
    );
  const noteOf = (vault: FakeVault, row = 0, path = LOG) =>
    parseLogLine((vault.contents[path] ?? "").split("\n").filter(Boolean)[row] ?? "")?.values.get(
      "Note"
    );

  describe("the hooks", () => {
    it("tells the store once per counted focus end, with the line it wrote", async () => {
      const { vault, lm, ended } = noted();
      expect(await focus(lm, [9, 0], [9, 25], "Write docs")).toBe(true);
      expect(ended).toEqual([
        {
          sessionId: sessionOf(vault),
          path: LOG,
          logged: "file",
          startMs: ms(9, 0),
          endMs: ms(9, 25),
          taskName: "Write docs",
          taskPath: undefined,
        },
      ]);
    });

    it("gives a Skip a card too (status cancelled)", async () => {
      const { lm, ended } = noted();
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      at(9, 10);
      await lm.endSession("cancelled");
      expect(ended).toHaveLength(1);
    });

    it("names the last line of a split session, its path and its task", async () => {
      const { vault, plugin, lm, ended } = noted();
      plugin.settings.taskSwitchLogging = "split";
      at(9, 0);
      lm.startSession("focus", "A", 25, "Projects/A.md");
      at(9, 10);
      lm.updateTask("B", "Projects/B.md");
      at(9, 25);
      await lm.endSession("finished");
      expect(ended).toHaveLength(1);
      expect(ended[0]).toMatchObject({ taskName: "B", taskPath: "Projects/B.md" });
      expect(ended[0].sessionId).toBe(sessionOf(vault, 1));
      expect(ended[0].startMs).toBe(ms(9, 0));
    });

    it("names the last part's task for a split session whose lines wait to be retried", async () => {
      const { vault, plugin, lm, ended } = noted();
      plugin.settings.taskSwitchLogging = "split";
      vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      at(9, 0);
      lm.startSession("focus", "A", 25, "Projects/A.md");
      at(9, 10);
      lm.updateTask("B", "Projects/B.md");
      at(9, 25);
      await lm.endSession("finished");
      expect(ended[0]).toMatchObject({ logged: "queued", taskName: "B" });
    });

    it("ends the card's session where the session ended, not when the end ran", async () => {
      // The zero crossing ends a session at its planned end however late the
      // tick ran (F3): the card's times are the line's.
      const { lm, ended } = noted();
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      at(9, 40);
      await lm.endSession("finished", { endAt: ms(9, 25) });
      expect(ended[0]).toMatchObject({ startMs: ms(9, 0), endMs: ms(9, 25) });
    });

    it("names the task as the line does, after a 🆔 rename", async () => {
      const { lm, ended } = noted({
        [LOG]: "",
        "Projects/A.md": "- [ ] Renamed task 🆔 abc123\n",
      });
      at(9, 0);
      lm.startSession("focus", "Old name", 25, "Projects/A.md", "abc123");
      at(9, 25);
      await lm.endSession("finished");
      expect(ended[0].taskName).toBe("Renamed task");
    });

    it("says a line that waits to be retried is queued, and one with no folder is not logged", async () => {
      const queued = noted();
      vi.spyOn(queued.vault, "process").mockRejectedValue(new Error("locked"));
      await focus(queued.lm, [9, 0], [9, 25]);
      expect(queued.ended[0]).toMatchObject({ logged: "queued", path: LOG });

      const none = noted();
      none.plugin.settings.logFolderPath = "";
      await focus(none.lm, [9, 0], [9, 25]);
      expect(none.ended[0]).toMatchObject({ logged: "none", path: null });
      expect(none.ended[0].sessionId).toMatch(/^s[0-9a-z]{9}$/);
    });

    it("tells it no end for a break, a session under a minute or a Reset — the last two close (0.7.5)", async () => {
      // 0.7.1 told the store nothing for any of the three. 0.7.5 says a focus
      // under a minute and a Reset write no line (focusClosed), so the words
      // kept for them may go on with the next focus; a break says nothing.
      const { lm, ended, closed, started } = noted();
      at(9, 0);
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      at(9, 5);
      await lm.endSession("finished");
      expect(closed).toEqual([]);
      expect(await focus(lm, [9, 10], [9, 10, 30])).toBe(false);
      at(9, 20);
      lm.startSession("focus", "No Task", 25);
      at(9, 30);
      lm.discardSession();
      expect(ended).toEqual([]);
      const ids = started.mock.calls.map((c) => (c as [{ sessionId: string }])[0].sessionId);
      expect(closed).toEqual(ids);
    });

    it("tells it no end for a recovered session, but that it was recovered (0.7.5)", async () => {
      // 0.7.1: nothing at all (Stop, Skip and time-up only). 0.7.5: `recovered`,
      // with the line "Log it" wrote, so a note kept for it goes there.
      const first = noted();
      at(9, 0);
      first.lm.startSession("focus", "No Task", 25);
      const id = (first.started.mock.calls[0] as [{ sessionId: string }])[0].sessionId;
      at(9, 30);
      first.lm.heartbeat();
      at(10, 0);
      const after = new LogManager(first.plugin, { storage: first.storage, plannedMs: () => null });
      const told = hooks();
      after.setFocusNoteHooks(told);
      await after.offerUnfinishedSessions(() => Promise.resolve("log"));
      expect(first.vault.contents[LOG]).toContain("🍅 Focus");
      expect(told.ended).not.toHaveBeenCalled();
      expect(told.focusClosed).not.toHaveBeenCalled();
      expect(told.recovered).toHaveBeenCalledTimes(1);
      expect(told.recovered).toHaveBeenCalledWith({
        sessionId: id,
        path: LOG,
        logged: "file",
        startMs: ms(9, 0),
        endMs: ms(9, 30),
        taskName: "No Task",
        taskPath: undefined,
      });
      expect(sessionOf(first.vault)).toBe(id);
    });

    it("tells it nothing of an end whose write was still running at unload", async () => {
      const { vault, lm, ended, closed } = noted();
      // The write waits here until the test lets it land.
      const gate: { land: (() => void) | null } = { land: null };
      const process = vault.process.bind(vault);
      vi.spyOn(vault, "process").mockImplementation(
        (file, fn) =>
          new Promise((resolveProcess) => {
            gate.land = () => {
              void process(file, fn).then(resolveProcess);
            };
          })
      );
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      at(9, 25);
      const ending = lm.endSession("finished");
      await vi.waitFor(() => {
        expect(gate.land).not.toBeNull();
      });
      lm.dispose();
      gate.land?.();
      expect(await ending).toBe(true);
      expect(vault.contents[LOG]).toContain("🍅 Focus");
      expect(ended).toEqual([]);
      // Nor that it closed: its line is there, and the reloaded plugin's
      // startup look settles its note (0.7.5).
      expect(closed).toEqual([]);
    });

    it("never lets a hook that throws break an end, a discard, a retry or a recovery", async () => {
      const { vault, lm, storage, plugin } = noted();
      const card = () => {
        throw new Error("card");
      };
      lm.setFocusNoteHooks({
        ended: card,
        focusStarted: card,
        focusClosed: card,
        recovered: card,
        linesWritten: card,
      });
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      expect(await focus(lm, [9, 0], [9, 25])).toBe(true);
      expect(sessionOf(vault)).toBeDefined();
      // Under a minute and a Reset: closed, and the session is gone all the same.
      expect(await focus(lm, [9, 30], [9, 30, 30])).toBe(false);
      at(9, 40);
      lm.startSession("focus", "No Task", 25);
      lm.discardSession();
      expect(lm.openSessionDay()).toBeNull();
      // A retried line: written, and taken off the queue.
      const process = vi.spyOn(vault, "process").mockRejectedValueOnce(new Error("locked"));
      await focus(lm, [10, 0], [10, 25]);
      process.mockRestore();
      expect(await lm.retryUnwrittenLines()).toBe(1);
      expect(storage.load(UNWRITTEN_LINES_KEY)).toBeNull();
      // A recovered focus: written and forgotten.
      at(11, 0);
      lm.startSession("focus", "No Task", 25);
      at(11, 30);
      lm.heartbeat();
      const after = new LogManager(plugin, { storage, plannedMs: () => null });
      after.setFocusNoteHooks(hooks({ recovered: card }));
      await after.offerUnfinishedSessions(() => Promise.resolve("log"));
      expect(after.unfinishedSessions()).toEqual([]);
      expect(vault.contents[LOG].split("\n").filter(Boolean)).toHaveLength(3);
    });

    it("hears nothing once its hooks are taken back", async () => {
      const { lm, vault, ended, started, closed, linesWritten } = noted();
      lm.setFocusNoteHooks(null);
      await focus(lm, [9, 0], [9, 25]);
      expect(await focus(lm, [9, 30], [9, 30, 30])).toBe(false);
      lm.startSession("focus", "No Task", 25);
      lm.discardSession();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const process = vi.spyOn(vault, "process").mockRejectedValueOnce(new Error("locked"));
      await focus(lm, [10, 0], [10, 25]);
      process.mockRestore();
      await lm.retryUnwrittenLines();
      expect(ended).toEqual([]);
      expect(started).not.toHaveBeenCalled();
      expect(closed).toEqual([]);
      expect(linesWritten).toEqual([]);
    });

    it("says a focus opened on a fresh start and after a Reset, never on a resume or a break", () => {
      const { lm, started } = noted();
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      expect(started).toHaveBeenCalledTimes(1);
      // A resume.
      lm.pauseSession();
      at(9, 5);
      lm.startSession("focus", "No Task", 25);
      expect(started).toHaveBeenCalledTimes(1);
      // A Reset while running: the engine discards, then opens one anew.
      lm.discardSession();
      lm.startSession("focus", "No Task", 25, undefined, undefined, null, "reset");
      expect(started).toHaveBeenCalledTimes(2);
      // An auto-start into focus opens one too.
      lm.discardSession();
      lm.startSession("focus", "No Task", 25, undefined, undefined, null, "auto");
      expect(started).toHaveBeenCalledTimes(3);
      lm.discardSession();
      lm.startSession("break", "No Task", 5, undefined, undefined, "short", "auto");
      expect(started).toHaveBeenCalledTimes(3);
    });

    it("leaves the running box alone across a pause and a resume (0.7.5)", () => {
      // A real store on the manager's hooks: a resume that told the store a
      // focus opened would park the words and empty the box.
      const { lm, storage } = noted();
      const store = new FocusNoteStore({
        storage,
        enabled: () => true,
        write: () => Promise.resolve("saved"),
        notice: () => undefined,
        now: () => ms(9, 0),
      });
      lm.setFocusNoteHooks({
        ended: (target) => store.ended(target),
        focusStarted: (open) => store.focusStarted(open),
        focusClosed: (sessionId) => store.focusClosed(sessionId),
        recovered: (target) => store.recovered(target),
        linesWritten: (ids) => store.linesWritten(ids),
      });
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      const running = store.running;
      expect(running).not.toBeNull();
      store.setDraft(null, "while paused");
      lm.pauseSession();
      store.setDraft(null, "while paused, still");
      at(9, 5);
      lm.startSession("focus", "No Task", 25);
      expect(store.running).toEqual(running);
      expect(store.draft).toEqual({ face: null, text: "while paused, still" });
    });

    it("tells the store the open focus: its Session ID, its start and whether it logs (0.7.5)", async () => {
      const { lm, plugin, started, ended } = noted();
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      expect(started).toHaveBeenLastCalledWith({
        sessionId: expect.stringMatching(/^s[0-9a-z]{9}$/) as unknown,
        startMs: new Date(2026, 9, 2, 9, 0, 0).getTime(),
        logs: true,
      });
      const first = (started.mock.calls[0] as [{ sessionId: string }])[0].sessionId;
      // The ID it was given is the one its line carries.
      at(9, 25);
      await lm.endSession("finished");
      expect(ended[0].sessionId).toBe(first);
      // A Reset opens a new focus under a new ID.
      at(9, 30);
      lm.startSession("focus", "No Task", 25);
      lm.discardSession();
      lm.startSession("focus", "No Task", 25, undefined, undefined, null, "reset");
      const ids = started.mock.calls.map((c) => (c as [{ sessionId: string }])[0].sessionId);
      expect(new Set(ids).size).toBe(3);
      // No folder: it still opens, and says it writes no line.
      lm.discardSession();
      plugin.settings.logFolderPath = "";
      lm.startSession("focus", "No Task", 25);
      expect(started).toHaveBeenLastCalledWith(expect.objectContaining({ logs: false }));
    });

    /** The Session ID of the nth focus opened. */
    const opened = (started: ReturnType<typeof vi.fn>, n: number) =>
      (started.mock.calls[n] as [{ sessionId: string }])[0].sessionId;

    it("closes a focus that writes no line exactly once — discard, under a minute, an end that throws (0.7.5)", async () => {
      const { lm, plugin, heard, started } = noted();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await focus(lm, [9, 0], [9, 25]); // counted: ended, never closed
      lm.discardSession(); // nothing open: nothing to close
      expect(await focus(lm, [9, 30], [9, 30, 30])).toBe(false);
      at(9, 40);
      lm.startSession("focus", "No Task", 25);
      lm.discardSession();
      lm.discardSession(); // twice: the second has nothing open
      // A break says nothing, ended, discarded or under a minute.
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      at(9, 45);
      await lm.endSession("finished");
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      lm.discardSession();
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      expect(await lm.endSession("finished")).toBe(false);
      // An end that throws after its line: no `ended` reached, so closed.
      (plugin as unknown as { invalidateFocusTotalCache: () => void }).invalidateFocusTotalCache =
        () => {
          throw new Error("boom");
        };
      at(10, 0);
      lm.startSession("focus", "No Task", 25);
      at(10, 25);
      await expect(lm.endSession("finished")).rejects.toThrow("boom");
      expect(heard).toEqual([
        `started ${opened(started, 0)}`,
        `ended ${opened(started, 0)}`,
        `started ${opened(started, 1)}`,
        `closed ${opened(started, 1)}`,
        `started ${opened(started, 2)}`,
        `closed ${opened(started, 2)}`,
        `started ${opened(started, 3)}`,
        `closed ${opened(started, 3)}`,
      ]);
    });

    it("closes a stray focus a break's start throws away", () => {
      // startSession's cross-mode discard and the engine's guards go through
      // discardSession: the focus thrown away writes no line.
      const { lm, heard, started } = noted();
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      expect(heard).toEqual([`started ${opened(started, 0)}`, `closed ${opened(started, 0)}`]);
    });

    it("tells one end, not a close, for a focus thrown away while its line is written", async () => {
      // A start across modes during the end's write discards the session the
      // end is still writing: its end tells the store, the discard does not —
      // else a session would be both closed and ended.
      const { vault, lm, heard, started } = noted();
      const gate: { land: (() => void) | null } = { land: null };
      const process = vault.process.bind(vault);
      vi.spyOn(vault, "process").mockImplementationOnce(
        (file, fn) =>
          new Promise((resolveProcess) => {
            gate.land = () => {
              void process(file, fn).then(resolveProcess);
            };
          })
      );
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      at(9, 25);
      const ending = lm.endSession("finished");
      await vi.waitFor(() => {
        expect(gate.land).not.toBeNull();
      });
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      gate.land?.();
      expect(await ending).toBe(true);
      expect(heard).toEqual([`started ${opened(started, 0)}`, `ended ${opened(started, 0)}`]);
      // The break it opened is still open, and a focus after it closes as ever.
      expect(lm.openSessionDay()).toBe("2026-10-02");
      lm.discardSession();
      lm.startSession("focus", "No Task", 25);
      lm.discardSession();
      expect(heard.at(-1)).toBe(`closed ${opened(started, 1)}`);
    });

    it("closes a focus whose end threw though another focus opened meanwhile", async () => {
      // The close names the session being ended, whatever is open now: the
      // guard on currentSession is for closing it, not for the hook (0.7.5).
      const { vault, plugin, lm, heard, started } = noted();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const gate: { land: (() => void) | null } = { land: null };
      const process = vault.process.bind(vault);
      vi.spyOn(vault, "process").mockImplementationOnce(
        (file, fn) =>
          new Promise((resolveProcess) => {
            gate.land = () => {
              void process(file, fn).then(resolveProcess);
            };
          })
      );
      (plugin as unknown as { invalidateFocusTotalCache: () => void }).invalidateFocusTotalCache =
        () => {
          throw new Error("boom");
        };
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      at(9, 25);
      const ending = lm.endSession("finished");
      await vi.waitFor(() => {
        expect(gate.land).not.toBeNull();
      });
      // A break thrown away for a new focus: the end's own session is gone.
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      lm.startSession("focus", "No Task", 25);
      gate.land?.();
      await expect(ending).rejects.toThrow("boom");
      expect(heard).toEqual([
        `started ${opened(started, 0)}`,
        `started ${opened(started, 1)}`,
        `closed ${opened(started, 0)}`,
      ]);
    });

    it("closes nothing once disposed: the reloaded plugin's store is another", async () => {
      const { lm, closed } = noted();
      at(9, 0);
      lm.startSession("focus", "No Task", 25);
      lm.dispose();
      lm.discardSession();
      at(9, 0, 30);
      expect(await lm.endSession("finished")).toBe(false);
      expect(closed).toEqual([]);
    });

    it("says which focus sessions the retry wrote, by Session ID, rests left out (0.7.5)", async () => {
      const { vault, storage, lm, ended, linesWritten, plugin } = noted();
      plugin.settings.taskSwitchLogging = "split";
      const process = vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      // A split focus (two lines, one ID), a break, another focus: all queued.
      at(9, 0);
      lm.startSession("focus", "A", 25, "Projects/A.md");
      at(9, 10);
      lm.updateTask("B", "Projects/B.md");
      at(9, 25);
      await lm.endSession("finished");
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      at(9, 30);
      await lm.endSession("finished");
      await focus(lm, [9, 30], [9, 55]);
      expect(ended.map((t) => t.logged)).toEqual(["queued", "queued"]);
      // A retry that still fails says nothing.
      await lm.retryUnwrittenLines();
      expect(linesWritten).toEqual([]);
      const queued = readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY));
      expect(queued.flatMap((entry) => entry.lines)).toHaveLength(4);

      process.mockRestore();
      expect(await lm.retryUnwrittenLines()).toBe(4);
      expect(linesWritten).toEqual([[ended[0].sessionId, ended[1].sessionId]]);
      // The lines went in exactly as they were queued: the queue is not edited.
      expect(vault.contents[LOG].split("\n").filter(Boolean)).toEqual(
        queued.flatMap((entry) => entry.lines)
      );
      expect(storage.load(UNWRITTEN_LINES_KEY)).toBeNull();
      // Nothing left to write: nothing said.
      await lm.retryUnwrittenLines();
      expect(linesWritten).toHaveLength(1);
    });

    it("leaves out a queued focus line whose Session is no Session ID", async () => {
      const { vault, storage, lm, ended, plugin } = noted();
      const process = vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await focus(lm, [9, 0], [9, 25]);
      process.mockRestore();
      // A made-up line beside it, its Session hand-edited into no ID.
      const [entry] = readUnwrittenLines(storage.load(UNWRITTEN_LINES_KEY));
      const bad = entry.lines[0]
        .replace(/\[Session:: [^\]]*\]/, "[Session:: not-an-id]")
        .replace("09:00:00", "09:01:00");
      expect(parseLogLine(bad)?.values.get("Session")).toBe("not-an-id");
      storage.save(UNWRITTEN_LINES_KEY, [{ ...entry, lines: [...entry.lines, bad] }]);
      const again = new LogManager(plugin, { storage, plannedMs: () => null });
      const written: string[][] = [];
      again.setFocusNoteHooks(hooks({ linesWritten: (ids) => written.push([...ids]) }));
      expect(await again.retryUnwrittenLines()).toBe(2);
      expect(written).toEqual([[ended[0].sessionId]]);
    });

    it("says nothing of a retry that wrote only rests, or ran after unload", async () => {
      const { vault, lm, linesWritten } = noted();
      const process = vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      at(9, 0);
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      at(9, 5);
      await lm.endSession("finished");
      process.mockRestore();
      expect(await lm.retryUnwrittenLines()).toBe(1);
      expect(linesWritten).toEqual([]);

      const gone = noted();
      vi.spyOn(gone.vault, "process").mockRejectedValueOnce(new Error("locked"));
      await focus(gone.lm, [10, 0], [10, 25]);
      gone.lm.dispose();
      await gone.lm.retryUnwrittenLines();
      expect(gone.linesWritten).toEqual([]);
    });

    describe("a recovered focus (0.7.5)", () => {
      /** A focus an earlier run left open from 09:00, seen at 09:30, and the manager after it. */
      function reloaded() {
        const first = noted();
        at(9, 0);
        first.lm.startSession("focus", "No Task", 25);
        const id = opened(first.started, 0);
        at(9, 30);
        first.lm.heartbeat();
        at(10, 0);
        const after = new LogManager(first.plugin, {
          storage: first.storage,
          plannedMs: () => null,
        });
        const told = hooks();
        after.setFocusNoteHooks(told);
        return { ...first, id, after, told };
      }

      it("Log it: recovered, with the line it wrote", async () => {
        const { after, told, id, vault } = reloaded();
        await after.offerUnfinishedSessions(() => Promise.resolve("log"));
        expect(told.recovered).toHaveBeenCalledTimes(1);
        expect(told.recovered).toHaveBeenCalledWith(
          expect.objectContaining({ sessionId: id, path: LOG, logged: "file", endMs: ms(9, 30) })
        );
        expect(told.focusClosed).not.toHaveBeenCalled();
        expect(sessionOf(vault)).toBe(id);
      });

      it("Log up to planned end: recovered, ended at the planned end", async () => {
        const { after, told, id } = reloaded();
        await after.logUnfinished(after.unfinishedSessions()[0], {
          endAt: ms(9, 25),
          overtimeSeconds: 0,
        });
        expect(told.recovered).toHaveBeenCalledWith(
          expect.objectContaining({ sessionId: id, startMs: ms(9, 0), endMs: ms(9, 25) })
        );
      });

      it("a line that waits to be retried: recovered as queued", async () => {
        const { after, told, vault } = reloaded();
        vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        await after.offerUnfinishedSessions(() => Promise.resolve("log"));
        expect(told.recovered).toHaveBeenCalledWith(
          expect.objectContaining({ path: LOG, logged: "queued" })
        );
      });

      it("Discard: closed — it will write no line; Later: nothing, it may still be logged", async () => {
        const later = reloaded();
        await later.after.offerUnfinishedSessions(() => Promise.resolve("later"));
        expect(later.told.focusClosed).not.toHaveBeenCalled();
        expect(later.told.recovered).not.toHaveBeenCalled();
        expect(later.after.unfinishedSessions()).toHaveLength(1);

        const discard = reloaded();
        await discard.after.offerUnfinishedSessions(() => Promise.resolve("discard"));
        expect(discard.told.focusClosed).toHaveBeenCalledTimes(1);
        expect(discard.told.focusClosed).toHaveBeenCalledWith(discard.id);
        expect(discard.told.recovered).not.toHaveBeenCalled();
        expect(discard.vault.contents[LOG]).toBe("");
      });

      it("under a minute: closed, no line, not recovered", async () => {
        const { after, told, id, vault } = reloaded();
        await after.logUnfinished(after.unfinishedSessions()[0], {
          endAt: ms(9, 0) + 30_000,
          overtimeSeconds: 0,
        });
        expect(vault.contents[LOG]).toBe("");
        expect(told.focusClosed).toHaveBeenCalledWith(id);
        expect(told.recovered).not.toHaveBeenCalled();
        expect(after.unfinishedSessions()).toEqual([]);
      });

      it("names the recovered line's task path, as endSession does", async () => {
        const first = noted();
        at(9, 0);
        first.lm.startSession("focus", "Write docs", 25, "Projects/A.md");
        at(9, 30);
        first.lm.heartbeat();
        at(10, 0);
        const after = new LogManager(first.plugin, {
          storage: first.storage,
          plannedMs: () => null,
        });
        const told = hooks();
        after.setFocusNoteHooks(told);
        await after.offerUnfinishedSessions(() => Promise.resolve("log"));
        expect(told.recovered).toHaveBeenCalledWith(
          expect.objectContaining({ taskName: "Write docs", taskPath: "Projects/A.md" })
        );
      });

      it("a recovered break with a Session ID, logged or under a minute: told nothing", async () => {
        // Only a focus has a note: a break's Log it writes its line and says
        // nothing, and one under a minute closes nothing.
        const { after, told, storage, vault } = reloaded();
        const [saved] = after.unfinishedSessions();
        const rest = { ...saved, mode: "break" as const, breakType: "short" as const };
        expect(rest.sessionId).toMatch(/^s[0-9a-z]{9}$/);
        storage.save(UNFINISHED_SESSIONS_KEY, [rest]);
        const again = new LogManager(after["plugin"], { storage, plannedMs: () => null });
        again.setFocusNoteHooks(told);
        await again.offerUnfinishedSessions(() => Promise.resolve("log"));
        expect(vault.contents[LOG]).toContain("☕ Rest");
        expect(again.unfinishedSessions()).toEqual([]);

        storage.save(UNFINISHED_SESSIONS_KEY, [rest]);
        const short = new LogManager(after["plugin"], { storage, plannedMs: () => null });
        short.setFocusNoteHooks(told);
        await short.logUnfinished(short.unfinishedSessions()[0], {
          endAt: ms(9, 0) + 30_000,
          overtimeSeconds: 0,
        });
        expect(told.recovered).not.toHaveBeenCalled();
        expect(told.focusClosed).not.toHaveBeenCalled();
      });

      it("the log folder emptied during the write: no line, no hook, forgotten", async () => {
        // writeLog gives null when the folder is gone by the time it writes
        // (its retry ran first): nothing was written for a note to go on.
        const { after, told, plugin, vault } = reloaded();
        vi.spyOn(after, "retryUnwrittenLines").mockImplementation(() => {
          plugin.settings.logFolderPath = "";
          return Promise.resolve(0);
        });
        await expect(after.logUnfinished(after.unfinishedSessions()[0])).resolves.toBeUndefined();
        expect(vault.contents[LOG]).toBe("");
        expect(told.recovered).not.toHaveBeenCalled();
        expect(told.focusClosed).not.toHaveBeenCalled();
        expect(after.unfinishedSessions()).toEqual([]);
      });

      it("a session saved with no Session ID (0.6.9), and a break: told nothing", async () => {
        const { after, told, storage } = reloaded();
        const [saved] = after.unfinishedSessions();
        const old = { ...saved };
        delete old.sessionId;
        delete old.startedBy;
        delete old.sleeps;
        const rest = { ...saved, mode: "break" as const, breakType: "short" as const };
        storage.save(UNFINISHED_SESSIONS_KEY, [old, rest]);
        const again = new LogManager(after["plugin"], { storage, plannedMs: () => null });
        again.setFocusNoteHooks(told);
        const answers: RecoveryAnswer[] = ["log", "discard"];
        await again.offerUnfinishedSessions(() => Promise.resolve(answers.shift() ?? "later"));
        expect(answers).toEqual([]);
        expect(again.unfinishedSessions()).toEqual([]);
        expect(told.recovered).not.toHaveBeenCalled();
        expect(told.focusClosed).not.toHaveBeenCalled();
      });

      it("tells nothing once disposed while the line was written", async () => {
        const { after, told, vault } = reloaded();
        const gate: { land: (() => void) | null } = { land: null };
        const process = vault.process.bind(vault);
        vi.spyOn(vault, "process").mockImplementationOnce(
          (file, fn) =>
            new Promise((resolveProcess) => {
              gate.land = () => {
                void process(file, fn).then(resolveProcess);
              };
            })
        );
        const round = after.offerUnfinishedSessions(() => Promise.resolve("log"));
        await vi.waitFor(() => {
          expect(gate.land).not.toBeNull();
        });
        after.dispose();
        gate.land?.();
        await round;
        expect(sessionOf(vault)).toBeDefined();
        expect(told.recovered).not.toHaveBeenCalled();
        expect(told.focusClosed).not.toHaveBeenCalled();
      });
    });
  });

  describe("finding a focus's line by its Session ID (0.7.5)", () => {
    it("finds a written line: the last line of a split session, read off it", async () => {
      const { lm, plugin, ended } = noted();
      plugin.settings.taskSwitchLogging = "split";
      at(9, 0);
      lm.startSession("focus", "A", 25, "Projects/A.md");
      at(9, 10);
      lm.updateTask("B", "Projects/B.md");
      at(9, 25);
      await lm.endSession("finished");
      const id = ended[0].sessionId;
      expect(await lm.findSessionLine(id, ms(9, 0))).toEqual({
        sessionId: id,
        path: LOG,
        logged: "file",
        startMs: ms(9, 10),
        endMs: ms(9, 25),
        taskName: "B",
      });
      expect(await lm.hasSessionLine(id, ms(9, 0))).toBe(true);
    });

    it("finds a line waiting in the queue as queued, and leaves the queue as it is", async () => {
      const { vault, storage, lm, ended } = noted();
      vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await focus(lm, [9, 0], [9, 25], "Write docs");
      const queued = storage.load(UNWRITTEN_LINES_KEY);
      expect(await lm.findSessionLine(ended[0].sessionId, ms(9, 0))).toEqual({
        sessionId: ended[0].sessionId,
        path: LOG,
        logged: "queued",
        startMs: ms(9, 0),
        endMs: ms(9, 25),
        taskName: "Write docs",
      });
      expect(await lm.hasSessionLine(ended[0].sessionId, ms(9, 0))).toBe(true);
      expect(storage.load(UNWRITTEN_LINES_KEY)).toEqual(queued);
    });

    it("finds no rest line, no other session's line, and no line with no folder", async () => {
      const { vault, lm, plugin, started, ended } = noted();
      at(9, 0);
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      at(9, 5);
      await lm.endSession("finished");
      await focus(lm, [9, 10], [9, 35]);
      // The break's Session ID is in the file, on a rest line.
      expect(started).toHaveBeenCalledTimes(1);
      const restId = sessionOf(vault, 0);
      expect(restId).toMatch(/^s[0-9a-z]{9}$/);
      expect(await lm.findSessionLine(restId ?? "", ms(9, 0))).toBeNull();
      expect(await lm.hasSessionLine(restId ?? "", ms(9, 0))).toBe(false);
      expect(await lm.hasSessionLine("s999999999", ms(9, 10))).toBe(false);
      expect(await lm.hasSessionLine("not an id", ms(9, 10))).toBe(false);
      plugin.settings.logFolderPath = "";
      expect(await lm.hasSessionLine(ended[0].sessionId, ms(9, 10))).toBe(false);
    });

    it("says a line is there whose times cannot be read, but gives no target for it", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      vault.contents[LOG] = vault.contents[LOG].replace("2026-10-02 09:00:00", "this morning");
      expect(await lm.findSessionLine(ended[0].sessionId, ms(9, 0))).toBeNull();
      expect(await lm.hasSessionLine(ended[0].sessionId, ms(9, 0))).toBe(true);
    });

    it("looks in the start's day's file, today's and the day before's, on cached reads", async () => {
      const OLD = "Logs/2026-09-28-gentle-pomodoro-log.md";
      const YESTERDAY = "Logs/2026-10-01-gentle-pomodoro-log.md";
      const { vault, lm, ended } = noted({ [OLD]: "", [YESTERDAY]: "", [LOG]: "" });
      vi.setSystemTime(new Date(2026, 8, 28, 9, 0));
      lm.startSession("focus", "No Task", 25);
      vi.setSystemTime(new Date(2026, 8, 28, 9, 25));
      await lm.endSession("finished");
      vi.setSystemTime(new Date(2026, 9, 1, 22, 0));
      lm.startSession("focus", "No Task", 25);
      vi.setSystemTime(new Date(2026, 9, 1, 22, 25));
      await lm.endSession("finished");
      at(9, 0);
      const cached = vi.spyOn(vault, "cachedRead");
      const read = vi.spyOn(vault, "read");
      const old = ended[0];
      // Its own day's file, by the start it was kept with.
      expect(await lm.findSessionLine(old.sessionId, old.startMs)).toMatchObject({ path: OLD });
      // Not by another start, unless it is today's or the day before's.
      expect(await lm.findSessionLine(old.sessionId, ms(9, 0))).toBeNull();
      expect(await lm.findSessionLine(ended[1].sessionId, ms(9, 0))).toMatchObject({
        path: YESTERDAY,
      });
      expect(cached).toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    });

    it("looks in today's file whatever start it is given", async () => {
      // A start kept on another day (an old save, a clock changed since): the
      // line is still found in today's file.
      const { lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      const longAgo = new Date(2026, 8, 20, 9, 0).getTime();
      expect(await lm.findSessionLine(ended[0].sessionId, longAgo)).toMatchObject({ path: LOG });
      expect(await lm.hasSessionLine(ended[0].sessionId, longAgo)).toBe(true);
    });

    it("throws when a file cannot be read: not found is an answer", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      vi.spyOn(vault, "cachedRead").mockRejectedValue(new Error("timed out"));
      await expect(lm.findSessionLine(ended[0].sessionId, ms(9, 0))).rejects.toThrow("timed out");
      await expect(lm.hasSessionLine(ended[0].sessionId, ms(9, 0))).rejects.toThrow("timed out");
    });
  });

  describe("writeSessionNote", () => {
    it("puts the note on the session's line, and says it saved it", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      expect(await lm.writeSessionNote(ended[0], { face: "meh", text: "stuck on [refs]" })).toBe(
        "saved"
      );
      expect(noteOf(vault)).toBe("meh · stuck on (refs)");
    });

    it("writes nothing when the note is already there", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      await lm.writeSessionNote(ended[0], { face: "smile", text: "" });
      const before = vault.contents[LOG];
      expect(await lm.writeSessionNote(ended[0], { face: "smile", text: "" })).toBe("unchanged");
      expect(vault.contents[LOG]).toBe(before);
    });

    it("decides on the file as it is, never on a cached read", async () => {
      // Another device's change has not reached the cache: it says the note is
      // there, the file says it is not.
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      const stale = `${vault.contents[LOG].trimEnd()} [Note:: smile]\n`;
      vi.spyOn(vault, "cachedRead").mockResolvedValue(stale);
      expect(await lm.writeSessionNote(ended[0], { face: "smile", text: "" })).toBe("saved");
      expect(noteOf(vault)).toBe("smile");
    });

    it("takes a note off (null)", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      await lm.writeSessionNote(ended[0], { face: "meh", text: "x" });
      expect(await lm.writeSessionNote(ended[0], null)).toBe("saved");
      expect(noteOf(vault)).toBeUndefined();
      expect(vault.contents[LOG]).not.toContain("[Note::");
    });

    it("says missing when the line is no longer in its file", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      vault.contents[LOG] = "";
      expect(await lm.writeSessionNote(ended[0], { face: "meh", text: "" })).toBe("missing");
      expect(vault.contents[LOG]).toBe("");
    });

    it("says no-file when the file is nowhere to be found", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      vault.remove(vault.getAbstractFileByPath(LOG) as TFile);
      expect(await lm.writeSessionNote(ended[0], { face: "meh", text: "" })).toBe("no-file");
    });

    it("finds the line again under a renamed log folder, by its Session ID", async () => {
      const { vault, plugin, lm, ended } = noted({ [LOG]: "" }, ["Renamed"]);
      await focus(lm, [9, 0], [9, 25]);
      const moved = "Renamed/2026-10-02-gentle-pomodoro-log.md";
      vault.move(vault.getAbstractFileByPath(LOG) as TFile, moved);
      plugin.settings.logFolderPath = "Renamed";
      const told = vi.fn();
      expect(await lm.writeSessionNote(ended[0], { face: "smile", text: "x" }, told)).toBe("saved");
      expect(told).toHaveBeenCalledWith(moved);
      expect(noteOf(vault, 0, moved)).toBe("smile · x");
    });

    it("finds a moved line in its own day's file, days after it was written", async () => {
      // Neither today's nor yesterday's file: the session's own day is looked
      // at first.
      const OLD = "Logs/2026-09-28-gentle-pomodoro-log.md";
      const { vault, plugin, lm, ended } = noted({ [OLD]: "" }, ["Renamed"]);
      vi.setSystemTime(new Date(2026, 8, 28, 9, 0));
      lm.startSession("focus", "No Task", 25);
      vi.setSystemTime(new Date(2026, 8, 28, 9, 25));
      await lm.endSession("finished");
      const moved = "Renamed/2026-09-28-gentle-pomodoro-log.md";
      vault.move(vault.getAbstractFileByPath(OLD) as TFile, moved);
      plugin.settings.logFolderPath = "Renamed";
      at(9, 0);
      expect(await lm.writeSessionNote(ended[0], { face: "meh", text: "" })).toBe("saved");
      expect(noteOf(vault, 0, moved)).toBe("meh");
    });

    it("does not take another file's session for its own", async () => {
      const { vault, plugin, lm, ended } = noted({ [LOG]: "" }, ["Renamed"]);
      await focus(lm, [9, 0], [9, 25]);
      const moved = "Renamed/2026-10-02-gentle-pomodoro-log.md";
      vault.move(vault.getAbstractFileByPath(LOG) as TFile, moved);
      plugin.settings.logFolderPath = "Renamed";
      // Another session's ID: no line of it is in the file.
      const other = { ...ended[0], sessionId: "s999999999" };
      expect(await lm.writeSessionNote(other, { face: "meh", text: "" })).toBe("no-file");
    });

    it("leaves a line still waiting in the queue as it is, and says so", async () => {
      const { vault, storage, lm, ended } = noted();
      const process = vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      await focus(lm, [9, 0], [9, 25]);
      const queued = storage.load(UNWRITTEN_LINES_KEY);
      expect(await lm.writeSessionNote(ended[0], { face: "meh", text: "x" })).toBe("waiting");
      expect(storage.load(UNWRITTEN_LINES_KEY)).toEqual(queued);
      expect(JSON.stringify(queued)).not.toContain("Note::");
      // Once it can be written, the retry writes it once, with no note.
      process.mockRestore();
      await lm.retryUnwrittenLines();
      const rows = vault.contents[LOG].split("\n").filter(Boolean);
      expect(rows).toHaveLength(1);
      expect(noteOf(vault)).toBeUndefined();
    });

    it("writes the waiting lines first, then the note on its line", async () => {
      const { vault, lm, ended } = noted();
      const process = vi.spyOn(vault, "process").mockRejectedValueOnce(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await focus(lm, [9, 0], [9, 25]);
      expect(ended[0].logged).toBe("queued");
      expect(process).toHaveBeenCalledTimes(1);
      expect(await lm.writeSessionNote(ended[0], { face: "smile", text: "" })).toBe("saved");
      const rows = vault.contents[LOG].split("\n").filter(Boolean);
      expect(rows).toHaveLength(1);
      expect(noteOf(vault)).toBe("smile");
    });

    it("keeps a line written between two notes, and the notes on their own line", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      await lm.writeSessionNote(ended[0], { face: "meh", text: "one" });
      await focus(lm, [9, 30], [9, 55]);
      expect(await lm.writeSessionNote(ended[0], { face: "smile", text: "two" })).toBe("saved");
      const rows = vault.contents[LOG].split("\n").filter(Boolean);
      expect(rows).toHaveLength(2);
      expect(noteOf(vault, 0)).toBe("smile · two");
      expect(noteOf(vault, 1)).toBeUndefined();
    });

    it("writes nothing after unload", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      const before = vault.contents[LOG];
      lm.dispose();
      expect(await lm.writeSessionNote(ended[0], { face: "meh", text: "" })).toBe("failed");
      expect(vault.contents[LOG]).toBe(before);
    });

    it("calls a write that throws failed, and keeps the file", async () => {
      const { vault, lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      const before = vault.contents[LOG];
      vi.spyOn(vault, "process").mockRejectedValue(new Error("locked"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(await lm.writeSessionNote(ended[0], { face: "meh", text: "" })).toBe("failed");
      expect(vault.contents[LOG]).toBe(before);
    });
  });

  describe("reading a session's note back", () => {
    it("readSessionNoteFor: the note on the target's line, from a cached read", async () => {
      const { lm, ended } = noted();
      await focus(lm, [9, 0], [9, 25]);
      expect(await lm.readSessionNoteFor(ended[0])).toBeNull();
      await lm.writeSessionNote(ended[0], { face: "frown", text: "x" });
      expect(await lm.readSessionNoteFor(ended[0])).toEqual({ face: "frown", text: "x" });
      expect(await lm.readSessionNoteFor({ ...ended[0], path: null })).toBeNull();
    });

    it("lastLoggedSessionNote: the newest focus line of today's file, else yesterday's", async () => {
      const yesterday = "Logs/2026-10-01-gentle-pomodoro-log.md";
      const { vault, plugin, lm, ended } = noted({ [LOG]: "", [yesterday]: "" });
      expect(await lm.lastLoggedSessionNote()).toBeNull();
      // Yesterday's line only.
      vi.setSystemTime(new Date(2026, 9, 1, 22, 0));
      lm.startSession("focus", "Late", 25);
      vi.setSystemTime(new Date(2026, 9, 1, 22, 25));
      await lm.endSession("finished");
      at(9, 0);
      expect(await lm.lastLoggedSessionNote()).toMatchObject({
        path: yesterday,
        line: { sessionId: ended[0].sessionId, taskName: "Late" },
        note: null,
      });
      // Then today's, with its note; a break after it is passed over.
      await focus(lm, [9, 0], [9, 25], "Early");
      await lm.writeSessionNote(ended[1], { face: "meh", text: "n" });
      at(9, 30);
      lm.startSession("break", "No Task", 5, undefined, undefined, "short");
      at(9, 35);
      await lm.endSession("finished");
      expect(await lm.lastLoggedSessionNote()).toMatchObject({
        path: LOG,
        line: {
          sessionId: ended[1].sessionId,
          start: "2026-10-02 09:00:00",
          end: "2026-10-02 09:25:00",
        },
        note: { face: "meh", text: "n" },
      });
      expect(vault.contents[LOG]).toContain("☕ Rest");
      plugin.settings.logFolderPath = "";
      expect(await lm.lastLoggedSessionNote()).toBeNull();
    });
  });
});
