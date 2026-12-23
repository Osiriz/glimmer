/**
 * Crashes of Chromium's helper processes (GPU, network, ...). Chromium starts them again by itself, but a lost GPU
 * process is a common reason for a display that shows an old or a black picture, so the log has to name it. The
 * crashes of the pages are handled where the pages are (windowController.ts, crashRecovery.ts).
 */

/** What is known about a process that is gone. */
export interface GoneProcess {
  readonly type: string;
  readonly reason: string;
  readonly exitCode: number;
}

/** The part of Electron's `app` this needs. */
export interface ProcessEvents {
  on(event: "child-process-gone", listener: (event: unknown, details: GoneProcess) => void): unknown;
}

/** A process that keeps crashing is logged once in this time. */
export const REPEAT_LOG_MS = 60_000;

/**
 * Log every helper process that crashed, was killed or could not be started.
 * @param app Electron's `app`
 * @param log where the crashes go
 */
export function registerProcessHealth(app: ProcessEvents, log: { warn(message: string): void }): void {
  const loggedAt = new Map<string, number>();
  app.on("child-process-gone", (_event, { type, reason, exitCode }) => {
    if (reason === "clean-exit") return;
    const key = `${type} ${reason}`;
    const now = performance.now();
    if (now - (loggedAt.get(key) ?? Number.NEGATIVE_INFINITY) < REPEAT_LOG_MS) return;
    loggedAt.set(key, now);
    log.warn(`Helper process lost: ${type} (${reason}, exit ${exitCode}).`);
  });
}
