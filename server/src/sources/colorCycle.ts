/**
 * The colour cycle of the app colours on the server (`shared/appearance/colorCycle.ts`): while it is on in the settings, the card
 * on the display that follows the colours of the app gets the next colours every second. Like the Content Source
 * Switcher it is one timer that is armed again after every step; the settings keep only the start time, so nothing is
 * written to the disk at the pace of the cycle and nothing starts again.
 *
 * What the sources read is not the settings as saved but {@link withShownColors}: the same settings with the two app
 * colours of the moment, so a source that starts during the cycle starts with the right colours.
 */

import { cycleStyle, msToNextStep } from "../../../src/shared/appearance/colorCycle";
import type { AppSettings } from "../../../src/shared/settings";

/** What the cycle needs. */
export interface ColorCycleOptions {
  /** The settings now (read when the cycle starts: a change of the start time starts it again). */
  readonly settings: () => AppSettings;
  /** Give the source on the display the colours of the moment (it reads them from the same settings). */
  readonly restyle: () => void;
  /** The time now, in milliseconds since 1970. */
  readonly now: () => number;
}

/** A started cycle. */
export interface RunningColorCycle {
  /** Stop the timer. */
  stop(): void;
}

/**
 * The settings with the app colours of a moment.
 * @param settings the settings as saved (the two app colours are the user's own, the start time is the cycle's)
 * @param now the time now, in milliseconds since 1970
 * @returns the same settings while the cycle is off, else a copy whose app colours are those of the cycle
 */
export function withShownColors(settings: AppSettings, now: number): AppSettings {
  if (settings.appColorCycleSince === null) return settings;
  const { primary, secondary } = cycleStyle(settings.appHuePrimary, settings.appColorCycleSince, now);
  return { ...settings, appHuePrimary: primary, appHueSecondary: secondary };
}

/**
 * Start the cycle. With it turned off in the settings nothing is armed.
 * @param options the settings, the way to recolour the source on the display, and the clock
 * @returns the running cycle
 */
export function startColorCycle(options: ColorCycleOptions): RunningColorCycle {
  const since = options.settings().appColorCycleSince;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  /** Arm the timer once, for the moment the next step begins. */
  const arm = (): void => {
    if (!stopped && since !== null) timer = setTimeout(step, msToNextStep(since, options.now()));
  };

  /** The next step has begun: arm the one after it first, so that a failing step cannot end the cycle. */
  const step = (): void => {
    arm();
    options.restyle();
  };

  arm();
  return {
    stop: () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    },
  };
}
