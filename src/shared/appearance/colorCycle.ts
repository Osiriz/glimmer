/**
 * The colour cycle of the app colours: instead of two fixed colours the primary colour moves one step along the colour
 * wheel of the sliders (256 steps) every second, so it passes through all colours in 256 seconds, and the secondary
 * colour is always the complementary one (half a turn away).
 *
 * The colours are not stored. They follow from the colour the cycle started at, the time it started and the time now,
 * so the window, the configuration page and the cards agree without talking to each other, and a restart continues
 * where the cycle was. Dependency-free except for the app palette and the slider scale.
 */

import type { AppStyle } from "./appTheme";
import { HUE_STEPS } from "./hue";

/** How long the primary colour stays on one step, in milliseconds. */
export const COLOR_CYCLE_STEP_MS = 1000;

/** The distance of the secondary colour from the primary one: half a turn of the colour wheel. */
export const COLOR_CYCLE_COMPLEMENT = HUE_STEPS / 2;

/**
 * The colours of the cycle at a moment.
 * @param primary the slider position the cycle started at (the user's own primary colour)
 * @param since when the cycle started, in milliseconds since 1970 (a start in the future counts as now)
 * @param now the moment, in milliseconds since 1970
 * @returns the primary colour, moved one step for every full second since the start, and its complementary colour
 */
export function cycleStyle(primary: number, since: number, now: number): AppStyle {
  const steps = Math.max(0, Math.floor((now - since) / COLOR_CYCLE_STEP_MS));
  const shown = (primary + steps) % HUE_STEPS;
  return { primary: shown, secondary: (shown + COLOR_CYCLE_COMPLEMENT) % HUE_STEPS };
}

/**
 * How long to wait for the next step of the cycle. Whoever shows the colours sets a timer for this time again after
 * every step, instead of a fixed interval: that way each step is shown as soon as it begins and none is skipped when
 * a timer fires a little early or late.
 * @param since when the cycle started, in milliseconds since 1970
 * @param now the moment, in milliseconds since 1970
 * @returns milliseconds until the next step has begun (one more than needed, so the clock is surely past it)
 */
export function msToNextStep(since: number, now: number): number {
  const elapsed = Math.max(0, now - since);
  return COLOR_CYCLE_STEP_MS - (elapsed % COLOR_CYCLE_STEP_MS) + 1;
}

/**
 * The colours the app shows at a moment.
 * @param own the colours the user picked with the sliders
 * @param since when the cycle started, null while it is off
 * @param now the moment, in milliseconds since 1970
 * @returns the cycle's colours while it is on, else the user's own colours
 */
export function shownAppStyle(own: AppStyle, since: number | null, now: number): AppStyle {
  return since === null ? own : cycleStyle(own.primary, since, now);
}
