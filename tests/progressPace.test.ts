import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EASE_MS, ProgressPace } from "../progressPace";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("ProgressPace", () => {
  /** A pace that has been ticking for a while at `at`. */
  function settled(at: number): ProgressPace {
    const pace = new ProgressPace();
    pace.isTick(at, 0);
    expect(pace.isTick(at, 5000)).toBe(true);
    return pace;
  }

  // The view writes when the shown second changes, seen by a 50ms loop: a gap
  // between two writes is about a second, never exactly one.
  it("takes every second of a session of four minutes or more as a tick", () => {
    for (const minutes of [4, 5, 10, 25, 90]) {
      const pace = settled(0.1);
      let [now, progress] = [5000, 0.1];
      for (const gap of [1000, 1001, 1050, 950, 1003, 997, 1047, 965]) {
        now += gap;
        progress += gap / (minutes * 60_000);
        expect(pace.isTick(progress, now), `${minutes} min, ${gap}ms`).toBe(true);
      }
    }
  });

  it("eases a second of a shorter session, where the step can be seen", () => {
    expect(settled(0.5).isTick(0.5 + 1 / 120, 6000)).toBe(false);
  });

  it("eases a jump, either way", () => {
    expect(settled(0.4).isTick(1, 6000)).toBe(false);
    expect(settled(0.4).isTick(0, 6000)).toBe(false);
  });

  // A Skip into an auto-started session ticks again within the ease.
  it("does not cut a jump's 0.8s ease short with the tick after it", () => {
    const pace = settled(0.4);
    pace.isTick(1, 6000);
    expect(pace.isTick(1 - 1 / 1500, 6500)).toBe(false);
    expect(pace.isTick(1 - 2 / 1500, 6999)).toBe(false);
    expect(pace.isTick(1 - 3 / 1500, 7500)).toBe(true);
  });

  it("waits longer than the ease it protects", () => {
    const css = readFileSync(resolve(root, "styles.css"), "utf8");
    const ease = /--gp-dur-ambient: (\d+)ms;/.exec(css);
    expect(css).toMatch(/transition: --gp-progress var\(--gp-dur-ambient\) ease-out;/);
    expect(Number(ease?.[1])).toBeGreaterThan(0);
    expect(Number(ease?.[1])).toBeLessThan(EASE_MS);
  });

  // Two sessions of one length show the same time at opposite ends of the arc,
  // and +5 then Reset can show 25:00 of 30 and then 25:00 of 25. Remembered in
  // the next statement: without that, every 50ms tick writes.
  it("is asked again when only the mode or the length changes, and once a second", () => {
    const view = readFileSync(resolve(root, "GentlePomoView.ts"), "utf8").replace(/\s+/g, " ");
    expect(view).toContain(
      "const second = `${state.mode} ${state.totalMs} ${timeText}`; if (second !== this.lastSecond) { this.lastSecond = second;"
    );
  });

  it("eases the first value it is given", () => {
    expect(new ProgressPace().isTick(0.3, 1000)).toBe(false);
  });
});
