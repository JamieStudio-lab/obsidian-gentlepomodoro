/**
 * Tells an ordinary tick of --gp-progress from a jump (a Skip, a Reset, five
 * minutes added), for the themes that ease only the jumps.
 *
 * The shared 0.8s ease on --gp-progress runs again after every tick, so for 48
 * of every 60 frames the browser works out every rule that reads it. For Pixel
 * City's 114 pictures that was more than half of the timer's processor use
 * (measured in Obsidian, 0.7.7), to smooth a step of 1/1500 of a session.
 */

/**
 * The longest step that needs no ease. One second of a four-minute session is
 * 1/240, and a tick lands up to 50ms late, so this leaves room: a limit of
 * exactly one second refused most ticks of a session of that length. It covers
 * the default five-minute break, which ran at the old cost without it.
 */
const TICK = 1 / 200;
/** How long a jump's ease is left alone. Longer than --gp-dur-ambient, which it takes. */
export const EASE_MS = 1000;

export class ProgressPace {
  private last: number | null = null;
  private easingUntil = 0;

  /**
   * Whether the step to `progress` may be made at once. False for a jump and
   * for a second after one: a tick that lands inside the ease would otherwise
   * cut it short.
   */
  isTick(progress: number, now: number): boolean {
    const step = this.last === null ? Infinity : Math.abs(progress - this.last);
    this.last = progress;
    if (step > TICK) this.easingUntil = now + EASE_MS;
    return now >= this.easingUntil;
  }
}
