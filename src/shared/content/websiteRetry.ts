/** When a webpage that could not be loaded is tried again. */

/** The first wait: at the start of Windows the network is usually up by then. */
export const WEBSITE_RETRY_BASE_MS = 15_000;

/** The longest wait between two tries. */
export const WEBSITE_RETRY_MAX_MS = 300_000;

/**
 * The wait before the next try; it doubles with every failure.
 * @param failures how often the page failed in a row (at least 1)
 * @returns the wait in milliseconds
 */
export function websiteRetryDelayMs(failures: number): number {
  return Math.min(WEBSITE_RETRY_BASE_MS * 2 ** (failures - 1), WEBSITE_RETRY_MAX_MS);
}
