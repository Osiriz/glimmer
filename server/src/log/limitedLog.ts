/**
 * Log lines that a client of the page can cause as often as it likes: each kind is written once per hour, so that a
 * page that keeps asking (or a stranger) cannot fill the log.
 */

/** How long a kind of line stays silent after it was written. */
export const LIMITED_LOG_MS = 60 * 60 * 1000;

/** How many kinds are remembered; beyond that all are forgotten, so that the memory stays bounded. */
const MAX_KINDS = 100;

/**
 * Limit a log function to one line per kind and hour.
 * @param write the log function
 * @param now the clock in milliseconds
 * @returns a function that takes the kind and the message
 */
export function limitedLog(
  write: (message: string) => void,
  now: () => number = Date.now,
): (kind: string, message: string) => void {
  const written = new Map<string, number>();
  return (kind, message) => {
    const last = written.get(kind);
    if (last !== undefined && now() - last < LIMITED_LOG_MS) return;
    if (written.size >= MAX_KINDS) written.clear();
    written.set(kind, now());
    write(message);
  };
}
