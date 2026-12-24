/**
 * The run against image retention (D97), the same for the app and the server: full white and full black pictures in
 * turn for one minute. Whoever starts it holds the content back meanwhile and sends it again at the end.
 */

/** How long the pictures alternate. */
export const RETENTION_DURATION_MS = 60_000;

/**
 * How often the next picture is sent if the last one is through. A full picture takes about 2 s on the panel; on a
 * faster link this keeps the flashing at one white picture per second.
 */
export const RETENTION_TICK_MS = 500;

/** What a run needs. */
export interface RetentionRunOptions {
  /** Whether the next picture has to wait: the last one is still on its way to the panel, or there is no panel. */
  readonly busy: () => boolean;
  /** Fill the panel with white or black. The dark mode does not apply: the full contrast is the point. */
  readonly fill: (white: boolean) => void;
  /** The minute is over. */
  readonly onFinished: () => void;
  /** Called before every picture; it may stop the run. */
  readonly onTick?: () => void;
}

/** A run. It sends nothing before `start()`. */
export class RetentionRun {
  private readonly options: RetentionRunOptions;
  private timer: ReturnType<typeof setInterval> | null = null;
  private endsAt = 0;
  private nextIsWhite = true;

  /** @param options the panel and what happens at the end */
  constructor(options: RetentionRunOptions) {
    this.options = options;
  }

  /** @returns the time until the end, in milliseconds */
  get remainingMs(): number {
    return Math.max(0, this.endsAt - performance.now());
  }

  /** Start with a white picture at once. */
  start(): void {
    this.nextIsWhite = true;
    this.endsAt = performance.now() + RETENTION_DURATION_MS;
    this.timer = setInterval(() => this.tick(), RETENTION_TICK_MS);
    this.tick();
  }

  /** End the run early; `onFinished` is not called. */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** End the run when the time is up, else send the next picture once the last one is on the panel. */
  private tick(): void {
    if (this.remainingMs <= 0) {
      this.stop();
      this.options.onFinished();
      return;
    }
    this.options.onTick?.();
    if (this.timer === null || this.options.busy()) return;
    this.options.fill(this.nextIsWhite);
    this.nextIsWhite = !this.nextIsWhite;
  }
}
