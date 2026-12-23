/**
 * When a page that crashed is loaded again: at once after a crash that came out of the blue, and after a growing wait
 * when the new page crashes right away or cannot be loaded. It never gives up, and it never loops.
 */

/** The first wait, and the longest one. */
export const FIRST_RELOAD_WAIT_MS = 60_000;
export const LONGEST_RELOAD_WAIT_MS = 30 * 60_000;

/** The waits of one page. */
export class ReloadBackoff {
  private readonly minCrashIntervalMs: number;
  private readonly now: () => number;
  private waitMs = 0;
  /** When the last reload was due. */
  private reloadAt = Number.NEGATIVE_INFINITY;

  /**
   * @param minCrashIntervalMs a page that lived this long after its reload is loaded again at once
   * @param now the clock in milliseconds
   */
  constructor(minCrashIntervalMs: number, now: () => number) {
    this.minCrashIntervalMs = minCrashIntervalMs;
    this.now = now;
  }

  /** @returns how long to wait before the reload after a crash, 0 for at once */
  crashed(): number {
    if (this.now() - this.reloadAt < this.minCrashIntervalMs) return this.failed();
    this.waitMs = 0;
    this.reloadAt = this.now();
    return 0;
  }

  /** @returns how long to wait before the next try after a reload that failed */
  failed(): number {
    this.waitMs =
      this.waitMs === 0 ? FIRST_RELOAD_WAIT_MS : Math.min(this.waitMs * 2, LONGEST_RELOAD_WAIT_MS);
    this.reloadAt = this.now() + this.waitMs;
    return this.waitMs;
  }
}
