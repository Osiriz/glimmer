/**
 * Waking a Rev C panel: asleep it is one USB device, awake another. Opening the port of the sleeping one wakes it, but not
 * always at the first try (after `_wake_up_device`, library/lcd/lcd_comm_rev_c.py of the Python project).
 */

/** How often the sleeping port is opened, and how long the panel then has to come back. */
export const WAKE_ATTEMPTS = 15;
export const WAKE_INTERVAL_MS = 1000;

/** What waking needs from the variant of the app. */
export interface WakeSteps<P> {
  /** Open the port of the sleeping panel and close it again. It may fail: the device vanishes while it wakes up. */
  readonly knock: () => Promise<void>;
  /** Look for the panel that is awake. */
  readonly findAwake: () => Promise<P | null>;
  readonly sleep: (ms: number) => Promise<void>;
}

/**
 * Wake a sleeping panel.
 * @param steps how to open the port and to find the panel
 * @returns the port of the panel that is awake, null when it did not wake up
 */
export async function wakePanel<P>(steps: WakeSteps<P>): Promise<P | null> {
  for (let attempt = 0; attempt < WAKE_ATTEMPTS; attempt++) {
    await steps.knock().catch(() => undefined);
    await steps.sleep(WAKE_INTERVAL_MS);
    const awake = await steps.findAwake();
    if (awake === null) continue;
    // The device is there before its firmware listens.
    await steps.sleep(WAKE_INTERVAL_MS);
    return awake;
  }
  return null;
}
