/**
 * Crash recovery for the embedded views (website and template pages). A view
 * whose renderer process died (GPU reset, out of memory, killed) keeps a
 * non-destroyed webContents that never paints again, so the display would stay
 * frozen until the user switches the mode. Reloading the page brings it back.
 * Kept free of Electron runtime imports so it is unit-testable.
 */

/** The part of a WebContents the recovery needs. */
export interface RecoverableContents {
  on(event: "render-process-gone", listener: (event: unknown, details: { reason: string }) => void): unknown;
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
  /** Wait before the reload so Chromium finishes its teardown (default 500 ms). */
  readonly delayMs?: number;
  /** Minimum time between two reloads, stops a crash loop (default 5 s). */
  readonly minIntervalMs?: number;
  /** Clock, injectable for tests. */
  readonly now?: () => number;
}

/**
 * Reload a view when its renderer process is gone (a clean exit is ignored).
 * @param contents the view's webContents
 * @param options label, log sink and timing
 */
export function attachCrashRecovery(contents: RecoverableContents, options: CrashRecoveryOptions): void {
  const delayMs = options.delayMs ?? 500;
  const minIntervalMs = options.minIntervalMs ?? 5000;
  const now = options.now ?? Date.now;
  let lastReloadAt = Number.NEGATIVE_INFINITY;
  contents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit") return;
    options.onGone?.();
    if (now() - lastReloadAt < minIntervalMs) {
      options.log(
        `${options.label} lost (${details.reason}) again within ${minIntervalMs / 1000} s — not reloading.`,
      );
      return;
    }
    lastReloadAt = now();
    options.log(`${options.label} lost (${details.reason}) — reloading.`);
    setTimeout(() => {
      if (!contents.isDestroyed() && contents.isCrashed()) contents.reload();
    }, delayMs);
  });
}
