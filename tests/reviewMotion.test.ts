import { describe, it, expect } from "vitest";
import {
  REFLOW_FADE_IN_FROM,
  REFLOW_FADE_OUT_BY,
  REVIEW_EASE_BOTH,
  REVIEW_MOTION,
  REVIEW_MOVING_CLASS,
  ReviewMotion,
  type ReviewMotionHost,
} from "../reviewMotion";

/**
 * Review sessions' motion (0.7.3), the reflow: a list's rows leaving and
 * arriving in one move. A fake page: elements that only keep their classes,
 * and animations finished or cancelled by hand.
 */

interface El {
  name: string;
  classes: Set<string>;
}
const el = (name: string): El => ({ name, classes: new Set() });
const asEl = (e: El) =>
  Object.assign(e, {
    toggleClass: (c: string, on: boolean) => (on ? e.classes.add(c) : e.classes.delete(c)),
  }) as unknown as HTMLElement;

function page(reduce = false) {
  const moves: {
    el: HTMLElement;
    frames: Keyframe[];
    options: KeyframeAnimationOptions;
    finish: () => void;
    cancelled: boolean;
  }[] = [];
  const host: ReviewMotionHost = {
    reduceMotion: () => reduce,
    height: () => 50,
    gap: () => 6,
    animate: (target, frames, options) => {
      let resolve: (v: unknown) => void = () => undefined;
      let reject: (e: unknown) => void = () => undefined;
      const finished = new Promise((rs, rj) => ((resolve = rs), (reject = rj)));
      finished.catch(() => undefined);
      const move = {
        el: target,
        frames,
        options,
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
    },
  };
  return { motion: new ReviewMotion(host), moves };
}
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const gone = {
  height: "0px",
  paddingTop: "0px",
  paddingBottom: "0px",
  marginBottom: "-6px",
  opacity: 0,
};

describe("reflow", () => {
  it("folds the leaving and unfolds the entering on one clock", async () => {
    const { motion, moves } = page();
    const a = el("a");
    const b = el("b");
    const c = el("c");
    let done = 0;
    void motion.reflow("list", [asEl(a), asEl(b)], [asEl(c)], () => done++);
    await flush();
    expect(moves.map((m) => (m.el as unknown as El).name)).toEqual(["a", "b", "c"]);
    // One duration and one easing for all: the list's height runs once.
    for (const m of moves) {
      expect(m.options).toEqual({ duration: REVIEW_MOTION.reflow, easing: REVIEW_EASE_BOTH });
    }
    expect(moves[0].frames).toEqual([
      { height: "50px", opacity: 1, offset: 0 },
      { opacity: 0, offset: REFLOW_FADE_OUT_BY },
      { ...gone, offset: 1 },
    ]);
    expect(moves[2].frames).toEqual([
      { ...gone, offset: 0 },
      { opacity: 0, offset: REFLOW_FADE_IN_FROM },
      { height: "50px", opacity: 1, offset: 1 },
    ]);
    for (const e of [a, b, c]) expect(e.classes.has(REVIEW_MOVING_CLASS)).toBe(true);
    expect(done).toBe(0);
    // Done waits for every part.
    moves[0].finish();
    moves[1].finish();
    await flush();
    expect(done).toBe(0);
    moves[2].finish();
    await flush();
    expect(done).toBe(1);
    for (const e of [a, b, c]) expect(e.classes.has(REVIEW_MOVING_CLASS)).toBe(false);
  });

  it("drops a move overtaken on its channel: cancelled, its done never run, the class off", async () => {
    const { motion, moves } = page();
    const a = el("a");
    let first = 0;
    let second = 0;
    void motion.reflow("list", [asEl(a)], [], () => first++);
    await flush();
    void motion.reflow("list", [], [asEl(a)], () => second++);
    await flush();
    expect(moves[0].cancelled).toBe(true);
    expect(first).toBe(0);
    // The newer move wears the class now; the old one's `finally` ran first.
    expect(a.classes.has(REVIEW_MOVING_CLASS)).toBe(true);
    moves[1].finish();
    await flush();
    expect([first, second]).toEqual([0, 1]);
    expect(a.classes.has(REVIEW_MOVING_CLASS)).toBe(false);
  });

  it("leaves another channel's move alone", async () => {
    const { motion, moves } = page();
    void motion.reflow("list", [asEl(el("a"))], [], () => undefined);
    void motion.reflow("other", [asEl(el("b"))], [], () => undefined);
    await flush();
    expect(moves.map((m) => m.cancelled)).toEqual([false, false]);
  });

  it("runs done at once with nothing to move, and under reduced motion", async () => {
    const still = page();
    let done = 0;
    await still.motion.reflow("list", [], [], () => done++);
    expect(done).toBe(1);
    const reduced = page(true);
    const a = el("a");
    await reduced.motion.reflow("list", [asEl(a)], [asEl(el("b"))], () => done++);
    expect(done).toBe(2);
    expect(reduced.moves).toEqual([]);
    expect(a.classes.size).toBe(0);
  });
});

describe("review round 1 (0.7.3)", () => {
  it("moves nothing under reduced motion, in every public move, and still runs what it waits for", async () => {
    const { motion, moves } = page(true);
    const a = asEl(el("a"));
    const b = asEl(el("b"));
    const ran: string[] = [];
    await motion.rowsIn([a]);
    await motion.switchDay(a, [b], 1, () => ran.push("switchDay"));
    await motion.popoverIn(a);
    await motion.popoverOut(a, () => ran.push("popoverOut"));
    await motion.gridSlide(a, 1);
    await motion.viewSwap(a);
    await motion.unfold("u", a);
    await motion.fold("f", [a], () => ran.push("fold"));
    await motion.reflow("r", [a], [b], () => ran.push("reflow"));
    await motion.dip("d", a, () => ran.push("dip"));
    await motion.shake("s", a);
    await motion.added(a);
    expect(moves).toEqual([]);
    expect(ran).toEqual(["switchDay", "popoverOut", "fold", "reflow", "dip"]);
  });

  it("stopAll cancels every running move, and their ends do not run", async () => {
    const { motion, moves } = page();
    const ran: string[] = [];
    const a = asEl(el("a"));
    const b = asEl(el("b"));
    const one = motion.fold("one", [a], () => ran.push("one"));
    const two = motion.fold("two", [b], () => ran.push("two"));
    expect(moves).toHaveLength(2);
    motion.stopAll();
    await Promise.all([one, two]);
    await flush();
    expect(moves.every((m) => m.cancelled)).toBe(true);
    expect(ran).toEqual([]);
  });
});
