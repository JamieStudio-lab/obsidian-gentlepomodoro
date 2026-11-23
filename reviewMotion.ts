/**
 * The motion of "Review sessions" (0.7.3): short and soft, and none of it
 * under reduced motion. Every move runs through the Web Animations API with
 * no fill, as slotMotion.ts does — nothing an animation writes stays on the
 * element, and no static style is ever assigned (the obsidianmd lint rule).
 * A CSS rule cannot stop a script's animation, so reduced motion is checked
 * here, before each move.
 *
 * Each move has a channel. A new move on a channel drops the one it
 * overtakes: that move's finish runs nothing. The class a moving element
 * wears is taken off in `finally`, whatever happens.
 *
 * Pure apart from its host, so a test gives a fake page.
 */

/** What the motion needs from the page. */
export interface ReviewMotionHost {
  reduceMotion(): boolean;
  /** The element's laid-out height now, in px. */
  height(el: HTMLElement): number;
  /** The gap its parent puts between `el` and the next child, in px. */
  gap(el: HTMLElement): number;
  /** el.animate(frames, options), or null where the page cannot animate. */
  animate(
    el: HTMLElement,
    frames: Keyframe[],
    options: KeyframeAnimationOptions
  ): RunningMove | null;
}

/** The minimal Animation a move uses (the DOM's, or a test's). */
export interface RunningMove {
  finished: Promise<unknown>;
  cancel(): void;
}

/** The timings, in ms: a day switch ~180 in all, the popover ~140 in and faster out. */
export const REVIEW_MOTION = {
  rowRise: 220,
  rowStagger: 25,
  rowStaggerMax: 8,
  dayOut: 80,
  dayIn: 100,
  daySlide: 12,
  height: 180,
  popIn: 140,
  popOut: 90,
  gridSlide: 16,
  grid: 160,
  swap: 140,
  fold: 200,
  unfold: 220,
  reflow: 260,
  dipOut: 90,
  dipIn: 140,
  shake: 320,
} as const;

/** Soft, no overshoot: a bounce on a height reads as a jolt. */
export const REVIEW_EASE = "cubic-bezier(0.25, 0.8, 0.3, 1)";
/**
 * For a whole list changing height: it starts and ends slowly. The soft ease
 * above covers three quarters of its way in the first third of its time,
 * which on a tall list reads as a drop and then a wait.
 */
export const REVIEW_EASE_BOTH = "cubic-bezier(0.4, 0, 0.2, 1)";
/** How far into a reflow an arriving element stays unseen (its room opens first). */
export const REFLOW_FADE_IN_FROM = 0.35;
/** How far into a reflow a leaving element has faded out (its room closes after). */
export const REFLOW_FADE_OUT_BY = 0.6;
/** Worn while an element moves: its content is clipped to the fold. */
export const REVIEW_MOVING_CLASS = "gp-review-moving";

/** One channel per thing that moves on its own; a new move drops the old. */
export class ReviewMotion {
  private readonly ids = new Map<string, number>();
  private readonly running = new Map<string, RunningMove[]>();
  /**
   * How many moves each element is in. A dropped move ends after the one that
   * took its place has begun, so its `finally` must not take the class off an
   * element the newer move is folding: that fold would run unclipped.
   */
  private readonly wearing = new Map<HTMLElement, number>();

  constructor(private readonly host: ReviewMotionHost) {}

  get reduced(): boolean {
    return this.host.reduceMotion();
  }

  /** Stop every move (the dialog closed). */
  stopAll(): void {
    for (const key of [...this.running.keys()]) this.claim(key);
  }

  /** A new move on `channel`: the one before is cancelled. Returns its id. */
  private claim(channel: string): number {
    const id = (this.ids.get(channel) ?? 0) + 1;
    this.ids.set(channel, id);
    for (const move of this.running.get(channel) ?? []) move.cancel();
    this.running.delete(channel);
    return id;
  }

  private current(channel: string, id: number): boolean {
    return this.ids.get(channel) === id;
  }

  /**
   * Run the animations together and wait for all of them. False when the
   * move was overtaken (or cancelled) — the caller then does nothing more.
   */
  private async play(
    channel: string,
    id: number,
    parts: { el: HTMLElement; frames: Keyframe[]; options: KeyframeAnimationOptions }[],
    moving: HTMLElement[] = []
  ): Promise<boolean> {
    for (const el of moving) {
      this.wearing.set(el, (this.wearing.get(el) ?? 0) + 1);
      el.toggleClass(REVIEW_MOVING_CLASS, true);
    }
    try {
      const moves: RunningMove[] = [];
      for (const part of parts) {
        const move = this.host.animate(part.el, part.frames, {
          easing: REVIEW_EASE,
          ...part.options,
        });
        if (move !== null) moves.push(move);
      }
      this.running.set(channel, [...(this.running.get(channel) ?? []), ...moves]);
      await Promise.all(moves.map((m) => m.finished));
      return this.current(channel, id);
    } catch {
      // A cancelled animation rejects its `finished`.
      return false;
    } finally {
      for (const el of moving) {
        const left = (this.wearing.get(el) ?? 1) - 1;
        if (left > 0) this.wearing.set(el, left);
        else {
          this.wearing.delete(el);
          el.toggleClass(REVIEW_MOVING_CLASS, false);
        }
      }
      if (this.current(channel, id)) this.running.delete(channel);
    }
  }

  /** The dialog opens: the rows fade and rise 6px, the first eight staggered. */
  async rowsIn(rows: HTMLElement[]): Promise<void> {
    const id = this.claim("rows");
    if (this.reduced || rows.length === 0) return;
    await this.play(
      "rows",
      id,
      rows.map((el, i) => ({
        el,
        frames: [
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "none" },
        ],
        options: {
          duration: REVIEW_MOTION.rowRise,
          delay: Math.min(i, REVIEW_MOTION.rowStaggerMax) * REVIEW_MOTION.rowStagger,
          fill: "backwards",
        },
      }))
    );
  }

  /**
   * A day switch: `content` slides away toward the side being left and fades,
   * `swap` builds the new day, which comes in from the other side, while
   * `frame` eases from the old height to the new. `direction` -1 for an
   * earlier day (content moves right), 1 for a later one, 0 for in place.
   * Resolves false when overtaken: the swap of the newer move wins.
   */
  async switchDay(
    frame: HTMLElement,
    contents: HTMLElement[],
    direction: -1 | 0 | 1,
    swap: () => void
  ): Promise<boolean> {
    const id = this.claim("day");
    if (this.reduced) {
      swap();
      return true;
    }
    const dx = -direction * REVIEW_MOTION.daySlide;
    const before = this.host.height(frame);
    const out = await this.play(
      "day",
      id,
      contents.map((el) => ({
        el,
        frames: [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: `translateX(${String(dx)}px)` },
        ],
        // No fill: the swap runs in the same task the animation ends in,
        // before the next paint, so the old day never shows again.
        options: { duration: REVIEW_MOTION.dayOut, easing: "ease-in" },
      })),
      [frame]
    );
    if (!out) return false;
    swap();
    const after = this.host.height(frame);
    return this.play(
      "day",
      id,
      [
        ...contents.map((el) => ({
          el,
          frames: [
            { opacity: 0, transform: `translateX(${String(-dx)}px)` },
            { opacity: 1, transform: "none" },
          ],
          options: { duration: REVIEW_MOTION.dayIn },
        })),
        ...(before !== after
          ? [
              {
                el: frame,
                frames: [{ height: `${String(before)}px` }, { height: `${String(after)}px` }],
                options: { duration: REVIEW_MOTION.height },
              },
            ]
          : []),
      ],
      [frame]
    );
  }

  /** The calendar opens: fade, a 4px rise and 0.98 → 1. */
  async popoverIn(el: HTMLElement): Promise<void> {
    const id = this.claim("popover");
    if (this.reduced) return;
    await this.play("popover", id, [
      {
        el,
        frames: [
          { opacity: 0, transform: "translateY(4px) scale(0.98)" },
          { opacity: 1, transform: "none" },
        ],
        options: { duration: REVIEW_MOTION.popIn },
      },
    ]);
  }

  /** The calendar closes, faster; `done` hides it once it has gone (or at once). */
  async popoverOut(el: HTMLElement, done: () => void): Promise<void> {
    const id = this.claim("popover");
    if (this.reduced) {
      done();
      return;
    }
    const finished = await this.play("popover", id, [
      {
        el,
        frames: [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "translateY(4px) scale(0.98)" },
        ],
        options: { duration: REVIEW_MOTION.popOut, easing: "ease-in" },
      },
    ]);
    // Overtaken by an open: the open's own state wins, so nothing is hidden.
    if (finished) done();
  }

  /** The month changed: the grid slides 16px the way it went, and fades in. */
  async gridSlide(el: HTMLElement, direction: -1 | 1): Promise<void> {
    const id = this.claim("grid");
    if (this.reduced) return;
    const dx = direction * REVIEW_MOTION.gridSlide;
    await this.play("grid", id, [
      {
        el,
        frames: [
          { opacity: 0, transform: `translateX(${String(dx)}px)` },
          { opacity: 1, transform: "none" },
        ],
        options: { duration: REVIEW_MOTION.grid },
      },
    ]);
  }

  /** Days ↔ months: the view that comes in fades with a slight scale. */
  async viewSwap(el: HTMLElement): Promise<void> {
    const id = this.claim("grid");
    if (this.reduced) return;
    await this.play("grid", id, [
      {
        el,
        frames: [
          { opacity: 0, transform: "scale(0.97)" },
          { opacity: 1, transform: "none" },
        ],
        options: { duration: REVIEW_MOTION.swap },
      },
    ]);
  }

  /** An element unfolds: its height from 0, and a fade. */
  async unfold(channel: string, el: HTMLElement): Promise<void> {
    const id = this.claim(channel);
    if (this.reduced) return;
    const height = this.host.height(el);
    await this.play(
      channel,
      id,
      [
        {
          el,
          frames: [
            { height: "0px", opacity: 0 },
            { height: `${String(height)}px`, opacity: 1 },
          ],
          options: { duration: REVIEW_MOTION.unfold },
        },
      ],
      [el]
    );
  }

  /**
   * Elements fold away: height to 0 and a fade, together. `done` runs after
   * (or at once under reduced motion), and only if no newer move took the
   * channel.
   */
  async fold(channel: string, els: HTMLElement[], done: () => void): Promise<void> {
    const id = this.claim(channel);
    if (this.reduced || els.length === 0) {
      done();
      return;
    }
    const finished = await this.play(
      channel,
      id,
      els.map((el) => ({
        el,
        frames: [
          { height: `${String(this.host.height(el))}px`, opacity: 1 },
          { height: "0px", opacity: 0 },
        ],
        options: { duration: REVIEW_MOTION.fold },
      })),
      els
    );
    if (finished) done();
  }

  /**
   * A list changes what it holds, in one move: `leaving` fold away and
   * `entering` (already in the list, as they will stay) unfold, all on one
   * clock, so the list's height runs once from the old to the new and what is
   * below glides with it.
   *
   * A fold takes everything the element holds in the list down to nothing:
   * its height, its padding (the boxes are border-box, so a height of 0 alone
   * stops at the padding) and, by a negative bottom margin, the gap its
   * parent keeps beside it. Folded so, the element takes no room at all, and
   * taking it out of the page afterwards moves nothing. The padding and the
   * margin have no start keyframe: they start from what the element has.
   *
   * `done` runs after (or at once under reduced motion, or with nothing to
   * move), and only if no newer move took the channel.
   */
  async reflow(
    channel: string,
    leaving: HTMLElement[],
    entering: HTMLElement[],
    done: () => void
  ): Promise<void> {
    const id = this.claim(channel);
    if (this.reduced || leaving.length + entering.length === 0) {
      done();
      return;
    }
    const gone = (el: HTMLElement): Keyframe => ({
      height: "0px",
      paddingTop: "0px",
      paddingBottom: "0px",
      marginBottom: `${String(-this.host.gap(el))}px`,
      opacity: 0,
    });
    const options = { duration: REVIEW_MOTION.reflow, easing: REVIEW_EASE_BOTH };
    const finished = await this.play(
      channel,
      id,
      [
        ...leaving.map((el) => ({
          el,
          frames: [
            { height: `${String(this.host.height(el))}px`, opacity: 1, offset: 0 },
            { opacity: 0, offset: REFLOW_FADE_OUT_BY },
            { ...gone(el), offset: 1 },
          ],
          options,
        })),
        ...entering.map((el) => ({
          el,
          frames: [
            { ...gone(el), offset: 0 },
            { opacity: 0, offset: REFLOW_FADE_IN_FROM },
            { height: `${String(this.host.height(el))}px`, opacity: 1, offset: 1 },
          ],
          options,
        })),
      ],
      [...leaving, ...entering]
    );
    if (finished) done();
  }

  /** New words in a place that stays: they dip out, `write` runs, they come back. */
  async dip(channel: string, el: HTMLElement, write: () => void): Promise<void> {
    const id = this.claim(channel);
    if (this.reduced) {
      write();
      return;
    }
    const out = await this.play(channel, id, [
      {
        el,
        frames: [{ opacity: 1 }, { opacity: 0 }],
        options: { duration: REVIEW_MOTION.dipOut },
      },
    ]);
    if (!out) return;
    write();
    await this.play(channel, id, [
      {
        el,
        frames: [{ opacity: 0 }, { opacity: 1 }],
        options: { duration: REVIEW_MOTION.dipIn },
      },
    ]);
  }

  /** An unsaved editor asks for attention: a brief shake. */
  async shake(channel: string, el: HTMLElement): Promise<void> {
    const id = this.claim(channel);
    if (this.reduced) return;
    await this.play(channel, id, [
      {
        el,
        frames: [
          { transform: "none" },
          { transform: "translateX(-4px)" },
          { transform: "translateX(4px)" },
          { transform: "translateX(-2px)" },
          { transform: "none" },
        ],
        options: { duration: REVIEW_MOTION.shake },
      },
    ]);
  }

  /**
   * An added session's row rises in. Its brief accent tint is the row's
   * `gp-review-row-added` class, a CSS animation (styles.css), which the
   * reduced-motion block stops: a keyframe here could not read the theme's
   * accent as a custom property everywhere.
   */
  async added(el: HTMLElement): Promise<void> {
    const id = this.claim("added");
    if (this.reduced) return;
    await this.play("added", id, [
      {
        el,
        frames: [
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "none" },
        ],
        options: { duration: REVIEW_MOTION.rowRise },
      },
    ]);
  }
}

/**
 * The page's host: the real layout and the user's motion setting. The window
 * is read at each call, not when the host is made: the dialog may sit in a
 * pop-out window (activeWindow), and a host built outside a page (a test)
 * never touches one until it moves something.
 */
export function domReviewMotionHost(win?: () => Window): ReviewMotionHost {
  const page = () => win?.() ?? activeWindow;
  return {
    reduceMotion: () => page().matchMedia("(prefers-reduced-motion: reduce)").matches,
    height: (el) => el.getBoundingClientRect().height,
    gap: (el) => {
      const parent = el.parentElement;
      return parent === null ? 0 : parseFloat(page().getComputedStyle(parent).rowGap) || 0;
    },
    animate: (el, frames, options) =>
      typeof el.animate === "function" ? el.animate(frames, options) : null,
  };
}
