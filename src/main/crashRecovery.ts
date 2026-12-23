/**
 * Crash recovery for the embedded views (website and template pages). A view
 * whose renderer process died (GPU reset, out of memory, killed) keeps a
 * non-destroyed webContents that never paints again, so the display would stay
 * frozen until the user switches the mode. Reloading the page brings it back.
 * Kept free of Electron runtime imports so it is unit-testable.
 */

/** Delay before the first reload, so that Chromium finishes its teardown. */
const RELOAD_DELAY_MS = 500;
/** Longest delay between reloads while the page keeps crashing. */
const RELOAD_DELAY_MAX_MS = 30_000;
/** A crash within this time of the previous one belongs to the same series. */
const CRASH_LOOP_WINDOW_MS = 60_000;

/** The part of a WebContents the recovery needs. */
export interface RecoverableContents {
  on(
    event: "render-process-gone",
    listener: (event: unknown, details: { reason: string; exitCode?: number }) => void,
  ): unknown;
  isDestroyed(): boolean;
  isCrashed(): boolean;
  reload(): void;
}

/** Options of {@link attachCrashRecovery}. */
export interface CrashRecoveryOptions {
  /** Name of the view, used in the log message only. */
  readonly label: string;
  /** Log sink for the warning (the process gone reason is not sensitive). */
  readonly log: (message: string) => void;
  /** Called synchronously when the process is gone (before the delayed reload). */
  readonly onGone?: () => void;
}

/**
 * Reload a view when its renderer process is gone (a clean exit is ignored). A view that keeps crashing waits twice as
 * long every time, up to 30 s, like the main window; the log gets the first crash of such a series and once that it
 * goes on.
 * @param contents the view's webContents
 * @param options label and log sink
 */
export function attachCrashRecovery(contents: RecoverableContents, options: CrashRecoveryOptions): void {
  let delay = 0;
  let crashes = 0;
  let lastLossAt = Number.NEGATIVE_INFINITY;
  contents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit") return;
    options.onGone?.();
    // A monotonic clock: a wall clock set back must not make an old crash look like a series.
    const now = performance.now();
    crashes = now - lastLossAt < CRASH_LOOP_WINDOW_MS ? crashes + 1 : 1;
    delay = crashes === 1 ? RELOAD_DELAY_MS : Math.min(delay * 2, RELOAD_DELAY_MAX_MS);
    lastLossAt = now;
    const lost = `${options.label} lost (${details.reason}${details.exitCode ? `, exit ${details.exitCode}` : ""})`;
    if (crashes === 1) options.log(`${lost} — reloading.`);
    else if (crashes === 2) options.log(`${lost} again — reloading with growing delays.`);
    setTimeout(() => {
      if (!contents.isDestroyed() && contents.isCrashed()) contents.reload();
    }, delay);
  });
}
