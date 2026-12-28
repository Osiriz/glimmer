/** Which lines of the page the browser tests run. */

import type { Page } from "playwright-core";

/**
 * Start to record what a page runs.
 * @param _page the page, before it is loaded
 */
export async function startCoverage(_page: Page): Promise<void> {
  // Filled in with the measurement.
}

/** Keep what the pages of a test have run. */
export async function endCoverage(): Promise<void> {
  // Filled in with the measurement.
}
