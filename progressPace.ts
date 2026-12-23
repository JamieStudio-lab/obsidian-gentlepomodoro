/**
 * Moves --gp-progress: an ordinary tick at once, a jump (a Skip, a Reset, five
 * minutes added) in 0.8s.
 *
 * The browser used to do this, with a `transition` on the registered property.
 * It must not. Electron 32, which older Obsidian installers still carry,
 * crashes the whole window when the zoom or the screen's density changes while
 * a registered property is in transition, and with the timer running one nearly
 * always was: a tick restarted the 0.8s every second. No media rule of ours is
 * needed for it, so tests/progressPace.test.ts refuses the transition itself.
 *
 * It also cost: for 48 of every 60 frames the browser worked out every rule
 * that reads the value. For Pixel City 2's 114 pictures that was more than half
 * of the timer's processor use (measured in Obsidian, 0.7.7), to smooth a step
 * of 1/1500 of a session.
 */

/**
 * The longest step that needs no ease. One second of a four-minute session is
 * 1/240, and a tick lands up to 50ms late, so this leaves room: a limit of
 * exactly one second refused most ticks of a session of that length. It covers
 * the default five-minute break, which ran at the old cost without it.
 */
const TICK = 1 / 200;
/** How long a jump takes. --gp-dur-ambient, which Classic's opacities take beside it. */
export const EASE_MS = 800;
/** Close to CSS `ease-out`, whose opacities run beside this one. */
const easeOut = (t: number): number => 1 - (1 - t) ** 1.72;

export interface ProgressHost {
  /** Milliseconds on a clock that never goes back. */
  now(): number;
  /** Run `fn` at the next frame drawn. Returns what takes it back. */
  frame(fn: () => void): () => void;
  /** Whether the user asked for reduced motion. */
  still(): boolean;
  write(progress: number): void;
}

export class ProgressEase {
  /** What is on the screen now; null before the first value. */
  private shown: number | null = null;
  private target = 0;
  private from = 0;
  private startedAt = 0;
  /** Takes back the frame waiting. Set exactly while a jump is under way. */
  private cancel: (() => void) | null = null;

  constructor(private readonly host: ProgressHost) {}

  to(progress: number): void {
    const jump = Math.abs(progress - this.target) > TICK;
    this.target = progress;
    if (this.shown === null || this.host.still() || (!jump && !this.easing())) {
      this.land();
      return;
    }
    // A tick inside a jump only moves its end: the ease is not cut short.
    if (!jump) return;
    this.cancel?.();
    this.from = this.shown;
    this.startedAt = this.host.now();
    this.cancel = this.host.frame(this.step);
  }

  /** Lets no frame through; the next value is a first one. */
  stop(): void {
    this.cancel?.();
    this.cancel = null;
    this.shown = null;
  }

  /** By the clock too: a covered window draws no frame, and would stay behind. */
  private easing(): boolean {
    return this.cancel !== null && this.host.now() - this.startedAt < EASE_MS;
  }

  private land(): void {
    this.cancel?.();
    this.cancel = null;
    this.put(this.target);
  }

  private put(progress: number): void {
    this.shown = progress;
    this.host.write(progress);
  }

  private readonly step = (): void => {
    if (!this.easing()) {
      this.land();
      return;
    }
    const t = (this.host.now() - this.startedAt) / EASE_MS;
    this.put(this.from + (this.target - this.from) * easeOut(t));
    this.cancel = this.host.frame(this.step);
  };
}
