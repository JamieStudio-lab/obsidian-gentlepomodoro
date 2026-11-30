import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import moment from "moment";
import type { App } from "obsidian";
// The recording stubs, by path so `tsc` sees their extra members.
import {
  Menu,
  Modal,
  Platform,
  Scope,
  stubEl,
  stubFocus,
  type StubEl,
} from "../__mocks__/obsidian";
import { FORM_NOTE_LONG_MESSAGE, type LoggedLine } from "../logEditor";
import type { FocusNote } from "../logLine";
import {
  ReviewSessions,
  ReviewSessionsModal,
  type NoteSaveResult,
  type ReviewHost,
} from "../reviewModal";
import type { RunningMove } from "../reviewMotion";
import {
  DELETE_ITEM,
  EDIT_TIMES_ITEM,
  FIX_LABEL,
  NOTE_HINT_LABEL,
  LINE_CHANGED_TEXT,
  NOTE_SAVED_STATUS,
  NOT_SAVED_TEXT,
  REVIEW_TITLE,
  SESSION_ADDED_STATUS,
  SESSION_DELETED_STATUS,
  loggedDays,
} from "../reviewSessions";

/**
 * Review sessions (0.7.3), the dialog: drawn on stub elements with a fake
 * host — the files a map, reads that can be held back, a fake motion that
 * records each animation, timers run by hand. Lines are made up.
 */

const tail = (id: string) =>
  `[Session:: ${id}] [StartedBy:: start] [EndedBy:: stop] [Planned:: 1500] [Offset:: -240]`;
const line = (date: string, hhmm: string, id: string, note = "") =>
  `- 🍅 Focus [Task:: [[Projects/Garden.md|Plant the tulips]]] [Start:: ${date} ${hhmm}:00] [End:: ${date} ${hhmm.slice(0, 3)}${String(Number(hhmm.slice(3)) + 20).padStart(2, "0")}:00] [Scheduled:: 1500] [Pauses:: []] [Total:: 1200] [Status:: finished] [Type:: focus] [Overtime:: 0] ${tail(id)}${note}`;
const OCT_02 = `${line("2026-10-02", "10:00", "sa00000001", " [Note:: smile · went well]")}\n${line("2026-10-02", "11:00", "sa00000002")}\n`;
const OCT_01 = `${line("2026-10-01", "09:00", "sb00000001")}\n`;
const SEP_20 = `${line("2026-09-20", "09:00", "sc00000001")}\n`;
const FILES = { "2026-10-02": OCT_02, "2026-10-01": OCT_01, "2026-09-20": SEP_20 };

interface Fake {
  host: ReviewHost;
  files: Record<string, string>;
  reads: string[];
  cachedReads: string[];
  /** Reads held back: resolved by hand. */
  held: Map<string, (content: string | null) => void> | null;
  animations: { el: StubEl; frames: Keyframe[] }[];
  reduce: boolean;
  timers: (() => void)[];
  pushed: Scope[];
  popped: Scope[];
  watching: ((dates: string[]) => void) | null;
  stopped: number;
  saved: [string, LoggedLine, FocusNote][];
  saveAnswer: NoteSaveResult;
  deleted: LoggedLine[];
  deleteAnswer: boolean;
  edited: LoggedLine[];
  editAnswer: boolean;
  added: string[];
  addAnswer: string | null;
  openedLogs: string[];
  noteEnabled: boolean;
}

function fake(files: Record<string, string> = FILES): Fake {
  const f: Fake = {
    host: null as unknown as ReviewHost,
    files: { ...files },
    reads: [],
    cachedReads: [],
    held: null,
    animations: [],
    reduce: true,
    timers: [],
    pushed: [],
    popped: [],
    watching: null,
    stopped: 0,
    saved: [],
    saveAnswer: { ok: true, changed: true },
    deleted: [],
    deleteAnswer: true,
    edited: [],
    editAnswer: true,
    added: [],
    addAnswer: null,
    openedLogs: [],
    noteEnabled: true,
  };
  const app = {
    keymap: {
      pushScope: (scope: Scope) => f.pushed.push(scope),
      popScope: (scope: Scope) => f.popped.push(scope),
    },
  } as unknown as App;
  f.host = {
    app,
    today: () => "2026-10-02",
    weekStart: () => 1,
    days: () => loggedDays(Object.keys(f.files).map((d) => `Logs/${d}-gentle-pomodoro-log.md`)),
    read: (date) => {
      f.reads.push(date);
      if (f.held !== null) {
        return new Promise((resolve) => f.held?.set(date, resolve));
      }
      return Promise.resolve(f.files[date] ?? null);
    },
    readCached: (date) => {
      f.cachedReads.push(date);
      return Promise.resolve(f.files[date] ?? null);
    },
    goalSetting: () => 120,
    noteEnabled: () => f.noteEnabled,
    saveNote: (date, l, note) => {
      f.saved.push([date, l, note]);
      return Promise.resolve(f.saveAnswer);
    },
    deleteLine: (_date, l) => {
      f.deleted.push(l);
      return Promise.resolve(f.deleteAnswer);
    },
    editLine: (_date, l) => {
      f.edited.push(l);
      return Promise.resolve(f.editAnswer);
    },
    addSession: (date) => {
      f.added.push(date);
      return Promise.resolve(f.addAnswer);
    },
    openLog: (date) => {
      f.openedLogs.push(date);
      return Promise.resolve(date in f.files);
    },
    watch: (changed) => {
      f.watching = changed;
      return () => {
        f.stopped++;
        f.watching = null;
      };
    },
    format: (date, pattern) => moment(date).locale("en").format(pattern),
    motion: {
      reduceMotion: () => f.reduce,
      height: () => 40,
      gap: () => 4,
      animate: (el, frames): RunningMove => {
        f.animations.push({ el: el as unknown as StubEl, frames });
        return { finished: Promise.resolve(), cancel: () => undefined };
      },
    },
    setTimer: (run) => {
      f.timers.push(run);
      return f.timers.length;
    },
    clearTimer: (id) => {
      f.timers[id - 1] = () => undefined;
    },
  };
  return f;
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function mount(f: Fake, date?: string) {
  const parent = stubEl();
  const closed: string[] = [];
  const body = new ReviewSessions(parent as unknown as HTMLElement, f.host, {
    date,
    close: () => closed.push("closed"),
  });
  body.load();
  const root = body.rootEl as unknown as StubEl;
  return { body, root, closed };
}

function all(el: StubEl, cls: string): StubEl[] {
  const found: StubEl[] = [];
  const walk = (n: StubEl) => {
    if (n.classes.includes(cls)) found.push(n);
    n.children.forEach(walk);
  };
  walk(el);
  return found;
}
function one(el: StubEl, cls: string): StubEl {
  const found = all(el, cls);
  if (found.length !== 1) throw new Error(`${String(found.length)} × .${cls}`);
  return found[0];
}
const text = (el: StubEl): string => el.text + el.children.map(text).join("");

/** A click on `el`, through the body's one delegated listener. */
function click(root: StubEl, el: StubEl): void {
  for (const listener of root.listeners.click ?? []) {
    listener({ target: el, detail: 1 } as never);
  }
}
/** A key pressed with focus on `target`. */
function key(root: StubEl, target: StubEl, k: string, mods: Partial<KeyboardEvent> = {}): boolean {
  let prevented = false;
  for (const listener of root.listeners.keydown ?? []) {
    listener({
      key: k,
      target,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      repeat: false,
      isComposing: false,
      preventDefault: () => (prevented = true),
      ...mods,
    } as never);
  }
  return prevented;
}
function type(root: StubEl, textarea: StubEl, value: string): void {
  textarea.value = value;
  for (const listener of root.listeners.input ?? []) listener({ target: textarea } as never);
}
const label = (root: StubEl) => one(root, "gp-review-date-label").text;
const rows = (root: StubEl) => all(root, "gp-review-row");
const inactive = (el: StubEl) => el.getAttribute("aria-disabled") === "true";

beforeEach(() => {
  Menu.last = null;
  stubFocus.el = null;
  Platform.isMacOS = false;
});

describe("opening", () => {
  it("opens on the day asked, else its nearest logged day, with its rows and summary", async () => {
    const f = fake();
    const { root, body } = mount(f, "2026-09-25");
    await flush();
    expect(body.shownDate).toBe("2026-09-20");
    expect(label(root)).toBe("Sun, Sep 20, 2026");
    expect(rows(root)).toHaveLength(1);
    const today = mount(fake());
    await flush();
    expect(today.body.shownDate).toBe("2026-10-02");
    expect(rows(today.root)).toHaveLength(2);
    expect(one(today.root, "gp-review-summary-text").text).toBe(
      "40m focused · goal 2h · 2 sessions · 1 note"
    );
    // The meter: a <progress> with the fraction, no style written on it; its
    // wrapper carries the one published property, for the rings' colour.
    const meter = one(today.root, "gp-review-meter");
    expect(meter.tag).toBe("progress");
    expect(Number(meter.attrs.value)).toBeCloseTo(1 / 3);
    expect(meter.style.props).toEqual({});
    const wrap = one(today.root, "gp-review-meter-wrap");
    expect(wrap.children).toEqual([meter]);
    expect(Number(wrap.style.props["--gp-review-progress"])).toBeCloseTo(1 / 3, 3);
    expect(wrap.classes).not.toContain("is-met");
  });

  it("shows a written note in a neutral chip with its words, and Add a note where it can", async () => {
    const { root } = mount(fake());
    await flush();
    const [first, second] = rows(root);
    expect(one(first, "gp-review-face").icon).toBe("smile");
    expect(one(first, "gp-review-words").text).toBe("went well");
    expect(one(first, "gp-review-edit-note").attrs["aria-label"]).toBe("Edit note");
    expect(text(one(second, "gp-review-add-note"))).toBe("Add a note");
  });

  it("opens on today, empty, when nothing is logged", async () => {
    const { root, body } = mount(fake({}));
    await flush();
    expect(body.shownDate).toBe("2026-10-02");
    expect(one(root, "gp-review-empty").text).toBe("No sessions logged on Fri, Oct 2, 2026.");
    expect(inactive(all(root, "gp-review-step")[0])).toBe(true);
    expect(inactive(all(root, "gp-review-step")[1])).toBe(true);
    expect(one(root, "gp-review-latest").classes).toContain("gp-hidden");
  });

  it("says so when the day's log can't be read", async () => {
    const f = fake();
    f.host.read = () => Promise.reject(new Error("locked"));
    const { root } = mount(f);
    await flush();
    expect(one(root, "gp-review-empty").text).toBe("The log for 2026-10-02 couldn't be opened.");
  });
});

describe("the date bar", () => {
  it("steps by logged day, inactive at the ends, and Latest goes to the newest", async () => {
    const f = fake();
    const { root, body } = mount(f, "2026-09-20");
    await flush();
    const [prev, next] = all(root, "gp-review-step");
    expect(inactive(prev)).toBe(true);
    expect(inactive(next)).toBe(false);
    expect(one(root, "gp-review-latest").classes).not.toContain("gp-hidden");
    click(root, prev);
    await flush();
    expect(body.shownDate).toBe("2026-09-20");
    click(root, next);
    await flush();
    expect(body.shownDate).toBe("2026-10-01");
    click(root, one(root, "gp-review-latest"));
    await flush();
    expect(body.shownDate).toBe("2026-10-02");
    expect(one(root, "gp-review-latest").classes).toContain("gp-hidden");
    expect(inactive(next)).toBe(true);
  });

  it("steps with Left and Right outside a text box, never from the box", async () => {
    const { root, body } = mount(fake());
    await flush();
    expect(key(root, one(root, "gp-review-date"), "ArrowLeft")).toBe(true);
    await flush();
    expect(body.shownDate).toBe("2026-10-01");
    key(root, one(root, "gp-review-date"), "ArrowRight", { shiftKey: true });
    await flush();
    expect(body.shownDate).toBe("2026-10-01");
    click(root, one(root, "gp-review-add-note"));
    const box = one(root, "gp-note-text");
    expect(key(root, box, "ArrowRight")).toBe(false);
    await flush();
    expect(body.shownDate).toBe("2026-10-01");
  });

  it("draws only the newest of two reads: an overtaken one is dropped", async () => {
    const f = fake();
    const { root, body } = mount(f);
    await flush();
    f.held = new Map();
    click(root, all(root, "gp-review-step")[0]); // 10-01, held
    await flush();
    click(root, one(root, "gp-review-latest")); // hidden on 10-02: nothing
    // A second step is asked while the first read waits.
    body.goTo("2026-09-20");
    await flush();
    f.held.get("2026-09-20")?.(f.files["2026-09-20"]);
    await flush();
    expect(body.shownDate).toBe("2026-09-20");
    f.held.get("2026-10-01")?.(f.files["2026-10-01"]);
    await flush();
    expect(body.shownDate).toBe("2026-09-20");
    expect(rows(root)).toHaveLength(1);
  });
});

describe("the calendar", () => {
  async function opened(f = fake(), date?: string) {
    const m = mount(f, date);
    await flush();
    click(m.root, one(m.root, "gp-review-date"));
    await flush();
    return m;
  }

  it("opens under the date with the month's days: only a logged day is a button", async () => {
    const f = fake();
    const { root } = await opened(f);
    const date = one(root, "gp-review-date");
    expect(date.attrs["aria-expanded"]).toBe("true");
    expect(date.attrs["aria-haspopup"]).toBe("dialog");
    expect(one(root, "gp-review-popover").classes).not.toContain("gp-hidden");
    expect(one(root, "gp-review-cal-month").text).toBe("October 2026");
    const days = all(root, "gp-review-cal-day");
    expect(days).toHaveLength(31);
    const buttons = days.filter((d) => d.tag === "button");
    expect(buttons.map((b) => b.attrs["aria-label"])).toEqual([
      "Thu, Oct 1, 2026",
      "Fri, Oct 2, 2026",
    ]);
    expect(days.filter((d) => d.classes.includes("is-unlogged"))).toHaveLength(29);
    // Monday first: 1 Oct 2026 is a Thursday, after three blanks.
    expect(all(root, "gp-review-cal-blank").length).toBeGreaterThanOrEqual(3);
    expect(buttons[1].classes).toContain("is-shown");
    expect(buttons[1].classes).toContain("is-today");
    // The keyboard goes in, on the day shown; Escape is caught above the dialog.
    expect(stubFocus.el).toBe(buttons[1]);
    expect(f.pushed).toHaveLength(1);
  });

  it("rings each logged day from a cached read, once: one progress number, no note dot", async () => {
    const f = fake();
    const { root } = await opened(f);
    await flush();
    expect(f.cachedReads.sort()).toEqual(["2026-10-01", "2026-10-02"]);
    const days = all(root, "gp-review-cal-day");
    const [oct1, oct2] = days.filter((d) => d.tag === "button");
    // 20 and 40 minutes of a 2-hour goal.
    expect(oct1.style.props).toEqual({ "--gp-review-progress": "0.167" });
    expect(oct2.style.props).toEqual({ "--gp-review-progress": "0.333" });
    expect(oct2.classes).not.toContain("is-met");
    expect(oct2.attrs.title).toBe("40m of a 2h goal");
    // Each logged day draws its ring: a track and an arc.
    for (const cell of [oct1, oct2]) {
      expect(one(cell, "gp-review-ring").tag).toBe("svg");
      expect(one(cell, "gp-review-ring-track").tag).toBe("circle");
      expect(one(cell, "gp-review-ring-arc").tag).toBe("circle");
    }
    // An unlogged day: a plain number, no ring, no progress, no title.
    for (const cell of days.filter((d) => d.tag !== "button")) {
      expect(cell.style.props).toEqual({});
      expect(cell.children).toEqual([]);
      expect(cell.attrs.title).toBeUndefined();
    }
    // Oct 2 has a note: the calendar shows none.
    expect(all(root, "gp-review-cal-dot")).toEqual([]);
    expect(oct2.classes).not.toContain("has-note");
    // Back and forth: read once for the dialog's life.
    click(root, all(root, "gp-review-cal-step")[0]);
    await flush();
    click(root, all(root, "gp-review-cal-step")[1]);
    await flush();
    expect(f.cachedReads.filter((d) => d.startsWith("2026-10"))).toHaveLength(2);
  });

  it("drops the marks of a month left before they were read", async () => {
    const f = fake();
    const held = new Map<string, (c: string | null) => void>();
    f.host.readCached = (date) => {
      f.cachedReads.push(date);
      return new Promise((resolve) => held.set(date, resolve));
    };
    const { root } = await opened(f);
    // The calendar closes while October's first read is out: its answer
    // paints nothing, and the reads after it never start.
    const escape = f.pushed[0].keys.find((k) => k.key === "Escape");
    escape?.func({} as never, {} as never);
    const first = [...held.keys()][0];
    held.get(first)?.(f.files[first]);
    await flush();
    expect(f.cachedReads).toHaveLength(1);
    const oct = all(root, "gp-review-cal-day").filter((d) => d.tag === "button");
    expect(oct.some((d) => "--gp-review-progress" in d.style.props)).toBe(false);
  });

  it("rings a met day full and bolder, and a day over its goal no further", async () => {
    const big = (date: string, total: number, id: string) =>
      line(date, "09:00", id).replace("[Total:: 1200]", `[Total:: ${String(total)}]`);
    const f = fake({
      ...FILES,
      "2026-10-01": `${big("2026-10-01", 11520, "sd00000001")}\n`,
    });
    const { root } = await opened(f);
    await flush();
    const oct1 = all(root, "gp-review-cal-day").filter((d) => d.tag === "button")[0];
    expect(oct1.style.props["--gp-review-progress"]).toBe("1");
    expect(oct1.classes).toContain("is-met");
    // A past day with no goal of its own: against two hours.
    expect(oct1.attrs.title).toBe("3h 12m focus · no goal, measured against 2h");
  });

  it("steps by month, an empty month all plain, and stops at the ends", async () => {
    const { root } = await opened();
    const [prev, next] = all(root, "gp-review-cal-step");
    expect(inactive(next)).toBe(true);
    click(root, next);
    expect(one(root, "gp-review-cal-month").text).toBe("October 2026");
    click(root, prev);
    expect(one(root, "gp-review-cal-month").text).toBe("September 2026");
    expect(all(root, "gp-review-cal-day").filter((d) => d.tag === "button")).toHaveLength(1);
    expect(inactive(prev)).toBe(true);
    click(root, prev);
    expect(one(root, "gp-review-cal-month").text).toBe("September 2026");
  });

  it("picks a day: the calendar closes, focus goes back to the date, the day shows", async () => {
    const f = fake();
    const { root, body } = await opened(f);
    const oct1 = all(root, "gp-review-cal-day").filter((d) => d.tag === "button")[0];
    click(root, oct1);
    await flush();
    expect(body.shownDate).toBe("2026-10-01");
    expect(one(root, "gp-review-date").attrs["aria-expanded"]).toBe("false");
    expect(one(root, "gp-review-popover").classes).toContain("gp-hidden");
    expect(stubFocus.el).toBe(one(root, "gp-review-date"));
    expect(f.popped).toEqual(f.pushed);
  });

  it("closes on Escape without closing the dialog", async () => {
    const f = fake();
    const { root } = await opened(f);
    const scope = f.pushed[0];
    const escape = scope.keys.find((k) => k.key === "Escape");
    expect(escape?.func({} as never, {} as never)).toBe(false);
    expect(one(root, "gp-review-popover").classes).toContain("gp-hidden");
    expect(f.popped).toEqual([scope]);
  });

  it("closes on a click elsewhere in the dialog, not inside it", async () => {
    const { root } = await opened();
    for (const listener of root.listeners.mousedown ?? []) {
      listener({ target: one(root, "gp-review-cal-month") } as never);
    }
    expect(one(root, "gp-review-popover").classes).not.toContain("gp-hidden");
    for (const listener of root.listeners.mousedown ?? []) {
      listener({ target: one(root, "gp-review-summary") } as never);
    }
    expect(one(root, "gp-review-popover").classes).toContain("gp-hidden");
  });

  it("moves among logged days with the arrows, and by month with Page Up and Down", async () => {
    const f = fake();
    const { root } = await opened(f);
    const cell = (date: string) =>
      all(root, "gp-review-cal-day").find((d) => d.attrs["aria-label"] === date);
    key(root, cell("Fri, Oct 2, 2026")!, "ArrowLeft");
    expect(stubFocus.el).toBe(cell("Thu, Oct 1, 2026"));
    key(root, cell("Thu, Oct 1, 2026")!, "ArrowLeft");
    // Into September: the grid moves with it.
    expect(one(root, "gp-review-cal-month").text).toBe("September 2026");
    expect(stubFocus.el).toBe(cell("Sun, Sep 20, 2026"));
    // A month on, to the logged day nearest the 20th: the 2nd.
    key(root, cell("Sun, Sep 20, 2026")!, "PageDown");
    expect(one(root, "gp-review-cal-month").text).toBe("October 2026");
    expect(stubFocus.el).toBe(cell("Fri, Oct 2, 2026"));
    key(root, cell("Fri, Oct 2, 2026")!, "ArrowUp");
    expect(stubFocus.el).toBe(cell("Thu, Oct 1, 2026"));
  });

  it("swaps to a month and year chooser and back", async () => {
    const { root } = await opened();
    click(root, one(root, "gp-review-cal-month"));
    expect(one(root, "gp-review-cal-month").attrs["aria-expanded"]).toBe("true");
    const cells = all(root, "gp-review-cal-month-cell");
    expect(cells).toHaveLength(12);
    await flush();
    expect(cells.map((c) => inactive(c))).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      true,
      true,
    ]);
    // A logged month: its total focus and a bar per logged day; the day
    // count it showed before is gone.
    expect(all(root, "gp-review-cal-count")).toEqual([]);
    expect(one(cells[9], "gp-review-cal-total").text).toBe("1h");
    expect(one(cells[8], "gp-review-cal-total").text).toBe("20m");
    const bars = all(cells[9], "gp-review-cal-mini-bar");
    expect(bars.map((b) => b.style.props["--gp-review-progress"])).toEqual(["0.167", "0.333"]);
    expect(one(cells[0], "gp-review-cal-total").text).toBe("");
    expect(all(cells[0], "gp-review-cal-mini-bar")).toEqual([]);
    // One year of logs: one pill, the one shown, filled.
    const pills = all(root, "gp-review-cal-year");
    expect(pills.map((p) => p.text)).toEqual(["2026"]);
    expect(pills[0].attrs["aria-pressed"]).toBe("true");
    expect(all(root, "gp-review-cal-step").filter((b) => !b.classes.includes("gp-hidden"))).toEqual(
      []
    );
    click(root, cells[0]);
    expect(all(root, "gp-review-cal-month-cell")).toHaveLength(12);
    click(root, cells[8]);
    expect(one(root, "gp-review-cal-month").text).toBe("September 2026");
    expect(all(root, "gp-review-cal-day").length).toBe(30);
    click(root, one(root, "gp-review-cal-month"));
    click(root, one(root, "gp-review-cal-month"));
    expect(all(root, "gp-review-cal-day").length).toBe(30);
  });

  it("offers each year as a pill, a year without logs inactive, and reads a year's months lazily", async () => {
    const f = fake({
      ...FILES,
      "2024-05-03": `${line("2024-05-03", "09:00", "se00000001")}\n`,
    });
    const { root } = await opened(f);
    click(root, one(root, "gp-review-cal-month"));
    await flush();
    const pills = all(root, "gp-review-cal-year");
    expect(pills.map((p) => p.text)).toEqual(["2024", "2025", "2026"]);
    expect(pills.map(inactive)).toEqual([false, true, false]);
    expect(pills.map((p) => p.attrs["aria-pressed"])).toEqual(["false", "false", "true"]);
    // 2024's one day is not read until its year is shown.
    expect(f.cachedReads).not.toContain("2024-05-03");
    // An inactive pill does nothing.
    click(root, pills[1]);
    expect(all(root, "gp-review-cal-year")[2].attrs["aria-pressed"]).toBe("true");
    click(root, pills[0]);
    await flush();
    const now = all(root, "gp-review-cal-year");
    expect(now.map((p) => p.attrs["aria-pressed"])).toEqual(["true", "false", "false"]);
    // The focus stays on the pill pressed, as drawn again.
    expect(stubFocus.el).toBe(now[0]);
    expect(f.cachedReads).toContain("2024-05-03");
    const may = all(root, "gp-review-cal-month-cell")[4];
    expect(inactive(may)).toBe(false);
    expect(one(may, "gp-review-cal-total").text).toBe("20m");
    // Read once for the dialog's life: back to 2026 and again to 2024.
    click(root, now[2]);
    await flush();
    click(root, all(root, "gp-review-cal-year")[0]);
    await flush();
    expect(f.cachedReads.filter((d) => d === "2024-05-03")).toHaveLength(1);
  });

  it("drops a year's reads overtaken by another year", async () => {
    const f = fake({
      ...FILES,
      "2024-05-03": `${line("2024-05-03", "09:00", "se00000001")}\n`,
      "2024-05-04": `${line("2024-05-04", "09:00", "se00000002")}\n`,
    });
    const held = new Map<string, (c: string | null) => void>();
    f.host.readCached = (date) => {
      f.cachedReads.push(date);
      return new Promise((resolve) => held.set(date, resolve));
    };
    const { root } = await opened(f);
    click(root, one(root, "gp-review-cal-month"));
    click(root, all(root, "gp-review-cal-year")[0]);
    // 2024's first read is out; 2026 is pressed before it lands.
    expect([...held.keys()]).toContain("2024-05-03");
    click(root, all(root, "gp-review-cal-year")[2]);
    held.get("2024-05-03")?.(f.files["2024-05-03"]);
    await flush();
    // Its answer goes no further: 4 May is never asked for.
    expect(f.cachedReads).not.toContain("2024-05-04");
    expect(all(root, "gp-review-cal-mini-bar")).toEqual([]);
  });

  it("Today picks today when it is logged", async () => {
    const f = fake();
    const { root, body } = await opened(f, "2026-09-20");
    expect(one(root, "gp-review-cal-month").text).toBe("September 2026");
    const today = one(root, "gp-review-cal-today");
    expect(today.text).toBe("Today");
    click(root, today);
    await flush();
    expect(body.shownDate).toBe("2026-10-02");
    expect(one(root, "gp-review-popover").classes).toContain("gp-hidden");
    expect(stubFocus.el).toBe(one(root, "gp-review-date"));
  });

  it("Today shows today's month when today is not logged, and keeps the focus", async () => {
    const f = fake();
    f.host.today = () => "2026-11-05";
    const { root, body } = await opened(f, "2026-09-20");
    // From the month view too.
    click(root, one(root, "gp-review-cal-month"));
    const today = one(root, "gp-review-cal-today");
    expect(inactive(today)).toBe(false);
    click(root, today);
    expect(one(root, "gp-review-cal-month").text).toBe("November 2026");
    expect(one(root, "gp-review-cal-month").attrs["aria-expanded"]).toBe("false");
    expect(all(root, "gp-review-cal-day")).toHaveLength(30);
    expect(one(root, "gp-review-popover").classes).not.toContain("gp-hidden");
    expect(body.shownDate).toBe("2026-09-20");
    expect(stubFocus.el).toBe(today);
    // Today, not logged: marked, but not a button.
    const fifth = all(root, "gp-review-cal-day").find((d) => d.text === "5");
    expect(fifth?.tag).toBe("span");
    expect(fifth?.classes).toContain("is-today");
  });

  it("a pick touches only the two cells it concerns: no cell redrawn or animated", async () => {
    const f = fake();
    f.reduce = false;
    const { root } = await opened(f);
    await flush();
    const grid = one(root, "gp-review-cal-grid");
    const before = [...grid.children];
    const snapshot = before.map((c) => ({
      classes: [...c.classes],
      attrs: { ...c.attrs },
      props: { ...c.style.props },
      children: [...c.children],
    }));
    f.animations.length = 0;
    const oct1 = before.find((c) => c.attrs["aria-label"] === "Thu, Oct 1, 2026")!;
    const oct2 = before.find((c) => c.attrs["aria-label"] === "Fri, Oct 2, 2026")!;
    click(root, oct1);
    await flush();
    expect(one(root, "gp-review-cal-grid")).toBe(grid);
    expect(grid.children).toEqual(before);
    before.forEach((cell, i) => {
      expect(cell.children).toEqual(snapshot[i].children);
      expect(cell.style.props).toEqual(snapshot[i].props);
      if (cell === oct1 || cell === oct2) return;
      expect(cell.classes).toEqual(snapshot[i].classes);
      expect(cell.attrs).toEqual(snapshot[i].attrs);
    });
    expect(oct1.classes).toContain("is-shown");
    expect(oct1.attrs["aria-pressed"]).toBe("true");
    expect(oct2.classes).not.toContain("is-shown");
    expect(oct2.attrs["aria-pressed"]).toBe("false");
    // Nothing in the grid moves; the calendar itself fades out.
    expect(f.animations.filter((a) => grid.contains(a.el) || a.el === grid)).toEqual([]);
    expect(f.animations.some((a) => a.el.classes.includes("gp-review-popover"))).toBe(true);
  });

  it("explains the ring in its footer", async () => {
    const { root } = await opened();
    const legend = one(root, "gp-review-cal-legend");
    expect(text(legend)).toBe("of goal");
    const sample = one(legend, "gp-review-cal-legend-ring");
    expect(sample.style.props["--gp-review-progress"]).toBe("0.6");
    expect(one(sample, "gp-review-ring-arc").tag).toBe("circle");
  });
});

describe("the inline editor", () => {
  async function editing(f = fake()) {
    const m = mount(f);
    await flush();
    click(m.root, one(rows(m.root)[1], "gp-review-add-note"));
    return m;
  }

  it("opens under the row with the card's faces and box, the focus in the box", async () => {
    const f = fake();
    const { root } = await editing(f);
    const editor = one(root, "gp-review-editor");
    expect(editor.classes).toContain("gp-note");
    expect(all(editor, "gp-note-face").map((b) => b.attrs["data-face"])).toEqual([
      "frown",
      "meh",
      "smile",
    ]);
    const box = one(editor, "gp-note-text");
    expect(box.attrs.maxlength).toBe("2000");
    expect(stubFocus.el).toBe(box);
    const save = one(editor, "gp-note-save");
    expect(save.text).toBe("Save");
    expect(inactive(save)).toBe(true);
    expect(f.pushed).toHaveLength(1);
  });

  it("saves the words on the line as read, then reads the day again", async () => {
    const f = fake();
    const { root, body } = await editing(f);
    const editor = one(root, "gp-review-editor");
    click(root, all(editor, "gp-note-face")[1]);
    type(root, one(editor, "gp-note-text"), "  a slow start ");
    expect(inactive(one(editor, "gp-note-save"))).toBe(false);
    const before = f.reads.length;
    click(root, one(editor, "gp-note-save"));
    await flush();
    expect(f.saved).toHaveLength(1);
    expect(f.saved[0][0]).toBe("2026-10-02");
    expect(f.saved[0][1].text).toBe(OCT_02.split("\n")[1]);
    expect(f.saved[0][2]).toEqual({ face: "meh", text: "a slow start" });
    expect(body.statusText).toBe(NOTE_SAVED_STATUS);
    expect(f.reads.length).toBe(before + 1);
    expect(all(root, "gp-review-editor")).toHaveLength(0);
    expect(f.popped).toEqual(f.pushed);
  });

  it("saves with Mod+Enter, not a held one, and not while composing", async () => {
    const f = fake();
    const { root } = await editing(f);
    const box = one(root, "gp-note-text");
    type(root, box, "done");
    expect(key(root, box, "Enter", { ctrlKey: true, repeat: true })).toBe(true);
    expect(key(root, box, "Enter", { ctrlKey: true, isComposing: true })).toBe(true);
    await flush();
    expect(f.saved).toHaveLength(0);
    key(root, box, "Enter", { ctrlKey: true });
    await flush();
    expect(f.saved).toHaveLength(1);
  });

  it("shows a refusal under the box and keeps the words", async () => {
    const f = fake();
    f.saveAnswer = { ok: false, message: "Too long." };
    const { root } = await editing(f);
    const box = one(root, "gp-note-text");
    type(root, box, "words");
    click(root, one(root, "gp-note-save"));
    await flush();
    expect(one(root, "gp-review-editor-message").text).toBe("Too long.");
    expect(one(root, "gp-note-text").value).toBe("words");
  });

  it("cancels: the row comes back and the focus goes to its note button", async () => {
    const f = fake();
    const { root } = await editing(f);
    click(root, one(root, "gp-review-cancel"));
    await flush();
    expect(all(root, "gp-review-editor")).toHaveLength(0);
    expect(stubFocus.el).toBe(one(rows(root)[1], "gp-review-add-note"));
    expect(f.popped).toEqual(f.pushed);
  });

  it("opens one at a time: an unsaved one stays, says so and shakes", async () => {
    const f = fake();
    f.reduce = false;
    const { root } = await editing(f);
    type(root, one(root, "gp-note-text"), "half a thought");
    f.animations.length = 0;
    click(root, one(rows(root)[0], "gp-review-edit-note"));
    expect(all(root, "gp-review-editor")).toHaveLength(1);
    expect(one(root, "gp-note-text").value).toBe("half a thought");
    expect(one(root, "gp-review-editor-message").text).toBe(NOT_SAVED_TEXT);
    expect(f.animations.some((a) => a.el.classes.includes("gp-review-editor"))).toBe(true);
    // Escape too keeps unsaved words.
    const escape = f.pushed[0].keys.find((k) => k.key === "Escape");
    expect(escape?.func({} as never, {} as never)).toBe(false);
    await flush();
    expect(all(root, "gp-review-editor")).toHaveLength(1);
    // So does stepping to another day: the day stays, the editor with it.
    const reads = f.reads.length;
    click(root, all(root, "gp-review-step")[0]);
    await flush();
    expect(f.reads.length).toBe(reads);
    expect(label(root)).toBe("Fri, Oct 2, 2026");
    expect(one(root, "gp-note-text").value).toBe("half a thought");
  });

  it("opens one at a time: words as written close quietly for the next", async () => {
    const { root } = await editing();
    click(root, one(rows(root)[0], "gp-review-edit-note"));
    expect(all(root, "gp-review-editor")).toHaveLength(1);
    expect(one(root, "gp-note-text").value).toBe("went well");
    expect(one(root, "gp-note-save").text).toBe("Update");
    expect(one(rows(root)[1], "gp-review-add-note")).toBeDefined();
  });

  it("closes on Escape when the words are as written", async () => {
    const f = fake();
    const { root } = await editing(f);
    const escape = f.pushed[0].keys.find((k) => k.key === "Escape");
    expect(escape?.func({} as never, {} as never)).toBe(false);
    await flush();
    expect(all(root, "gp-review-editor")).toHaveLength(0);
  });

  it("keeps its words across a reload of the day, and says when its line changed", async () => {
    const f = fake();
    const { root } = await editing(f);
    type(root, one(root, "gp-note-text"), "kept");
    const editorRow = rows(root)[1];
    // The other line changes: the editor's row stays as it is.
    f.files["2026-10-02"] = OCT_02.replace("[Note:: smile · went well]", "[Note:: meh]");
    f.watching?.(["2026-10-02"]);
    f.timers.at(-1)?.();
    await flush();
    expect(rows(root)[1]).toBe(editorRow);
    expect(one(root, "gp-note-text").value).toBe("kept");
    expect(all(rows(root)[0], "gp-review-words")).toHaveLength(0);
    expect(inactive(one(root, "gp-note-save"))).toBe(false);
    // Its own line changes: it stays, says so, and Save goes inactive.
    f.files["2026-10-02"] = OCT_02.replace("11:00:00", "11:01:00");
    f.watching?.(["2026-10-02"]);
    f.timers.at(-1)?.();
    await flush();
    expect(one(root, "gp-note-text").value).toBe("kept");
    expect(one(root, "gp-review-editor-message").text).toBe(LINE_CHANGED_TEXT);
    expect(inactive(one(root, "gp-note-save"))).toBe(true);
    click(root, one(root, "gp-note-save"));
    await flush();
    expect(f.saved).toHaveLength(0);
  });
});

describe("the row's menu", () => {
  it("offers Edit times or task and Delete, not as a native menu", async () => {
    const { root } = mount(fake());
    await flush();
    click(root, one(rows(root)[0], "gp-review-more"));
    expect(Menu.last?.native).toBe(false);
    expect(Menu.last?.items.map((i) => [i.title, i.warning])).toEqual([
      [EDIT_TIMES_ITEM, false],
      [DELETE_ITEM, true],
    ]);
  });

  it("edits the line in the form and reads the day again", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-more"));
    const before = f.reads.length;
    Menu.last?.items[0].click?.();
    await flush();
    expect(f.edited.map((l) => l.text)).toEqual([OCT_02.split("\n")[1]]);
    expect(f.reads.length).toBe(before + 1);
  });

  it("deletes after the host asks, and says so in the status line", async () => {
    const f = fake();
    const { root, body } = mount(f);
    await flush();
    click(root, one(rows(root)[0], "gp-review-more"));
    f.files["2026-10-02"] = `${OCT_02.split("\n")[1]}\n`;
    Menu.last?.items[1].click?.();
    await flush();
    expect(f.deleted).toHaveLength(1);
    expect(body.statusText).toBe(SESSION_DELETED_STATUS);
    expect(rows(root)).toHaveLength(1);
  });

  it("keeps the focus in the dialog when the row it was on goes or is drawn again", async () => {
    const inside = (root: StubEl, el: StubEl | null) => {
      for (let n = el; n !== null; n = n.parent) if (n === root) return true;
      return false;
    };
    const f = fake();
    const { root } = mount(f);
    await flush();
    // Delete: the ⋯ that was pressed goes with its row.
    let more = one(rows(root)[0], "gp-review-more");
    more.focus();
    click(root, more);
    f.files["2026-10-02"] = `${OCT_02.split("\n")[1]}\n`;
    Menu.last?.items[1].click?.();
    await flush();
    expect(inside(root, stubFocus.el)).toBe(true);
    // Edit times: the row is drawn again from the file.
    more = one(rows(root)[0], "gp-review-more");
    more.focus();
    click(root, more);
    Menu.last?.items[0].click?.();
    await flush();
    expect(inside(root, stubFocus.el)).toBe(true);
    expect(stubFocus.el?.classes).toContain("gp-review-more");
  });
});

describe("the summary's With notes chip", () => {
  it("shows only rows with a note, and stays set across days", async () => {
    const { root } = mount(fake());
    await flush();
    const chip = one(root, "gp-review-chip");
    click(root, chip);
    await flush();
    expect(chip.attrs["aria-pressed"]).toBe("true");
    expect(rows(root)).toHaveLength(1);
    click(root, all(root, "gp-review-step")[0]);
    await flush();
    expect(rows(root)).toHaveLength(0);
    expect(one(root, "gp-review-empty").text).toBe("No sessions with a note on Thu, Oct 1, 2026.");
  });

  /** Moves that wait: each is finished by hand, and a cancelled one rejects. */
  function heldMoves(f: Fake) {
    const moves: { el: StubEl; frames: Keyframe[]; finish: () => void; cancelled: boolean }[] = [];
    f.reduce = false;
    f.host.motion.animate = (el, frames) => {
      let resolve: (v: unknown) => void = () => undefined;
      let reject: (e: unknown) => void = () => undefined;
      const finished = new Promise((rs, rj) => ((resolve = rs), (reject = rj)));
      finished.catch(() => undefined);
      const move = {
        el: el as unknown as StubEl,
        frames,
        finish: () => resolve(undefined),
        cancelled: false,
      };
      moves.push(move);
      return {
        finished,
        cancel: () => {
          move.cancelled = true;
          reject(new Error("cancelled"));
        },
      };
    };
    return moves;
  }
  const folded = { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: "-4px" };
  const moving = (root: StubEl) => all(root, "gp-review-moving");
  /** The dialog open on a day, its entrance over. */
  async function opened(date?: string) {
    const f = fake();
    const { root } = mount(f, date);
    await flush();
    return { f, root, chip: one(root, "gp-review-chip"), moves: heldMoves(f) };
  }

  it("folds the rows without a note together, to nothing, and draws the list after", async () => {
    const { root, chip, moves } = await opened();
    click(root, chip);
    await flush();
    // Mid-move: both rows still there, only the one without a note moving.
    expect(rows(root)).toHaveLength(2);
    expect(moves.map((m) => m.el)).toEqual([rows(root)[1]]);
    expect(moves[0].frames[0]).toMatchObject({ height: "40px", opacity: 1 });
    // Height, padding and the list's gap all go: the folded row takes no room.
    expect(moves[0].frames.at(-1)).toMatchObject({ ...folded, opacity: 0 });
    expect(moving(root)).toEqual([rows(root)[1]]);
    expect(all(root, "gp-review-empty")).toHaveLength(0);
    moves[0].finish();
    await flush();
    expect(rows(root)).toHaveLength(1);
    expect(moving(root)).toEqual([]);
  });

  it("unfolds the empty line on the same clock when every row leaves", async () => {
    const { root, chip, moves } = await opened("2026-10-01");
    click(root, chip);
    await flush();
    const empty = one(root, "gp-review-empty");
    expect(empty.text).toBe("No sessions with a note on Thu, Oct 1, 2026.");
    // One move: the row folding and the line unfolding, started together.
    expect(moves.map((m) => m.el)).toEqual([rows(root)[0], empty]);
    expect(moves[1].frames[0]).toMatchObject({ ...folded, opacity: 0 });
    expect(moves[1].frames.at(-1)).toMatchObject({ height: "40px", opacity: 1 });
    // It stays unseen while its room opens.
    expect(moves[1].frames[1]).toMatchObject({ opacity: 0 });
    for (const m of moves) m.finish();
    await flush();
    expect(rows(root)).toHaveLength(0);
    expect(one(root, "gp-review-empty").text).toBe(empty.text);
    expect(moving(root)).toEqual([]);
  });

  it("unfolds the rows that come back when it is turned off", async () => {
    const { f, root, chip, moves } = await opened();
    f.reduce = true;
    click(root, chip);
    await flush();
    expect(rows(root)).toHaveLength(1);
    f.reduce = false;
    click(root, chip);
    await flush();
    expect(chip.attrs["aria-pressed"]).toBe("false");
    // The list is as it will stay; only the row that was hidden moves.
    expect(rows(root)).toHaveLength(2);
    expect(moves.map((m) => m.el)).toEqual([rows(root)[1]]);
    expect(moves[0].frames[0]).toMatchObject({ ...folded, opacity: 0 });
    expect(moves[0].frames.at(-1)).toMatchObject({ height: "40px", opacity: 1 });
    moves[0].finish();
    await flush();
    expect(rows(root)).toHaveLength(2);
    expect(moving(root)).toEqual([]);
  });

  it("folds the empty line away above the rows coming back, then takes it out", async () => {
    const { f, root, chip, moves } = await opened("2026-10-01");
    f.reduce = true;
    click(root, chip);
    await flush();
    const empty = one(root, "gp-review-empty");
    f.reduce = false;
    click(root, chip);
    await flush();
    expect(moves.map((m) => m.el)).toEqual([empty, rows(root)[0]]);
    expect(moves[0].frames.at(-1)).toMatchObject({ ...folded, opacity: 0 });
    expect(one(root, "gp-review-empty")).toBe(empty);
    for (const m of moves) m.finish();
    await flush();
    expect(all(root, "gp-review-empty")).toHaveLength(0);
    expect(rows(root)).toHaveLength(1);
  });

  it("drops a fold overtaken by a second click, and ends with every row", async () => {
    const { root, chip, moves } = await opened("2026-10-01");
    click(root, chip);
    await flush();
    click(root, chip);
    await flush();
    expect(moves.every((m) => m.cancelled)).toBe(true);
    // Nothing was hidden yet, so nothing unfolds: no third move.
    expect(moves).toHaveLength(2);
    expect(chip.attrs["aria-pressed"]).toBe("false");
    expect(rows(root)).toHaveLength(1);
    expect(all(root, "gp-review-empty")).toHaveLength(0);
    expect(moving(root)).toEqual([]);
    // The dropped move ending late draws nothing.
    for (const m of moves) m.finish();
    await flush();
    expect(rows(root)).toHaveLength(1);
    expect(all(root, "gp-review-empty")).toHaveLength(0);
  });

  it("drops an unfold overtaken by a second click, its ghost line with it", async () => {
    const { f, root, chip, moves } = await opened("2026-10-01");
    f.reduce = true;
    click(root, chip);
    await flush();
    f.reduce = false;
    click(root, chip);
    await flush();
    const ghost = one(root, "gp-review-empty");
    click(root, chip);
    await flush();
    expect(moves.slice(0, 2).every((m) => m.cancelled)).toBe(true);
    // The ghost went at the click; the line now unfolding is the new one.
    const empty = one(root, "gp-review-empty");
    expect(empty).not.toBe(ghost);
    expect(moves.slice(2).map((m) => m.el)).toEqual([rows(root)[0], empty]);
    for (const m of moves) m.finish();
    await flush();
    expect(chip.attrs["aria-pressed"]).toBe("true");
    expect(rows(root)).toHaveLength(0);
    expect(all(root, "gp-review-empty")).toHaveLength(1);
    expect(moving(root)).toEqual([]);
  });

  it("takes the ghost line out when the day is drawn again mid-move", async () => {
    const { f, root, chip } = await opened("2026-10-01");
    f.reduce = true;
    click(root, chip);
    await flush();
    f.reduce = false;
    click(root, chip);
    await flush();
    expect(all(root, "gp-review-empty")).toHaveLength(1);
    // The day's file changed: the list is drawn from it, the move still running.
    f.watching?.(["2026-10-01"]);
    f.timers.at(-1)?.();
    await flush();
    expect(all(root, "gp-review-empty")).toHaveLength(0);
    expect(rows(root)).toHaveLength(1);
  });

  it("moves nothing either way under reduced motion", async () => {
    const { f, root, chip, moves } = await opened("2026-10-01");
    f.reduce = true;
    click(root, chip);
    expect(rows(root)).toHaveLength(0);
    expect(all(root, "gp-review-empty")).toHaveLength(1);
    click(root, chip);
    expect(rows(root)).toHaveLength(1);
    expect(all(root, "gp-review-empty")).toHaveLength(0);
    expect(moves).toEqual([]);
    expect(f.animations).toEqual([]);
  });
});

describe("the footer", () => {
  it("adds a session on the day shown and goes to the day it went to", async () => {
    const f = fake();
    f.addAnswer = "2026-10-01";
    const { root, body } = mount(f);
    await flush();
    click(root, one(root, "gp-review-add"));
    await flush();
    expect(f.added).toEqual(["2026-10-02"]);
    expect(body.statusText).toBe(SESSION_ADDED_STATUS);
    expect(body.shownDate).toBe("2026-10-01");
  });

  it("tints an added row on the day shown", async () => {
    const f = fake();
    f.host.addSession = (date) => {
      f.files[date] = `${OCT_02}${line("2026-10-02", "14:00", "sa00000003")}\n`;
      return Promise.resolve(date);
    };
    const { root } = mount(f);
    await flush();
    click(root, one(root, "gp-review-add"));
    await flush();
    expect(rows(root).map((r) => r.classes.includes("gp-review-row-added"))).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("opens the day's log and closes, or stays when there is none", async () => {
    const f = fake();
    const { root, closed } = mount(f);
    await flush();
    click(root, one(root, "gp-review-open-log"));
    await flush();
    expect(f.openedLogs).toEqual(["2026-10-02"]);
    expect(closed).toEqual(["closed"]);
    const empty = mount(fake({}));
    await flush();
    click(empty.root, one(empty.root, "gp-review-open-log"));
    await flush();
    expect(empty.closed).toEqual([]);
  });
});

describe("events and lifetime", () => {
  it("reads the day again once a burst of vault events settles", async () => {
    const f = fake();
    mount(f);
    await flush();
    const before = f.reads.length;
    f.watching?.(["2026-10-02"]);
    f.watching?.(["2026-10-02"]);
    expect(f.reads.length).toBe(before);
    f.timers.forEach((t) => t());
    await flush();
    expect(f.reads.length).toBe(before + 1);
    // Another day's file: no read of this one.
    f.watching?.(["2026-09-20"]);
    f.timers.at(-1)?.();
    await flush();
    expect(f.reads.length).toBe(before + 1);
  });

  it("reads the day shown again when its event is not the last of the burst", async () => {
    // A rename rewrites every log that links a note: one modify per file, and
    // the shown day's need not come last.
    const f = fake();
    mount(f);
    await flush();
    const before = f.reads.length;
    f.watching?.(["2026-10-02"]);
    f.watching?.(["2026-09-20"]);
    f.timers.forEach((t) => t());
    await flush();
    expect(f.reads.slice(before)).toEqual(["2026-10-02"]);
  });

  it("reads nothing more once closed, even when a write it began lands after", async () => {
    // Closed while the saved editor folds away: the fold is cancelled, and
    // nothing reads the day again into a dialog that has gone.
    const f = fake();
    f.reduce = false;
    const { root, body } = mount(f);
    await flush();
    f.host.motion.animate = (el, frames) => {
      f.animations.push({ el: el as unknown as StubEl, frames });
      let reject: (e: unknown) => void = () => undefined;
      const finished = new Promise((_, rj) => (reject = rj));
      finished.catch(() => undefined);
      return { finished, cancel: () => reject(new Error("cancelled")) };
    };
    click(root, one(rows(root)[1], "gp-review-add-note"));
    type(root, one(root, "gp-note-text"), "later");
    click(root, one(root, "gp-note-save"));
    await flush();
    expect(f.saved).toHaveLength(1);
    const before = f.reads.length;
    body.unload();
    await flush();
    expect(f.reads.length).toBe(before);
  });

  it("lets go of every listener, the vault events and the scope when it closes", async () => {
    const f = fake();
    const { root, body } = mount(f);
    await flush();
    click(root, one(root, "gp-review-date"));
    body.unload();
    expect(root.listeners.click ?? []).toEqual([]);
    expect(root.listeners.keydown ?? []).toEqual([]);
    expect(root.listeners.input ?? []).toEqual([]);
    expect(f.stopped).toBe(1);
    expect(f.popped).toEqual(f.pushed);
  });
});

describe("the polish (0.7.3)", () => {
  const REST = (d: string) =>
    `- ☕ Rest [Start:: ${d} 10:20:00] [End:: ${d} 10:25:00] [Scheduled:: 300] [Total:: 300] [Type:: short-break] ${tail("sr00000001")}`;
  /** Total 9000 s over a 20-minute span: Check log's "total" finding. */
  const BAD = (d: string) =>
    line(d, "12:00", "sz00000001").replace("[Total:: 1200]", "[Total:: 9000]");
  /** No Session: a line logged before 0.7.0, which can't hold a note. */
  const OLD = (d: string) => line(d, "13:00", "x").replace(/ \[Session::.*$/u, "");
  /** Two logs on one day overlapping: a finding in Check log's own words. */
  const OVER = (d: string) => line(d, "10:05", "so00000001");
  const DAY = "2026-10-02";
  const files = () => ({
    [DAY]: [line(DAY, "10:00", "sa00000001"), REST(DAY), BAD(DAY), OLD(DAY), ""].join("\n"),
    "2026-10-01": [line("2026-10-01", "10:00", "sb00000001"), OVER("2026-10-01"), ""].join("\n"),
  });

  it("marks the row's ⋯, pencil and Add a note quiet, and nothing else", async () => {
    const { root } = mount(fake());
    await flush();
    const quiet = all(root, "gp-review-quiet");
    expect(
      quiet.map((q) => q.classes.find((c) => c !== "gp-review-quiet" && c !== "clickable-icon"))
    ).toEqual(["gp-review-edit-note", "gp-review-more", "gp-review-add-note", "gp-review-more"]);
    // Opacity, never hidden: they stay in the DOM and the tab order.
    for (const q of quiet) expect(q.classes).not.toContain("gp-hidden");
  });

  it("keeps a row's controls shown while its menu is open, and lets go when it hides", async () => {
    const { root } = mount(fake());
    await flush();
    const row = rows(root)[1];
    click(root, one(row, "gp-review-more"));
    expect(row.classes).toContain("is-menu-open");
    expect(rows(root)[0].classes).not.toContain("is-menu-open");
    Menu.last?.hide();
    expect(row.classes).not.toContain("is-menu-open");
  });

  it("draws a break as one thin line, its length after its kind, its menu still there", async () => {
    const f = fake(files());
    const { root } = mount(f);
    await flush();
    const brk = rows(root)[1];
    expect(brk.classes).toContain("is-break");
    expect(one(brk, "gp-review-task").text).toBe("Short break · 5m");
    expect(one(brk, "gp-review-span").text).toBe("10:20–10:25");
    expect(all(brk, "gp-review-duration")).toEqual([]);
    // A focus row keeps its length under its range.
    expect(one(rows(root)[0], "gp-review-duration").text).toBe("20m");
    click(root, one(brk, "gp-review-more"));
    Menu.last?.items[0].click?.();
    await flush();
    expect(f.edited.map((l) => l.text)).toEqual([files()[DAY].split("\n")[1]]);
  });

  it("says a Total that doesn't add up plainly, and Fix opens Edit for that line", async () => {
    const f = fake(files());
    const { root } = mount(f);
    await flush();
    const bad = rows(root)[2];
    const warning = one(bad, "gp-review-warning");
    expect(one(warning, "gp-review-warning-text").text).toBe(
      "Logged 2h 30m, but the times add up to 20m."
    );
    const fix = one(warning, "gp-review-fix");
    expect(fix.text).toBe(FIX_LABEL);
    expect(fix.attrs.title).toBe(EDIT_TIMES_ITEM);
    click(root, fix);
    await flush();
    expect(f.edited.map((l) => l.text)).toEqual([files()[DAY].split("\n")[2]]);
  });

  it("keeps Check log's words, and no Fix, for every other finding", async () => {
    const { root } = mount(fake(files()), "2026-10-01");
    await flush();
    const warning = one(rows(root)[1], "gp-review-warning");
    expect(one(warning, "gp-review-warning-text").text).toMatch(
      /^Starts at 2026-10-01 10:05:00, before/u
    );
    expect(all(warning, "gp-review-fix")).toEqual([]);
  });

  it("puts a row's no-note reason behind an ⓘ, opened by a press under the row", async () => {
    const { root } = mount(fake(files()));
    await flush();
    const old = rows(root)[3];
    const info = one(old, "gp-review-hint-btn");
    const hint = one(old, "gp-review-hint");
    expect(info.attrs["aria-label"]).toBe(NOTE_HINT_LABEL);
    expect(info.attrs.title).toBe(hint.text);
    expect(hint.text).toMatch(/0\.7\.0/u);
    expect(info.attrs["aria-expanded"]).toBe("false");
    expect(hint.classes).toContain("gp-hidden");
    // The info button sits in the row's head, after the name.
    expect(info.parent?.classes).toContain("gp-review-head");
    click(root, info);
    expect(hint.classes).not.toContain("gp-hidden");
    expect(info.attrs["aria-expanded"]).toBe("true");
    click(root, info);
    expect(hint.classes).toContain("gp-hidden");
    expect(info.attrs["aria-expanded"]).toBe("false");
    // A row that can hold a note has no ⓘ.
    expect(all(rows(root)[0], "gp-review-hint-btn")).toEqual([]);
  });

  it("shows the With notes chip's check only while it is on", async () => {
    const { root } = mount(fake());
    await flush();
    const chip = one(root, "gp-review-chip");
    const check = one(chip, "gp-review-chip-check");
    expect(check.icon).toBe("check");
    expect(text(chip)).toBe("With notes");
    expect(check.classes).toContain("gp-hidden");
    click(root, chip);
    expect(chip.attrs["aria-pressed"]).toBe("true");
    expect(check.classes).not.toContain("gp-hidden");
    click(root, chip);
    expect(check.classes).toContain("gp-hidden");
  });

  it("marks a met day's meter", async () => {
    const f = fake();
    f.host.goalSetting = () => 30;
    const { root } = mount(f);
    await flush();
    expect(one(root, "gp-review-summary-text").text).toBe(
      "40m focused · goal 30m met · 2 sessions · 1 note"
    );
    const wrap = one(root, "gp-review-meter-wrap");
    expect(wrap.classes).toContain("is-met");
    expect(wrap.style.props["--gp-review-progress"]).toBe("1");
  });

  it("keeps the date bar, the calendar and the summary in one pinned block", async () => {
    const { root } = mount(fake());
    await flush();
    const top = one(root, "gp-review-top");
    expect(top.parent).toBe(root);
    expect(top.children.map((c) => c.classes[0])).toEqual([
      "gp-review-bar",
      "gp-review-popover",
      "gp-review-summary-row",
    ]);
    // The rows' frame and the footer follow it.
    expect(root.children.map((c) => c.classes[0])).toEqual([
      "gp-review-top",
      "gp-review-frame",
      "gp-review-footer",
    ]);
  });

  it("holds room for the calendar while it shows, and gives it back once it is hidden", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    expect(root.classes).not.toContain("is-calendar-open");
    click(root, one(root, "gp-review-date"));
    expect(root.classes).toContain("is-calendar-open");
    click(root, one(root, "gp-review-date"));
    await flush();
    expect(one(root, "gp-review-popover").classes).toContain("gp-hidden");
    expect(root.classes).not.toContain("is-calendar-open");
  });
});

describe("the polish's styles (0.7.3)", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//gu,
    ""
  );
  /** The body of the rule whose selector list is exactly `sel` (whitespace aside). */
  const body = (sel: string, within = css): string => {
    const want = sel.replace(/\s+/gu, " ").trim();
    for (const m of within.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
      if (m[1].replace(/\s+/gu, " ").trim() === want) return m[2];
    }
    throw new Error(`no rule ${sel}`);
  };
  /** Every `@media <query>` block's text, joined: rules inside media blocks only. */
  const media = (query: string): string => {
    const blocks: string[] = [];
    for (
      let at = css.indexOf(`@media ${query}`);
      at !== -1;
      at = css.indexOf(`@media ${query}`, at + 1)
    ) {
      let depth = 0;
      for (let i = css.indexOf("{", at); i < css.length; i++) {
        if (css[i] === "{") depth++;
        if (css[i] === "}" && --depth === 0) {
          blocks.push(css.slice(css.indexOf("{", at) + 1, i));
          break;
        }
      }
    }
    return blocks.join("\n");
  };

  it("fades the quiet controls, and shows them on hover, focus, editing, an open menu and touch", () => {
    expect(body(".gp-review .gp-review-row .gp-review-quiet")).toMatch(/opacity:\s*0;/u);
    expect(
      body(`.gp-review .gp-review-row:hover .gp-review-quiet,
        .gp-review .gp-review-row:focus-within .gp-review-quiet,
        .gp-review .gp-review-row.is-editing .gp-review-quiet,
        .gp-review .gp-review-row.is-menu-open .gp-review-quiet`)
    ).toMatch(/opacity:\s*1;/u);
    expect(
      body(`body.is-mobile .gp-review .gp-review-row .gp-review-quiet,
        body.is-tablet .gp-review .gp-review-row .gp-review-quiet`)
    ).toMatch(/opacity:\s*1;/u);
    expect(
      body(".gp-review .gp-review-list .gp-review-row .gp-review-quiet", media("(hover: none)"))
    ).toMatch(/opacity:\s*1;/u);
    // Never display or visibility: they keep their place and the tab order.
    expect(body(".gp-review .gp-review-row .gp-review-quiet")).not.toMatch(/display|visibility/u);
    // The fade stops under reduced motion, by the same selector.
    expect(
      body(".gp-review .gp-review-row .gp-review-quiet", media("(prefers-reduced-motion: reduce)"))
    ).toMatch(/transition:\s*none/u);
  });

  it("pins the top block and the footer on the dialog's own ground", () => {
    for (const sel of [".gp-review-top", ".gp-review-footer"]) {
      expect(body(sel)).toMatch(/position:\s*sticky;/u);
      expect(body(sel)).toMatch(/background-color:\s*var\(--modal-background\);/u);
    }
    // To the scroller's very edge, over its 16px padding, not inside it.
    const edge = /:\s*calc\(-1 \* var\(--size-4-4, var\(--gp-space-7\)\)\);/u.source;
    expect(body(".gp-review-top")).toMatch(new RegExp(`(?:^|\\s)top${edge}`, "u"));
    expect(body(".gp-review-footer")).toMatch(new RegExp(`(?:^|\\s)bottom${edge}`, "u"));
    expect(body(".gp-review-footer")).toMatch(/padding-bottom:\s*var\(--size-4-4/u);
    expect(body(".gp-review.is-calendar-open .gp-review-frame")).toMatch(/min-height:\s*280px/u);
  });

  it("colours the meter as the rings, and the editor has no frame of its own", () => {
    expect(body(".gp-review-meter::-webkit-progress-value")).toMatch(/var\(--gp-review-ring-ink/u);
    expect(css).toMatch(
      /\.gp-review-cal-mini-bar,\s*\.gp-review-meter-wrap\s*\{\s*--gp-review-ring-ink:/u
    );
    expect(body(".gp-note.gp-note-in-modal.gp-review-editor")).toMatch(/border:\s*none;/u);
    const face = body(".gp-note.gp-review-editor .gp-note-faces button.gp-note-face");
    expect(face).toMatch(/width:\s*32px;/u);
    expect(face).toMatch(/border-radius:\s*var\(--gp-radius-pill\);/u);
    expect(
      body('.gp-note.gp-review-editor .gp-note-faces button.gp-note-face[aria-pressed="true"]')
    ).toMatch(/var\(--interactive-accent\)/u);
    expect(
      body(`body.is-mobile .gp-note.gp-review-editor .gp-note-faces button.gp-note-face,
        body.is-tablet .gp-note.gp-review-editor .gp-note-faces button.gp-note-face`)
    ).toMatch(/width:\s*36px;/u);
  });
});

describe("motion", () => {
  it("moves nothing under reduced motion", async () => {
    const f = fake();
    f.reduce = true;
    const { root } = mount(f);
    await flush();
    click(root, all(root, "gp-review-step")[0]);
    await flush();
    click(root, one(root, "gp-review-date"));
    await flush();
    click(root, one(rows(root)[0], "gp-review-add-note"));
    await flush();
    expect(f.animations).toEqual([]);
  });

  it("staggers the rows in, slides the days and opens the calendar otherwise", async () => {
    const f = fake();
    f.reduce = false;
    const { root } = mount(f);
    await flush();
    expect(f.animations.filter((a) => a.el.classes.includes("gp-review-row"))).toHaveLength(2);
    f.animations.length = 0;
    click(root, all(root, "gp-review-step")[0]);
    await flush();
    // Previous day: the content slides right on its way out.
    const out = f.animations.find((a) => a.el.classes.includes("gp-review-list"));
    expect(JSON.stringify(out?.frames)).toContain("translateX(12px)");
    f.animations.length = 0;
    click(root, one(root, "gp-review-date"));
    expect(f.animations.some((a) => a.el.classes.includes("gp-review-popover"))).toBe(true);
  });
});

describe("the dialog", () => {
  it("wears its class and title, joins the open dialogs and leaves them on close", () => {
    const f = fake();
    const dialogs = new Set<{ close(): void }>();
    let closed = 0;
    const modal = new ReviewSessionsModal(
      f.host.app,
      f.host,
      "2026-10-01",
      dialogs,
      () => closed++
    );
    modal.open();
    expect(Modal.opened).toBe(modal);
    expect((modal.modalEl as unknown as StubEl).classes).toContain("gp-review-modal");
    expect((modal.titleEl as unknown as StubEl).text).toBe(REVIEW_TITLE);
    expect(dialogs.has(modal)).toBe(true);
    expect(modal.shownDate).toBe("2026-10-01");
    modal.close();
    expect(dialogs.size).toBe(0);
    expect(closed).toBe(1);
    expect(modal.shownDate).toBeNull();
  });
});

describe("review round 1 (0.7.3)", () => {
  /** Moves that wait: each is finished by hand, and a cancelled one rejects. */
  function holdMoves(f: Fake) {
    const moves: { el: StubEl; finish: () => void; cancelled: boolean }[] = [];
    f.reduce = false;
    f.host.motion.animate = (el) => {
      let resolve: (v: unknown) => void = () => undefined;
      let reject: (e: unknown) => void = () => undefined;
      const finished = new Promise((rs, rj) => ((resolve = rs), (reject = rj)));
      finished.catch(() => undefined);
      const move = {
        el: el as unknown as StubEl,
        finish: () => resolve(undefined),
        cancelled: false,
      };
      moves.push(move);
      return {
        finished,
        cancel: () => {
          move.cancelled = true;
          reject(new Error("cancelled"));
        },
      };
    };
    return moves;
  }

  it("draws the row again when a closing editor's fold is overtaken by the next editor", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    holdMoves(f);
    click(root, one(rows(root)[1], "gp-review-add-note"));
    click(root, one(root, "gp-review-cancel"));
    // The fold is still running: another row's pencil opens the next editor.
    click(root, one(rows(root)[0], "gp-review-edit-note"));
    await flush();
    expect(all(root, "gp-review-editor")).toHaveLength(1);
    expect(one(rows(root)[1], "gp-review-add-note")).toBeDefined();
    // The new editor keeps the focus.
    expect(stubFocus.el).toBe(one(rows(root)[0], "gp-note-text"));
  });

  it("closes an editor as written before Delete, so none is left on a line that has gone", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-add-note"));
    click(root, one(rows(root)[1], "gp-review-more"));
    f.files["2026-10-02"] = `${OCT_02.split("\n")[0]}\n`;
    Menu.last?.items[1].click?.();
    await flush();
    expect(f.deleted).toHaveLength(1);
    expect(all(root, "gp-review-editor")).toHaveLength(0);
    expect(rows(root)).toHaveLength(1);
    expect(stubFocus.el?.classes).toContain("gp-review-more");
  });

  it("closes an editor as written before Edit times", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-add-note"));
    click(root, one(rows(root)[1], "gp-review-more"));
    Menu.last?.items[0].click?.();
    await flush();
    expect(f.edited).toHaveLength(1);
    expect(all(root, "gp-review-editor")).toHaveLength(0);
  });

  it("refuses Delete, Edit times and the With notes chip while the editor holds unsaved words", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-add-note"));
    type(root, one(root, "gp-note-text"), "half a thought");
    for (const item of [1, 0]) {
      click(root, one(rows(root)[0], "gp-review-more"));
      Menu.last?.items[item].click?.();
      await flush();
    }
    expect(f.deleted).toHaveLength(0);
    expect(f.edited).toHaveLength(0);
    const chip = one(root, "gp-review-chip");
    click(root, chip);
    await flush();
    expect(chip.attrs["aria-pressed"]).not.toBe("true");
    expect(rows(root)).toHaveLength(2);
    expect(one(root, "gp-note-text").value).toBe("half a thought");
    expect(one(root, "gp-review-editor-message").text).toBe(NOT_SAVED_TEXT);
  });

  it("keeps the editing row's ⋯ working after the day is read again", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-add-note"));
    f.watching?.(["2026-10-02"]);
    f.timers.at(-1)?.();
    await flush();
    Menu.last = null;
    click(root, one(rows(root)[1], "gp-review-more"));
    expect(Menu.last).not.toBeNull();
  });

  it("keeps a day switch when the day being left is touched while it reads", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    const held = new Map<string, (content: string | null) => void>();
    f.held = held;
    click(root, all(root, "gp-review-step")[0]);
    f.watching?.(["2026-10-02"]);
    f.timers.at(-1)?.();
    for (const [date, resolve] of held) resolve(f.files[date] ?? null);
    await flush();
    for (const [date, resolve] of held) resolve(f.files[date] ?? null);
    await flush();
    expect(label(root)).toBe("Thu, Oct 1, 2026");
  });

  it("does not cache a calendar mark read while its file changed", async () => {
    const f = fake();
    const held = new Map<string, (c: string | null) => void>();
    f.host.readCached = (date) => {
      f.cachedReads.push(date);
      return new Promise((resolve) => held.set(date, resolve));
    };
    const { root } = mount(f);
    await flush();
    click(root, one(root, "gp-review-date"));
    await flush();
    const first = [...held.keys()][0];
    // The file changes while its mark is read: the read answers the old text.
    const old = f.files[first];
    f.files[first] = `${old}${line(first, "13:00", "sz00000009")}\n`;
    f.watching?.([first]);
    held.get(first)?.(old);
    await flush();
    for (const [date, resolve] of held) if (date !== first) resolve(f.files[date]);
    await flush();
    f.timers.at(-1)?.();
    await flush();
    // Read again once things settled, not kept from the read that raced.
    expect(f.cachedReads.filter((d) => d === first)).toHaveLength(2);
  });

  it("hides a deleted row once it has folded, until the day is read again", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    const moves = holdMoves(f);
    const row = rows(root)[0];
    f.held = new Map();
    click(root, one(row, "gp-review-more"));
    Menu.last?.items[1].click?.();
    await flush();
    moves.at(-1)?.finish();
    await flush();
    expect(row.classes).toContain("gp-hidden");
  });

  it("refuses a note past the limit with a message, and writes nothing", async () => {
    const f = fake();
    const { root, body } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-add-note"));
    type(root, one(root, "gp-note-text"), "x".repeat(501));
    click(root, one(root, "gp-note-save"));
    await flush();
    expect(f.saved).toHaveLength(0);
    expect(one(root, "gp-review-editor-message").text).toBe(FORM_NOTE_LONG_MESSAGE);
    expect(one(root, "gp-note-text").value).toHaveLength(501);
    expect(body.statusText).not.toBe(NOTE_SAVED_STATUS);
  });
  it("closes the calendar when Tab takes the focus out of it, not when a cell is redrawn", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(root, "gp-review-date"));
    await flush();
    const popover = one(root, "gp-review-popover");
    const out = (relatedTarget: StubEl | null) => {
      for (const listener of root.listeners.focusout ?? []) {
        listener({ target: one(popover, "gp-review-cal-month"), relatedTarget } as never);
      }
    };
    // Redrawn under the focus, or to a cell inside it: it stays open.
    out(null);
    out(all(popover, "gp-review-cal-day").find((d) => d.tag === "button") ?? null);
    expect(one(root, "gp-review-date").attrs["aria-expanded"]).toBe("true");
    // On to the chip under it: it closes, and leaves the focus where it went.
    out(one(root, "gp-review-chip"));
    await flush();
    expect(one(root, "gp-review-date").attrs["aria-expanded"]).toBe("false");
  });
});

describe("review round 1's styles (0.7.3)", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//gu,
    ""
  );
  const rule = (sel: string): string => {
    const want = sel.replace(/\s+/gu, " ").trim();
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
      if (m[1].replace(/\s+/gu, " ").trim() === want) return m[2];
    }
    throw new Error(`no rule ${sel}`);
  };

  it("scrolls a keyboard focus clear of the sticky blocks, on both scrollers", () => {
    const body = rule(".modal.gp-review-modal, .modal.gp-review-modal > .modal-content");
    expect(body).toMatch(/scroll-padding-top:/u);
    expect(body).toMatch(/scroll-padding-bottom:/u);
  });

  it("holds Fix, Today and the year pills to the 36px touch floor", () => {
    const sel = [
      "gp-review-warning button.gp-review-fix",
      "gp-review-cal-footer button.gp-review-cal-today",
      "gp-review-cal-years button.gp-review-cal-year",
    ]
      .flatMap((b) => [`body.is-mobile .gp-review .${b}`, `body.is-tablet .gp-review .${b}`])
      .join(", ");
    expect(rule(sel)).toMatch(/min-height: 36px;/u);
  });
});

describe("review round 2 (0.7.3)", () => {
  /** Moves that wait, with their frames: each finished by hand, a cancelled one rejects. */
  function holdMoves(f: Fake) {
    const moves: { el: StubEl; frames: Keyframe[]; finish: () => void; cancelled: boolean }[] = [];
    f.reduce = false;
    f.host.motion.animate = (el, frames) => {
      let resolve: (v: unknown) => void = () => undefined;
      let reject: (e: unknown) => void = () => undefined;
      const finished = new Promise((rs, rj) => ((resolve = rs), (reject = rj)));
      finished.catch(() => undefined);
      const move = {
        el: el as unknown as StubEl,
        frames,
        finish: () => resolve(undefined),
        cancelled: false,
      };
      moves.push(move);
      return {
        finished,
        cancel: () => {
          move.cancelled = true;
          reject(new Error("cancelled"));
        },
      };
    };
    return moves;
  }
  const finishAll = (moves: { finish: () => void; cancelled: boolean }[]) => {
    for (const m of moves) if (!m.cancelled) m.finish();
  };
  const attached = (el: StubEl, root: StubEl): boolean => {
    for (let n: StubEl | null = el; n !== null; n = n.parent) if (n === root) return true;
    return false;
  };

  it("leaves the focus in an editor opened while a save folds", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    const moves = holdMoves(f);
    click(root, one(rows(root)[1], "gp-review-add-note"));
    type(root, one(root, "gp-note-text"), "new words");
    click(root, one(root, "gp-note-save"));
    await flush();
    click(root, one(rows(root)[0], "gp-review-edit-note"));
    const textarea = one(rows(root)[0], "gp-note-text");
    finishAll(moves);
    await flush();
    await flush();
    expect(all(root, "gp-review-editor")).toHaveLength(1);
    expect(stubFocus.el).toBe(textarea);
  });

  it("folds the row on screen when Delete comes from the editing row after its line moved", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-add-note"));
    f.files["2026-10-02"] = `${line("2026-10-02", "08:00", "sa00000009")}\n${OCT_02}`;
    f.watching?.(["2026-10-02"]);
    f.timers.at(-1)?.();
    await flush();
    expect(rows(root)).toHaveLength(3);
    const moves = holdMoves(f);
    click(root, one(rows(root)[2], "gp-review-more"));
    f.held = new Map();
    Menu.last?.items[1].click?.();
    await flush();
    const fold = moves.find((m) => m.frames.some((fr) => fr.height === "0px"));
    expect(f.deleted).toHaveLength(1);
    expect(fold).toBeDefined();
    expect(attached(fold?.el as StubEl, root)).toBe(true);
    fold?.finish();
    await flush();
    expect(fold?.el.classes).toContain("gp-hidden");
  });

  it("leaves a calendar opened while a Cancel folds open, with its focus", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    const moves = holdMoves(f);
    click(root, one(rows(root)[1], "gp-review-add-note"));
    click(root, one(root, "gp-review-cancel"));
    click(root, one(root, "gp-review-date"));
    await flush();
    const popover = one(root, "gp-review-popover");
    const inCal = stubFocus.el;
    expect(inCal !== null && popover.contains(inCal)).toBe(true);
    finishAll(moves);
    await flush();
    expect(stubFocus.el).toBe(inCal);
    expect(one(root, "gp-review-date").attrs["aria-expanded"]).toBe("true");
  });

  it("keeps a change to the day being switched to that lands during the slide-out", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    const moves = holdMoves(f);
    click(root, all(root, "gp-review-step")[0]);
    await flush();
    f.files["2026-10-01"] = `${OCT_01}${line("2026-10-01", "10:00", "sb00000002")}\n`;
    f.watching?.(["2026-10-01"]);
    f.timers.at(-1)?.();
    await flush();
    finishAll(moves);
    await flush();
    finishAll(moves);
    await flush();
    expect(label(root)).toBe("Thu, Oct 1, 2026");
    expect(rows(root)).toHaveLength(2);
  });

  it("takes the too-long message away once the note is short enough again", async () => {
    const f = fake();
    const { root } = mount(f);
    await flush();
    click(root, one(rows(root)[1], "gp-review-add-note"));
    const box = one(root, "gp-note-text");
    type(root, box, "x".repeat(501));
    click(root, one(root, "gp-note-save"));
    await flush();
    expect(text(one(root, "gp-review-editor"))).toContain(FORM_NOTE_LONG_MESSAGE);
    type(root, box, "x".repeat(400));
    expect(text(one(root, "gp-review-editor"))).not.toContain(FORM_NOTE_LONG_MESSAGE);
  });
});
