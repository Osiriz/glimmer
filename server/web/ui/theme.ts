/**
 * The colours of the page: the two accent colours of the app, picked with the sliders in the settings, or the colours of
 * the colour cycle while that is on. They are painted onto the page the way the Windows app paints its window
 * (`shared/appearance/appTheme.ts`): three custom properties on the root, from which the style sheet mixes everything else.
 *
 * With the colour cycle on, the page moves on by itself, one step every second, from the start time the server saved
 * (`shared/appearance/colorCycle.ts`); whatever shows the colours of the app (the sliders of the settings, the locked sliders of a
 * card) asks to be told at each step.
 */

import { appPalette } from "../../../src/shared/appearance/appTheme";
import type { AppStyle } from "../../../src/shared/appearance/appTheme";
import { msToNextStep, shownAppStyle } from "../../../src/shared/appearance/colorCycle";
import type { AppSettings } from "../../../src/shared/settings";

/** Who wants to know when the colours of the page changed by themselves. */
const listeners = new Set<(style: AppStyle) => void>();

/** The colours the page shows now. */
let shown: AppStyle | null = null;

/** The timer of the next step of the cycle, null while none is waiting. */
let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * Paint the page with the two accent colours.
 * @param primary the slider position of the primary colour, 0 to 255
 * @param secondary the slider position of the secondary colour, 0 to 255
 */
export function applyAppColors(primary: number, secondary: number): void {
  shown = { primary, secondary };
  for (const [name, value] of Object.entries(appPalette({ primary, secondary }))) {
    document.documentElement.style.setProperty(name, value);
  }
}

/**
 * The colours the page shows now.
 * @param fallback what to answer before the page was painted once
 * @returns the two slider positions
 */
export function appColorsNow(fallback: AppStyle): AppStyle {
  return shown ?? fallback;
}

/**
 * Ask to be told whenever the colour cycle moves the colours of the page on.
 * @param listener called with the new colours
 * @returns the function that ends the asking
 */
export function onAppColorStep(listener: (style: AppStyle) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Paint the page with the colours of the saved settings, and keep painting it while the colour cycle runs.
 * @param settings the saved settings: the user's own colours and the start of the cycle (null while it is off)
 */
export function showAppColors(
  settings: Pick<AppSettings, "appHuePrimary" | "appHueSecondary" | "appColorCycleSince">,
): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  const own = { primary: settings.appHuePrimary, secondary: settings.appHueSecondary };
  const since = settings.appColorCycleSince;
  /**
   * Paint the colours of the moment and arm the next step.
   * @param byTimer whether a step of the cycle (not a new state of the page) is the reason
   */
  const step = (byTimer: boolean): void => {
    const style = shownAppStyle(own, since, Date.now());
    applyAppColors(style.primary, style.secondary);
    if (since !== null) timer = setTimeout(() => step(true), msToNextStep(since, Date.now()));
    if (byTimer) for (const listener of listeners) listener(style);
  };
  step(false);
}
