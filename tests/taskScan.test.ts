import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import moment from "moment";
import type { App } from "obsidian";
import {
  findLoggedTask,
  loadTasks,
  taskDoneDate,
  groupTasksByDate,
  scanAllPomodoroMarkersInVault,
  removeAllPomodoroMarkersInVault,
  scanMisplacedPomodoroMarkersInVault,
  repairPomodoroMarkersInVault,
  removeMisplacedPomodoroMarkersInVault,
} from "../taskLoader";
import type { TaskScope } from "../taskScope";
import { fakeVault } from "./fakeVault";

/**
 * BASELINE LOCKS for loadTasks / groupTasksByDate.
 *
 * Both shipped from 0.1.0 with zero tests, and 0.6.4 rewrites their scoping
 * (folder / current note / open notes) and their date rule (undated tasks are
 * admitted in the note scopes). Every assertion in the two `describe`s marked
 * "pre-0.6.4 behaviour" describes what the folder scope did BEFORE that work,
 * and folder-scope behaviour must stay byte-identical: an upgrading user's
 * picker has to look exactly as it did.
 *
 * The real `moment` 2.29.4 is used rather than a stub — it is the version
 * Obsidian bundles, it is already in the tree as a dependency of the `obsidian`
 * typings package, and loadTasks leans on `add`/`endOf`/`isSameOrBefore` while
 * groupTasksByDate leans on `startOf`/`isBefore`/`isSame`/`format`. A stub
 * faithful enough to exercise those is just moment with more places to be
 * wrong.
 */

const NOW = new Date("2026-09-05T10:00:00");

beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  (globalThis as unknown as { moment: unknown }).moment = moment;
});

afterAll(() => {
  vi.useRealTimers();
  delete (globalThis as unknown as { moment?: unknown }).moment;
});

/** The pre-0.6.4 scope: one folder, or the whole vault when the path is "". */
const folder = (tasksPath: string): TaskScope => ({ kind: "folder", tasksPath });

/** Build an App stub whose vault serves the given path → content map. */
function fakeApp(files: Record<string, string>): App {
  return { vault: fakeVault(files) } as unknown as App;
}

describe("loadTasks — pre-0.6.4 behaviour (folder scope)", () => {
  it("returns only OPEN tasks; completed ones are skipped", async () => {
    const app = fakeApp({
      "notes/a.md": ["- [ ] Open task ⏳ 2026-09-05", "- [x] Done task ⏳ 2026-09-05"].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: folder("") });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Open task"]);
  });

  it("skips a task with neither a scheduled nor a due date", async () => {
    const app = fakeApp({
      "notes/a.md": ["- [ ] Undated task", "- [ ] Dated task 📅 2026-09-05"].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: folder("") });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Dated task"]);
  });

  it("prefers the scheduled date over the due date for sorting/grouping", async () => {
    const app = fakeApp({
      "notes/a.md": "- [ ] Both dates ⏳ 2026-09-06 📅 2026-09-07",
    });

    const [task] = await loadTasks(app, { scope: folder("") });

    expect(task.scheduled).toBe("2026-09-06");
    expect(task.due).toBe("2026-09-07");
    expect(task.effectiveDateStr).toBe("2026-09-06");
  });

  it("applies the lookahead window, but never hides an overdue task", async () => {
    const app = fakeApp({
      "notes/a.md": [
        "- [ ] Long overdue 📅 2020-01-01",
        "- [ ] Inside window 📅 2026-09-07",
        "- [ ] Beyond window 📅 2026-09-30",
      ].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: folder(""), limitDays: 3 });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Long overdue", "Inside window"]);
  });

  it("defaults the lookahead window to 3 days", async () => {
    const app = fakeApp({
      "notes/a.md": ["- [ ] Day three 📅 2026-09-08", "- [ ] Day four 📅 2026-09-09"].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: folder("") });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Day three"]);
  });

  it("includes a task dated later today (the window ends at end-of-day)", async () => {
    const app = fakeApp({ "notes/a.md": "- [ ] Today 📅 2026-09-05" });

    const tasks = await loadTasks(app, { scope: folder(""), limitDays: 0 });

    expect(tasks).toHaveLength(1);
  });

  it("scopes to the tasks folder and ignores non-markdown files", async () => {
    const app = fakeApp({
      "projects/a.md": "- [ ] Inside 📅 2026-09-05",
      "other/b.md": "- [ ] Outside 📅 2026-09-05",
      "projects/c.txt": "- [ ] Not markdown 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, { scope: folder("projects") });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Inside"]);
  });

  it("scans the whole vault when the tasks path is empty", async () => {
    const app = fakeApp({
      "projects/a.md": "- [ ] One 📅 2026-09-05",
      "other/b.md": "- [ ] Two 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, { scope: folder("") });

    expect(tasks).toHaveLength(2);
  });

  it("sorts by effective date, then by path", async () => {
    const app = fakeApp({
      "z.md": "- [ ] Later note, same day 📅 2026-09-06",
      "a.md": [
        "- [ ] Earlier note, same day 📅 2026-09-06",
        "- [ ] Earlier day 📅 2026-09-05",
      ].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: folder("") });

    expect(tasks.map((t) => t.cleanText)).toEqual([
      "Earlier day",
      "Earlier note, same day",
      "Later note, same day",
    ]);
  });

  it("carries the file path, the Tasks id, and both text forms", async () => {
    const app = fakeApp({
      "projects/a.md": "- [ ] Write docs ⏫ #work ⏳ 2026-09-05 🆔 abc123",
    });

    const [task] = await loadTasks(app, { scope: folder("") });

    expect(task.path).toBe("projects/a.md");
    expect(task.taskId).toBe("abc123");
    expect(task.status).toBe("todo");
    // The two forms strip DIFFERENT things and both matter. cleanText drops
    // the priority but keeps tags — it is the identity a linked task is matched
    // by, so it has to equal what TimerEngine derives from the same line.
    // displayText is the opposite: tags out, priority icon kept and moved to
    // the end, because that is what the picker shows.
    expect(task.cleanText).toBe("Write docs #work");
    expect(task.displayText).toBe("Write docs ⏫");
  });

  it("falls back to 'Untitled Task' when the description is only metadata", async () => {
    const app = fakeApp({ "a.md": "- [ ] ⏳ 2026-09-05" });

    const [task] = await loadTasks(app, { scope: folder("") });

    expect(task.cleanText).toBe("Untitled Task");
    expect(task.displayText).toBe("Untitled Task");
  });

  it("reads tasks on every bullet form Obsidian allows (0.5.5)", async () => {
    const app = fakeApp({
      "a.md": [
        "- [ ] Dash 📅 2026-09-05",
        "* [ ] Star 📅 2026-09-05",
        "+ [ ] Plus 📅 2026-09-05",
        "1. [ ] Numbered dot 📅 2026-09-05",
        "2) [ ] Numbered paren 📅 2026-09-05",
        "  - [ ] Indented 📅 2026-09-05",
      ].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: folder("") });

    expect(tasks).toHaveLength(6);
  });
});

describe("groupTasksByDate — pre-0.6.4 behaviour", () => {
  const item = (cleanText: string, effectiveDateStr: string) => ({
    text: cleanText,
    cleanText,
    displayText: cleanText,
    status: "todo",
    path: "a.md",
    scheduled: effectiveDateStr,
    due: null,
    effectiveDateStr,
  });

  it("labels past, today and tomorrow in words and later days by weekday", () => {
    const groups = groupTasksByDate([
      item("Old", "2026-09-01"),
      item("Now", "2026-09-05"),
      item("Next", "2026-09-06"),
      item("Later", "2026-09-09"),
    ]);

    expect(groups.map((g) => g.label)).toEqual([
      "Overdue",
      "Today",
      "Tomorrow",
      "Wednesday, Sep 9",
    ]);
  });

  it("collects consecutive same-label tasks into one group", () => {
    const groups = groupTasksByDate([
      item("A", "2026-09-01"),
      item("B", "2026-09-02"),
      item("C", "2026-09-05"),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].items.map((t) => t.cleanText)).toEqual(["A", "B"]);
    expect(groups[1].items.map((t) => t.cleanText)).toEqual(["C"]);
  });

  it("returns no groups for no tasks", () => {
    expect(groupTasksByDate([])).toEqual([]);
  });
});

/** The 0.6.4 note scope: an explicit list of files, whatever folder they sit in. */
const notes = (...paths: string[]): TaskScope => ({ kind: "notes", paths });

describe("loadTasks — the note scopes (0.6.4)", () => {
  it("reads exactly the listed notes, wherever they live", async () => {
    const app = fakeApp({
      "inbox/a.md": "- [ ] From A 📅 2026-09-05",
      "archive/deep/b.md": "- [ ] From B 📅 2026-09-05",
      "c.md": "- [ ] From C 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, { scope: notes("inbox/a.md", "archive/deep/b.md") });

    // Path order within the date group, not the order the scope listed them —
    // the pre-0.6.4 sort, unchanged.
    expect(tasks.map((t) => t.cleanText)).toEqual(["From B", "From A"]);
  });

  it("returns nothing for an empty note scope", async () => {
    // "Current note" with no note open. The picker distinguishes this from an
    // empty note in its own copy; the loader just has nothing to read.
    const app = fakeApp({ "a.md": "- [ ] Something 📅 2026-09-05" });

    expect(await loadTasks(app, { scope: notes() })).toEqual([]);
  });

  it("admits undated tasks when asked, with a null effective date", async () => {
    const app = fakeApp({
      "a.md": ["- [ ] Undated", "- [ ] Dated 📅 2026-09-05"].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: notes("a.md"), includeUndated: true });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Dated", "Undated"]);
    expect(tasks[1].effectiveDateStr).toBeNull();
    expect(tasks[1].scheduled).toBeNull();
    expect(tasks[1].due).toBeNull();
  });

  it("still hides undated tasks when NOT asked", async () => {
    // includeUndated is what the two note scopes pass; the folder scope does
    // not, and one flag governs both so they cannot drift apart.
    const app = fakeApp({ "a.md": "- [ ] Undated" });

    expect(await loadTasks(app, { scope: notes("a.md") })).toEqual([]);
  });

  it("sorts undated tasks after every dated one, as one block", async () => {
    // groupTasksByDate closes the list with a single trailing "No date" group
    // and has no special case for it — this ordering is what makes that work.
    const app = fakeApp({
      "b.md": ["- [ ] Undated B", "- [ ] Late 📅 2026-09-30"].join("\n"),
      "a.md": ["- [ ] Undated A", "- [ ] Early 📅 2026-09-05"].join("\n"),
    });

    const tasks = await loadTasks(app, {
      scope: notes("a.md", "b.md"),
      includeUndated: true,
      limitDays: 90,
    });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Early", "Late", "Undated A", "Undated B"]);
  });

  it("applies the lookahead window to the dated tasks it does admit", async () => {
    const app = fakeApp({
      "a.md": ["- [ ] Undated", "- [ ] Far off 📅 2026-12-01"].join("\n"),
    });

    const tasks = await loadTasks(app, {
      scope: notes("a.md"),
      includeUndated: true,
      limitDays: 3,
    });

    expect(tasks.map((t) => t.cleanText)).toEqual(["Undated"]);
  });
});

describe("loadTasks — the pinned (linked) task", () => {
  const pinned = { path: "elsewhere/linked.md", lineText: "The linked task 📅 2026-09-05" };

  it("reads the linked task's own note even when the scope excludes it", async () => {
    const app = fakeApp({
      "a.md": "- [ ] In scope 📅 2026-09-05",
      "elsewhere/linked.md": "- [ ] The linked task 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, { scope: notes("a.md"), pin: pinned });

    expect(tasks.map((t) => t.cleanText).sort()).toEqual(["In scope", "The linked task"]);
    expect(tasks.find((t) => t.cleanText === "The linked task")?.pinned).toBe(true);
    expect(tasks.find((t) => t.cleanText === "In scope")?.pinned).toBe(false);
  });

  it("takes ONLY the linked line from an out-of-scope note", async () => {
    // Otherwise choosing "Current note" would quietly drag in every other task
    // from wherever the linked one happens to live.
    const app = fakeApp({
      "a.md": "- [ ] In scope 📅 2026-09-05",
      "elsewhere/linked.md": [
        "- [ ] The linked task 📅 2026-09-05",
        "- [ ] Its neighbour 📅 2026-09-05",
      ].join("\n"),
    });

    const tasks = await loadTasks(app, { scope: notes("a.md"), pin: pinned });

    expect(tasks.map((t) => t.cleanText).sort()).toEqual(["In scope", "The linked task"]);
  });

  it("shows the linked task past the lookahead window, and undated", async () => {
    const app = fakeApp({
      "elsewhere/linked.md": "- [ ] The linked task 📅 2027-12-31",
    });
    const undatedApp = fakeApp({ "elsewhere/linked.md": "- [ ] The linked task" });

    const dated = await loadTasks(app, { scope: notes(), pin: pinned, limitDays: 3 });
    const undated = await loadTasks(undatedApp, { scope: notes(), pin: pinned, limitDays: 3 });

    expect(dated.map((t) => t.pinned)).toEqual([true]);
    expect(undated.map((t) => t.pinned)).toEqual([true]);
    expect(undated[0].effectiveDateStr).toBeNull();
  });

  it("does NOT mark it pinned when the scope shows it anyway", async () => {
    // Pinned means "here because it is linked". A task the scope already
    // includes must stay in its date group, or the picker lists it twice.
    const app = fakeApp({
      "elsewhere/linked.md": "- [ ] The linked task 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, { scope: notes("elsewhere/linked.md"), pin: pinned });

    expect(tasks).toHaveLength(1);
    expect(tasks[0].pinned).toBe(false);
  });

  it("matches on path AND text, so a same-named task elsewhere is not it", async () => {
    const app = fakeApp({
      "a.md": "- [ ] The linked task 📅 2026-09-05",
      "elsewhere/linked.md": "- [ ] Something else 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, { scope: notes("a.md"), pin: pinned });

    expect(tasks.map((t) => t.cleanText)).toEqual(["The linked task"]);
    expect(tasks[0].pinned).toBe(false);
    expect(tasks[0].path).toBe("a.md");
  });

  it("copes with a linked task whose line is gone", async () => {
    const app = fakeApp({ "elsewhere/linked.md": "- [ ] Not it 📅 2026-09-05" });

    expect(await loadTasks(app, { scope: notes(), pin: pinned })).toEqual([]);
  });

  it("copes with a linked task whose note is gone", async () => {
    const app = fakeApp({ "a.md": "- [ ] In scope 📅 2026-09-05" });

    const tasks = await loadTasks(app, { scope: notes("a.md"), pin: pinned });

    expect(tasks.map((t) => t.cleanText)).toEqual(["In scope"]);
  });

  it("never resurrects a COMPLETED linked task", async () => {
    // The maintainer's rule on issue #4 is "keep it selected unless it is
    // marked as finished". TimerEngine unlinks on completion; the pin must not
    // undo that by lifting a ticked line back into the list.
    const app = fakeApp({ "elsewhere/linked.md": "- [x] The linked task 📅 2026-09-05" });

    expect(await loadTasks(app, { scope: notes(), pin: pinned })).toEqual([]);
  });

  it("pins in the folder scope too", async () => {
    const app = fakeApp({
      "projects/a.md": "- [ ] In folder 📅 2026-09-05",
      "elsewhere/linked.md": "- [ ] The linked task 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, {
      scope: { kind: "folder", tasksPath: "projects" },
      pin: pinned,
    });

    expect(tasks.map((t) => t.cleanText).sort()).toEqual(["In folder", "The linked task"]);
    expect(tasks.find((t) => t.cleanText === "The linked task")?.pinned).toBe(true);
  });

  it("pins a task with a 🆔 by its ID, never another whose text differs only by fields", async () => {
    const app = fakeApp({
      "a.md": "- [ ] In scope 📅 2026-09-05",
      "elsewhere/prs.md": "- [ ] Review PR ⛔ w1 🆔 r1\n- [ ] Review PR ⛔ w2 🆔 r2",
    });

    const tasks = await loadTasks(app, {
      scope: notes("a.md"),
      pin: { path: "elsewhere/prs.md", lineText: "Review PR ⛔ w1 🆔 r1", taskId: "r1" },
    });

    expect(tasks.filter((t) => t.pinned).map((t) => t.taskId)).toEqual(["r1"]);
  });

  it("still pins the linked line after a count the timer has not seen", async () => {
    const app = fakeApp({
      "a.md": "- [ ] In scope 📅 2026-09-05",
      "elsewhere/linked.md": "- [ ] The linked task 🍅 2 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, { scope: notes("a.md"), pin: pinned });

    expect(tasks.find((t) => t.pinned)?.cleanText).toBe("The linked task 🍅 2");
  });

  it("still finds the linked line after the Tasks plugin rewrote it", async () => {
    // Linked as "- [ ] The linked task 📅 2026-09-05 #work ⛔ abc". Tasks then
    // moved the tag and the ⛔ in front of the date when it rewrote the line.
    const app = fakeApp({
      "a.md": "- [ ] In scope 📅 2026-09-05",
      "elsewhere/linked.md": "- [ ] The linked task #work ⛔ abc 📅 2026-09-05",
    });

    const tasks = await loadTasks(app, {
      scope: notes("a.md"),
      pin: { path: "elsewhere/linked.md", lineText: "The linked task 📅 2026-09-05 #work ⛔ abc" },
    });

    expect(tasks.map((t) => [t.cleanText, t.pinned])).toContainEqual([
      "The linked task #work ⛔ abc",
      true,
    ]);
  });
});

describe("groupTasksByDate — undated and pinned (0.6.4)", () => {
  const item = (cleanText: string, effectiveDateStr: string | null, pinned = false) => ({
    text: cleanText,
    cleanText,
    displayText: cleanText,
    status: "todo",
    path: "a.md",
    scheduled: effectiveDateStr,
    due: null,
    effectiveDateStr,
    pinned,
  });

  it("closes the list with a single 'No date' group", () => {
    const groups = groupTasksByDate([
      item("Dated", "2026-09-05"),
      item("Loose one", null),
      item("Loose two", null),
    ]);

    expect(groups.map((g) => g.label)).toEqual(["Today", "No date"]);
    expect(groups[1].items.map((t) => t.cleanText)).toEqual(["Loose one", "Loose two"]);
  });

  it("does NOT file undated tasks under Today", () => {
    // moment(undefined) is *now*, so a missing date read through the date
    // branch would land every one of these in whatever today is.
    const groups = groupTasksByDate([item("Loose", null)]);

    expect(groups.map((g) => g.label)).toEqual(["No date"]);
  });

  it("puts a pinned task first, under its own heading", () => {
    const groups = groupTasksByDate([
      item("Linked", "2020-01-01", true),
      item("Normal", "2026-09-05"),
    ]);

    expect(groups.map((g) => g.label)).toEqual(["Linked task", "Today"]);
    expect(groups[0].items.map((t) => t.cleanText)).toEqual(["Linked"]);
  });

  it("never also lists a pinned task in its date group", () => {
    const groups = groupTasksByDate([item("Linked", "2026-09-05", true)]);

    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("Linked task");
  });

  it("groups an undated pinned task the same way", () => {
    const groups = groupTasksByDate([item("Linked", null, true), item("Loose", null)]);

    expect(groups.map((g) => g.label)).toEqual(["Linked task", "No date"]);
  });
});

describe("marker maintenance reaches wherever the counter can write", () => {
  /**
   * Until 0.6.4 the tasks folder was the right scope for the 🍅 cleanup
   * actions, because the picker could only link a task inside it, so the
   * counter could only write inside it. The note scopes broke that: a task
   * linked from any note gets its marker written there. A folder-scoped sweep
   * could not see it, which would have made "Remove all" — documented as the
   * counter's full uninstall — silently partial.
   */
  const vault = (files: Record<string, string>) => {
    const written: Record<string, string> = {};
    const app = fakeApp(files);
    const v = (app as unknown as { vault: Record<string, unknown> }).vault;
    v.process = (file: { path: string }, fn: (data: string) => string) => {
      written[file.path] = fn(files[file.path]);
      return Promise.resolve(written[file.path]);
    };
    return { app, written };
  };

  const scattered = {
    "projects/inside.md": "- [ ] In the folder 🍅 2 📅 2026-09-05",
    "inbox/outside.md": "- [ ] Linked from a note 🍅 7 📅 2026-09-05",
    "deep/nested/also.md": "- [ ] Another 🍅 1",
  };

  it("counts markers in every note, not just one folder", async () => {
    const { app } = vault(scattered);

    const result = await scanAllPomodoroMarkersInVault(app);

    expect(result.filesAffected).toBe(3);
    expect(result.affected.map((f) => f.path).sort()).toEqual([
      "deep/nested/also.md",
      "inbox/outside.md",
      "projects/inside.md",
    ]);
  });

  it("removes them everywhere, so 'all' means all", async () => {
    const { app, written } = vault(scattered);

    await removeAllPomodoroMarkersInVault(app);

    expect(Object.keys(written).sort()).toEqual([
      "deep/nested/also.md",
      "inbox/outside.md",
      "projects/inside.md",
    ]);
    for (const content of Object.values(written)) {
      expect(content).not.toContain("🍅");
    }
  });

  it("reaches a note whose only marker is a time standing alone, while the time is on (0.7.4)", async () => {
    // The sweep skips a note with no 🍅 in it before reading its lines; with
    // the time on, a ⏱️ must get it read too. And with the time off, that
    // ⏱️ is the user's and no sweep may count it or take it.
    const only = { "inbox/time.md": "- [ ] Only a time ⏱️ 2h 📅 2026-09-05" };

    expect((await scanAllPomodoroMarkersInVault(vault(only).app, true)).markersAffected).toBe(1);
    expect((await scanAllPomodoroMarkersInVault(vault(only).app, false)).markersAffected).toBe(0);

    const on = vault(only);
    await removeAllPomodoroMarkersInVault(on.app, true);
    expect(on.written).toEqual({ "inbox/time.md": "- [ ] Only a time 📅 2026-09-05" });

    const off = vault(only);
    await removeAllPomodoroMarkersInVault(off.app, false);
    expect(off.written).toEqual({});
  });

  it("sweeps the whole vault through EVERY wrapper, not just the two 'all' ones", async () => {
    // Repair and Remove-misplaced are the write paths whose reach this widened,
    // and they had no whole-vault assertion at all — the two tests above drive
    // only scanAll/removeAll. A re-narrowing of the other three passed the
    // entire suite.
    const misplaced = {
      "projects/inside.md": "- [ ] In the folder 📅 2026-09-05 🍅 2",
      "inbox/outside.md": "- [ ] Linked from a note 📅 2026-09-05 🍅 7",
      "deep/nested/also.md": "- [ ] Another 🆔 abc 🍅 1",
    };

    for (const sweep of [
      scanMisplacedPomodoroMarkersInVault,
      repairPomodoroMarkersInVault,
      removeMisplacedPomodoroMarkersInVault,
    ]) {
      const { app } = vault(misplaced);
      const result = await sweep(app);
      expect(result.filesAffected, sweep.name).toBe(3);
      expect(result.affected.map((f) => f.path).sort(), sweep.name).toEqual([
        "deep/nested/also.md",
        "inbox/outside.md",
        "projects/inside.md",
      ]);
    }
  });

  it("still skips notes with no marker in them", async () => {
    const { app } = vault({ ...scattered, "notes/plain.md": "- [ ] Nothing here 📅 2026-09-05" });

    const result = await scanAllPomodoroMarkersInVault(app);

    expect(result.filesScanned).toBe(4);
    expect(result.filesAffected).toBe(3);
  });
});

describe("the marker sweep cannot be re-narrowed to a folder", () => {
  /**
   * This replaces an arity check that could not do its job. `Function.length`
   * counts only the parameters BEFORE the first defaulted one, so
   * `tasksPath = ""` — the exact shape someone would reach for, because it
   * keeps every existing call site compiling — was invisible to it. The full
   * pre-0.6.4 narrowing was restored as an experiment and the whole suite,
   * typecheck and lint stayed green.
   *
   * Read as source text, the route tests/settingTab.test.ts already uses for
   * things no unit test can observe.
   */
  const loader = readFileSync(resolve(__dirname, "..", "taskLoader.ts"), "utf8");
  const main = readFileSync(resolve(__dirname, "..", "main.ts"), "utf8");

  const bodyOf = (src: string, signature: string) => {
    const at = src.indexOf(signature);
    expect(at, `${signature} not found`).toBeGreaterThan(-1);
    return src.slice(at, src.indexOf("\n}", at));
  };

  it("does not scope the walker by folder, in any parameter shape", () => {
    const walker = bodyOf(loader, "async function processPomodoroMarkersInVault(");
    expect(walker).not.toContain("tasksPath");
    // No folder route may reappear inside the sweep: not the pre-0.6.8 filter
    // (gone from the source, and the likeliest thing to be pasted back), and
    // not the walk 0.6.8 gave the task scope and the logs, which is exported
    // and in use — so its mere presence in the file proves nothing.
    expect(walker).not.toContain("isPathInFolder");
    expect(walker).not.toContain("filesInFolder");
    expect(walker).not.toContain("recurseChildren");
  });

  it("gives every exported wrapper a signature with no room for a folder", () => {
    for (const name of [
      "scanMisplacedPomodoroMarkersInVault",
      "repairPomodoroMarkersInVault",
      "removeMisplacedPomodoroMarkersInVault",
      "scanAllPomodoroMarkersInVault",
      "removeAllPomodoroMarkersInVault",
    ]) {
      const at = loader.indexOf(`export function ${name}(`);
      expect(at, `${name} not found`).toBeGreaterThan(-1);
      // Whitespace-normalised: prettier wraps the longest of these five across
      // three lines, so matching the literal text passes or fails on formatting
      // rather than on the parameter list.
      const signature = loader.slice(at, loader.indexOf(")", at)).replace(/\s+/g, "");
      // Since 0.7.4 also `loneTime`, a boolean (the time setting unless the
      // caller says): whether a ⏱️ time standing alone is the plugin's to act
      // on. Still no room for a folder. The slice stops at the default's `)`.
      expect(signature, `${name} must take only the app and loneTime`).toBe(
        `exportfunction${name}(app:App,loneTime=timeMarkerOn(`
      );
    }
  });

  it("has no call site that hands one a path", () => {
    // main.ts is where the narrowing lived, so this is where it would return.
    // The one second argument is the time setting (0.7.4), a boolean.
    const calls = [...main.matchAll(/InVault\(([^)]*)\)/g)].map((call) =>
      call[1].replace(/\s+/g, "")
    );
    // Remove all reads it once, into `loneTime`, so the dialog's count and the
    // delete cannot differ.
    expect(calls).toHaveLength(7);
    for (const call of calls) {
      expect(["this.app,this.settings.pomodoroCountShowsTime", "this.app,loneTime"]).toContain(
        call
      );
    }
    expect(main).toContain("const loneTime = this.settings.pomodoroCountShowsTime;");
  });
});

describe("done tasks, for the session dialog only (0.7.3, doneBetween)", () => {
  const NOTE = [
    "- [ ] Open, in the window ⏳ 2026-09-05",
    "- [ ] Open, far ahead ⏳ 2026-12-01",
    "- [ ] Open, undated",
    "- [x] Done before the range ⏳ 2026-08-01 ✅ 2026-08-31",
    "- [x] Done on the first day ⏳ 2026-09-01 ✅ 2026-09-01",
    "- [X] Done on the last day, undated ✅ 2026-10-01",
    "- [x] Done after the range ⏳ 2026-09-01 ✅ 2026-10-02",
    "- [x] Done with no done date ⏳ 2026-09-01",
    "- [-] Cancelled ⏳ 2026-09-01 ❌ 2026-09-02",
    "- [x] Done mid-range, due far ahead 📅 2027-01-01 🆔 mid001 ✅ 2026-09-10",
  ].join("\n");
  const RANGE = { from: "2026-09-01", to: "2026-10-01" };

  it("lists none without the option: the timer panel's picker is as it was", async () => {
    const app = fakeApp({ "notes/a.md": NOTE, "notes/b.md": NOTE });
    const open = fakeApp({
      "notes/a.md": NOTE.split("\n").slice(0, 3).join("\n"),
      "notes/b.md": NOTE.split("\n").slice(0, 3).join("\n"),
    });
    const notes: TaskScope = { kind: "notes", paths: ["notes/a.md", "notes/b.md"] };
    for (const options of [
      { scope: folder("notes") },
      { scope: folder(""), limitDays: 200 },
      { scope: notes, includeUndated: true },
      { scope: folder("notes"), doneBetween: null },
      { scope: folder("x"), pin: { path: "notes/a.md", lineText: "Open, undated" } },
    ]) {
      const listed = await loadTasks(app, options);
      // Exactly what a vault holding only the open lines gives, field for field.
      expect(listed).toEqual(await loadTasks(open, options));
      expect(listed.every((t) => t.status === "todo" && !("doneDate" in t))).toBe(true);
    }
  });

  it("the panel's picker never asks for done tasks", () => {
    const view = readFileSync(resolve(__dirname, "../GentlePomoView.ts"), "utf8");
    expect(view).toContain("fetchTasks(");
    expect(view).not.toContain("doneBetween");
  });

  it("with the option, adds the tasks ticked inside the range, both ends included", async () => {
    const app = fakeApp({ "notes/a.md": NOTE });
    const tasks = await loadTasks(app, { scope: folder("notes"), doneBetween: RANGE });
    expect(tasks.map((t) => [t.cleanText, t.status, t.doneDate])).toEqual([
      // The open task, by the usual rules: far ahead and undated stay out.
      ["Open, in the window", "todo", undefined],
      // Then the done ones, by the day they were done. Neither the lookahead
      // window nor the undated rule is asked of a done task.
      ["Done on the first day", "done", "2026-09-01"],
      ["Done mid-range, due far ahead", "done", "2026-09-10"],
      ["Done on the last day, undated", "done", "2026-10-01"],
    ]);
    expect(tasks[2]).toMatchObject({ taskId: "mid001", due: "2027-01-01", path: "notes/a.md" });
  });

  it("puts every done task after every open one, whatever their dates", async () => {
    const app = fakeApp({
      "notes/a.md": [
        "- [x] Done early ⏳ 2026-01-01 ✅ 2026-09-02",
        "- [ ] Open undated",
        "- [x] Done same day, later note ✅ 2026-09-02",
        "- [ ] Open dated ⏳ 2026-09-06",
      ].join("\n"),
      "notes/b.md": "- [x] Done first ✅ 2026-09-01",
    });
    const scope: TaskScope = { kind: "notes", paths: ["notes/a.md", "notes/b.md"] };
    const tasks = await loadTasks(app, { scope, includeUndated: true, doneBetween: RANGE });
    expect(tasks.map((t) => t.cleanText)).toEqual([
      "Open dated",
      "Open undated",
      "Done first",
      "Done early",
      "Done same day, later note",
    ]);
  });

  it("reads the done date at the end of the line, where Tasks writes it", () => {
    expect(taskDoneDate("Ship it ⏳ 2026-09-01 ✅ 2026-09-03")).toBe("2026-09-03");
    // Review round 1: a ✅️ (U+FE0F) is no done date. The name cleanup reads a
    // plain ✅ only, so the line would be listed with its date in its name.
    expect(taskDoneDate("Ship it ✅️ 2026-09-03")).toBeNull();
    expect(taskDoneDate("Check ✅ 2026-01-01 claims ✅ 2026-09-03")).toBe("2026-09-03");
    expect(taskDoneDate("Ship it ⏳ 2026-09-01")).toBeNull();
    expect(taskDoneDate("Ship it ✅")).toBeNull();
  });

  it("an open task that still carries an old ✅ date is an open task", async () => {
    // Unticked by hand, the done date left behind.
    const app = fakeApp({
      "notes/a.md": [
        "- [ ] Reopened ⏳ 2026-09-05 ✅ 2026-09-02",
        "- [ ] Plain ⏳ 2026-09-04",
        "- [x] Ticked ✅ 2026-09-01",
      ].join("\n"),
    });
    const tasks = await loadTasks(app, { scope: folder("notes"), doneBetween: RANGE });
    expect(tasks.map((t) => [t.cleanText, t.status, "doneDate" in t])).toEqual([
      ["Plain", "todo", false],
      ["Reopened", "todo", false],
      ["Ticked", "done", true],
    ]);
  });

  it("takes no done task from a note read only for the pin", async () => {
    const app = fakeApp({
      "notes/a.md": "- [ ] In scope ⏳ 2026-09-05",
      "other/b.md": ["- [ ] Linked ⏳ 2026-09-05", "- [x] Done elsewhere ✅ 2026-09-02"].join("\n"),
    });
    const tasks = await loadTasks(app, {
      scope: folder("notes"),
      pin: { path: "other/b.md", lineText: "Linked ⏳ 2026-09-05" },
      doneBetween: RANGE,
    });
    expect(tasks.map((t) => t.cleanText)).toEqual(["In scope", "Linked"]);
  });
});

describe("findLoggedTask: the line a logged session names, as it stands now (0.7.3)", () => {
  const app = fakeApp({
    "p/a.md": [
      "- [x] Old copy #t/x 🆔 abc123 ✅ 2026-08-20",
      "- [ ] New copy, renamed #t/x ⏳ 2026-12-24 🆔 abc123",
      "- [x] Write the [[Paper]] intro #t/x 🍅 4 📅 2026-08-30 ✅ 2026-08-29",
      // The ticked one first: the open one must win on being open, not on its place.
      "- [x] Twice ✅ 2026-08-01",
      "- [ ] Twice",
      "- [-] Dropped ❌ 2026-08-01",
      "- [x] Only ticked",
      "- [ ] Renamed since the session #t/x 🆔 solo01",
    ].join("\r\n"),
  });
  const find = (name: string, id?: string, path = "p/a.md") =>
    findLoggedTask(app, { name, path, id });

  it("finds a 🆔 task's line by the name the session was logged under", async () => {
    // The ticked copy keeps the sessions logged under its name (the rename walk's rule).
    expect(await find("Old copy #t/x", "abc123")).toMatchObject({
      text: "Old copy #t/x 🆔 abc123 ✅ 2026-08-20",
      status: "done",
      doneDate: "2026-08-20",
      taskId: "abc123",
    });
    expect(await find("New copy, renamed #t/x", "abc123")).toMatchObject({
      status: "todo",
      scheduled: "2026-12-24",
    });
  });

  it("follows a 🆔 through a rename: the name names no line, the ID does", async () => {
    expect(await find("What it was called then #t/x", "solo01")).toMatchObject({
      cleanText: "Renamed since the session #t/x",
      status: "todo",
    });
    // Without the ID that name is no line's.
    expect(await find("What it was called then #t/x")).toBeNull();
  });

  it("finds a task without one by its logged name, the alias's cleaning and the count aside", async () => {
    // Logged as the writer put it: the link flattened, an older count.
    const found = await find("Write the Paper intro #t/x 🍅 2");
    expect(found).toMatchObject({ status: "done", doneDate: "2026-08-29", due: "2026-08-30" });
    expect(found?.cleanText).toBe("Write the [[Paper]] intro #t/x 🍅 4");
  });

  it("takes the open line before a done one of the same name", async () => {
    expect(await find("Twice")).toMatchObject({ status: "todo" });
  });

  it("finds a done line with no done date, since it is the session's own", async () => {
    const found = await find("Only ticked");
    expect(found?.status).toBe("done");
    expect(found && "doneDate" in found).toBe(false);
  });

  it("is null for a line that is gone, a cancelled one, and a note that is gone", async () => {
    expect(await find("Never written")).toBeNull();
    expect(await find("Never written", "zzz999")).toBeNull();
    expect(await find("Dropped")).toBeNull();
    expect(await find("Twice", undefined, "p/gone.md")).toBeNull();
    expect(await find("Twice", undefined, "p")).toBeNull();
  });
});

describe("review round 1 (0.7.3): CRLF notes and a ✅️ done date", () => {
  const RANGE = { from: "2026-09-01", to: "2026-10-01" };

  it("reads every line of a CRLF note, open and done", async () => {
    const app = fakeApp({
      "p/a.md": [
        "- [x] Done crlf ✅ 2026-09-10",
        "- [ ] Open crlf ⏳ 2026-09-05",
        "- [ ] Last",
      ].join("\r\n"),
    });
    const tasks = await loadTasks(app, { scope: folder("p"), doneBetween: RANGE });
    expect(tasks.map((t) => t.cleanText).sort()).toEqual(["Done crlf", "Open crlf"]);
    // The timer panel's picker too: the open line is no longer hidden.
    const open = await loadTasks(app, { scope: folder("p") });
    expect(open.map((t) => t.cleanText)).toEqual(["Open crlf"]);
  });

  it("does not list a done line whose ✅ carries U+FE0F (its name would keep the date)", async () => {
    const app = fakeApp({ "p/a.md": "- [x] Write intro #t/x ✅️ 2026-09-10\n" });
    const tasks = await loadTasks(app, { scope: folder("p"), doneBetween: RANGE });
    expect(tasks).toEqual([]);
  });
});
