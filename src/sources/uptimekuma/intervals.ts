/** How often the Uptime Kuma source refreshes what the display shows. Without any import, because the card page bundles this file. */

/** Uptime Kuma: the latest checks. It keeps its answer for a minute, so asking more often shows a failure hardly earlier. */
export const UPTIMEKUMA_POLL_INTERVAL_MS = 30_000;
/** The names and the order of the monitors change rarely, and Uptime Kuma keeps that answer for 5 minutes. */
export const UPTIMEKUMA_PAGE_INTERVAL_MS = 300_000;
