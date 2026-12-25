/**
 * The brake against trying out PINs and setup codes: after five wrong entries nothing is compared for a while, and every
 * further wrong one makes the wait longer. It counts for everybody together, because a container often sees a single
 * sender address for the whole network. The price is that somebody in the network can keep the owner from logging in for
 * as long as they keep guessing; sessions that are open go on. A right entry or a restart sets the count back.
 */

/** So many wrong entries are free. */
export const FREE_ATTEMPTS = 5;

/** The first wait; every further wrong entry doubles it. */
export const FIRST_LOCK_MS = 30_000;

/** The longest wait. */
export const MAX_LOCK_MS = 15 * 60_000;

/** Counts wrong entries. */
export class AttemptLock {
  private readonly now: () => number;
  private failures = 0;
  private lockedUntil = 0;

  /** @param now a monotonic clock in milliseconds */
  constructor(now: () => number) {
    this.now = now;
  }

  /** @returns how long nothing is compared any more, in milliseconds; 0 when an entry is allowed */
  get remainingMs(): number {
    return Math.max(0, this.lockedUntil - this.now());
  }

  /**
   * Count a wrong entry.
   * @returns the wait that begins with it in milliseconds, 0 when the next entry is allowed at once
   */
  failed(): number {
    this.failures++;
    if (this.failures < FREE_ATTEMPTS) return 0;
    const wait = Math.min(FIRST_LOCK_MS * 2 ** (this.failures - FREE_ATTEMPTS), MAX_LOCK_MS);
    this.lockedUntil = this.now() + wait;
    return wait;
  }

  /** The entry was right: start counting again. */
  succeeded(): void {
    this.failures = 0;
  }
}
