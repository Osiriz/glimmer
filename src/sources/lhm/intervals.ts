/** How often the LibreHardwareMonitor source refreshes what the display shows. Without any import, because the card page bundles this file. */

/** LibreHardwareMonitor (its web server refreshes its sensors every second). */
export const LHM_POLL_INTERVAL_MS = 2000;
/** LibreHardwareMonitor: how far back the history graphs of the CPU, GPU, RAM and Network card reach. */
export const LHM_HISTORY_MS = 150_000;
/** LibreHardwareMonitor: the points of that graph (one per poll). */
export const LHM_HISTORY_POINTS = LHM_HISTORY_MS / LHM_POLL_INTERVAL_MS;
