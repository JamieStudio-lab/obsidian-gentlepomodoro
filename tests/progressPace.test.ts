import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EASE_MS, ProgressEase } from "../progressPace";
import { parseRules, stripComments } from "./cssRules";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(resolve(root, "styles.css"), "utf8");
const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8")
  .replace(/^\s*\/\/.*$/gm, "")
  .replace(/\s+/g, " ");

/** An ease on a clock and a frame queue the test runs. */
function setup(still = false) {
  const wrote: number[] = [];
  const queue = new Map<number, () => void>();
  let [now, id] = [0, 0];
  const ease = new ProgressEase({
    now: () => now,
    frame: (fn) => {
      const n = ++id;
      queue.set(n, fn);
      return () => void queue.delete(n);
    },
    still: () => still,
    write: (p) => wrote.push(p),
  });
  return {
    ease,
    wrote,
    queue,
    last: () => wrote[wrote.length - 1],
    /** Time passes with no frame drawn: a covered window. */
    pass: (ms: number) => void (now += ms),
    /** Time passes at 50 frames a second. */
    run(ms: number) {
      for (let t = 0; t < ms; t += 20) {
        now += 20;
        const due = [...queue.values()];
        queue.clear();
        for (const fn of due) fn();
      }
    },
  };
}

describe("ProgressEase", () => {
  it("writes the first value at once", () => {
    const { ease, wrote, queue } = setup();
    ease.to(0.3);
    expect(wrote).toEqual([0.3]);
    expect(queue.size).toBe(0);
  });

  // The view writes when the shown second changes, seen by a 50ms loop: a gap
  // between two writes is about a second, never exactly one.
  it("writes every second of a session of four minutes or more once, with no frames", () => {
    for (const minutes of [4, 5, 10, 25, 90]) {
      const { ease, wrote, queue } = setup();
      let progress = 0.1;
      ease.to(progress);
      for (const gap of [1000, 1001, 1050, 950, 1003, 997, 1047, 965]) {
        progress += gap / (minutes * 60_000);
        ease.to(progress);
        expect(queue.size, `${minutes} min, ${gap}ms`).toBe(0);
        expect(wrote[wrote.length - 1]).toBe(progress);
      }
      expect(wrote).toHaveLength(9);
    }
  });

  it("eases a second of a shorter session, where the step can be seen", () => {
    const { ease, wrote, queue } = setup();
    ease.to(0.5);
    ease.to(0.5 + 1 / 120);
    expect(wrote).toEqual([0.5]);
    expect(queue.size).toBe(1);
  });

  it("eases a jump, either way: fast first, never past the end, landing exactly", () => {
    for (const end of [1, 0]) {
      const { ease, wrote, run, queue } = setup();
      ease.to(0.4);
      ease.to(end);
      run(EASE_MS / 2);
      const half = Math.abs(wrote[wrote.length - 1] - 0.4) / Math.abs(end - 0.4);
      expect(half).toBeGreaterThan(0.6);
      expect(half).toBeLessThan(0.8);
      run(EASE_MS / 2);
      const away = wrote.map((p) => Math.abs(p - end));
      expect(away).toEqual([...away].sort((a, b) => b - a));
      expect(wrote[wrote.length - 1]).toBe(end);
      expect(queue.size).toBe(0);
    }
  });

  // A Skip into an auto-started session ticks again within the ease.
  it("is not cut short by the tick after it, and lands on that tick's value", () => {
    const { ease, wrote, run, last } = setup();
    ease.to(0.4);
    ease.to(1);
    run(400);
    const before = last();
    ease.to(1 - 1 / 1500);
    expect(last()).toBe(before);
    run(400);
    expect(last()).toBe(1 - 1 / 1500);
    const count = wrote.length;
    run(400);
    expect(wrote).toHaveLength(count);
  });

  it("a jump inside a jump starts from what is shown, with one frame waiting", () => {
    const { ease, run, last, queue } = setup();
    ease.to(0);
    ease.to(1);
    run(200);
    const shown = last();
    ease.to(0);
    expect(queue.size).toBe(1);
    run(20);
    expect(last()).toBeLessThan(shown);
    expect(last()).toBeGreaterThan(shown - 0.1);
    run(EASE_MS);
    expect(last()).toBe(0);
  });

  // A covered window draws no frame, and the picture must not stay behind.
  it("without frames, the first tick after the ease's time writes the value", () => {
    const { ease, pass, last, queue } = setup();
    ease.to(0.4);
    ease.to(1);
    pass(1000);
    ease.to(1 - 1 / 1500);
    expect(last()).toBe(1 - 1 / 1500);
    expect(queue.size).toBe(0);
  });

  it("does not ease under reduced motion", () => {
    const { ease, wrote, queue } = setup(true);
    ease.to(0.4);
    ease.to(1);
    expect(wrote).toEqual([0.4, 1]);
    expect(queue.size).toBe(0);
  });

  it("stop lets no frame through, and the next value is a first one", () => {
    const { ease, wrote, run, queue } = setup();
    ease.to(0.4);
    ease.to(1);
    ease.stop();
    ease.stop();
    expect(queue.size).toBe(0);
    run(100);
    expect(wrote).toEqual([0.4]);
    ease.to(0.2);
    expect(wrote).toEqual([0.4, 0.2]);
  });

  it("takes as long as the opacity eases it runs beside", () => {
    expect(Number(/--gp-dur-ambient: (\d+)ms;/.exec(css)?.[1])).toBe(EASE_MS);
  });
});

// Electron 32, which older Obsidian installers still carry, crashes the whole
// window when the zoom or the screen's density changes while a registered
// property is in transition. --gp-progress was, for 0.8s of every second a
// session ran, and so was the number behind the Moon phases clock's reveal,
// which is not even inherited. See progressPace.ts.
describe("the browser never eases a registered property", () => {
  const plain = stripComments(css);
  const registered = [...plain.matchAll(/@property\s+(--[\w-]+)/g)].map((m) => m[1]);
  const eases = parseRules(plain).flatMap((r) =>
    [...r.body.matchAll(/(?:^|[;\s])transition(?:-property)?\s*:([^;]*)/g)].map((m) => ({
      sel: r.sel,
      value: m[1],
    }))
  );

  it("no transition names one", () => {
    expect(registered).toContain("--gp-progress");
    expect(registered.length).toBeGreaterThan(5);
    expect(eases.length).toBeGreaterThan(20);
    const bad = eases.filter((e) =>
      registered.some((p) => new RegExp(`${p}(?![\\w-])`).test(e.value))
    );
    expect(bad).toEqual([]);
  });

  it("no transition is on every property, which would ease them too", () => {
    const all = eases.filter((e) =>
      e.value.split(/,(?![^(]*\))/).some((part) => /^\s*(all\b|[\d.]+m?s|var\(--gp-dur)/.test(part))
    );
    expect(all).toEqual([]);
  });

  it("no keyframes set one", () => {
    const frames = [...plain.matchAll(/@keyframes[^{]*\{((?:[^{}]*\{[^}]*\})*)/g)].map((m) => m[1]);
    expect(frames.length).toBeGreaterThan(3);
    for (const f of frames) for (const p of registered) expect(f).not.toContain(`${p}:`);
  });
});

describe("where it is used", () => {
  // Two sessions of one length show the same time at opposite ends of the arc,
  // and +5 then Reset can show 25:00 of 30 and then 25:00 of 25. Remembered in
  // the next statement: without that, every 50ms tick writes.
  it("is asked again when only the mode or the length changes, and once a second", () => {
    expect(view).toContain(
      "const second = `${state.mode} ${state.totalMs} ${timeText}`; if (second !== this.lastSecond) { this.lastSecond = second;"
    );
  });

  it("is the only writer of --gp-progress, on the element the themes read it from", () => {
    expect(view.match(/setProperty\("--gp-progress"/g)).toHaveLength(1);
    expect(view).toContain(
      'write: (progress) => this.timerVisual?.style.setProperty("--gp-progress", progress.toString()),'
    );
    expect(view).toContain("this.progressEase.to(phase);");
  });

  it("stops when the panel closes", () => {
    const close = view.slice(view.indexOf("override onClose()"));
    expect(close.slice(0, close.indexOf("/**"))).toContain("this.progressEase.stop();");
  });
});
