/**
 * Waits measured with the wall clock (Date.now) of the services.
 *
 * Windows can set the wall clock back (time synchronization after a resume, a user correcting
 * the time). A wait computed as `deadline - now` then grows by the size of the jump: a service
 * that planned its next request in three minutes would wait an hour more. These helpers keep a
 * jump from stretching a wait past what was planned, and elapsed time from going negative.
 */

/**
 * Time left until a deadline, never longer than the wait that was planned for it.
 * @param until the deadline (wall clock, ms); -Infinity for none
 * @param plannedMs the wait that was planned when the deadline was set
 * @param now the current wall clock time (ms)
 * @returns the time left in ms (negative or -Infinity once the deadline has passed)
 */
export function timeLeft(until: number, plannedMs: number, now: number): number {
  return Math.min(until - now, plannedMs);
}

/**
 * Time passed since a moment, never negative: after the clock was set back it counts as no time.
 * @param since the moment (wall clock, ms); -Infinity for never
 * @param now the current wall clock time (ms)
 * @returns the time passed in ms (Infinity for never)
 */
export function timeSince(since: number, now: number): number {
  return Math.max(0, now - since);
}

/**
 * Whether data loaded at a moment is at least a given age. A moment after now (the clock was set
 * back) counts as old: the age of the data is unknown, so it is loaded again.
 * @param since when the data was loaded (wall clock, ms)
 * @param ageMs the age that makes it old
 * @param now the current wall clock time (ms)
 * @returns true when the data is that old or its age is unknown
 */
export function isOlderThan(since: number, ageMs: number, now: number): boolean {
  const age = now - since;
  return age < 0 || age >= ageMs;
}
