/** Durations in log lines. */

/**
 * How long something lasted, for the log.
 * @param ms the time in milliseconds; a clock that was set back counts as no time
 * @returns for example `45 s`, `12 min` or `9 h`
 */
export function describeDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 120) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}
