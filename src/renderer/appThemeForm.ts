/**
 * The colours of the app window (the two colour sliders, the "Use Windows colors" box and the "Color
 * cycle" box in the settings dialog): reading them as validated values, painting them onto the window
 * and writing saved values back. While the Windows box is ticked the sliders show the colours of
 * Windows, while the colour cycle runs they show its colours, and they are locked either way; the
 * colours the user picked are remembered, saved and come back when the box is turned off. The cycle
 * wins when both are on (turning one on turns the other off). Kept apart from the dialog wiring so the
 * settings module can use it without an import cycle (the wiring saves the settings).
 */

import {
  appColorCycleCheckbox,
  appPrimaryRange,
  appPrimarySwatch,
  appRoot,
  appSecondaryRange,
  appSecondarySwatch,
  appWindowColorsCheckbox,
} from "./elements";
import { createColorFollower } from "./colorFollowLogic";
import { appPalette, APP_DEFAULT_STYLE } from "../shared/appearance/appTheme";
import type { AppStyle } from "../shared/appearance/appTheme";
import { cycleStyle, msToNextStep } from "../shared/appearance/colorCycle";
import { HueSchema } from "../shared/appearance/cardStyle";
import { windowColorStyle } from "../shared/appearance/windowColors";

/** The accent colour of Windows (`RRGGBBAA`), null while unknown or when Windows gave none. */
let windowAccent: string | null = null;

/** When the colour cycle started (milliseconds since 1970), null while it is off. */
let cycleSince: number | null = null;

/** The timer of the next step of the colour cycle, null while none is waiting. */
let cycleTimer: ReturnType<typeof setTimeout> | null = null;

/** Told about new app colours; `isCycleStep` is true for a step of the colour cycle, which must not save anything (D73). */
type AppStyleListener = (style: AppStyle, isCycleStep: boolean) => void;

/** Who wants to know when the colours of the app changed (the cards that take them over). */
const listeners: AppStyleListener[] = [];

/**
 * The colours shown in the sliders: the picked ones, or the ones of Windows while the box is ticked.
 * @returns the two slider positions (defaults for unreadable values)
 */
export function readAppStyle(): AppStyle {
  return {
    primary: HueSchema.catch(APP_DEFAULT_STYLE.primary).parse(Number(appPrimaryRange.value)),
    secondary: HueSchema.catch(APP_DEFAULT_STYLE.secondary).parse(Number(appSecondaryRange.value)),
  };
}

const follower = createColorFollower<AppStyle>({
  read: readAppStyle,
  write: (style) => {
    appPrimaryRange.value = String(style.primary);
    appSecondaryRange.value = String(style.secondary);
  },
  lock: (locked) => {
    appPrimaryRange.disabled = locked;
    appSecondaryRange.disabled = locked;
  },
});

/**
 * The colours the user picked, also while the colours of Windows are shown (what is saved).
 * @returns the two slider positions of the user's own colours
 */
export function readAppSavedStyle(): AppStyle {
  return follower.saved();
}

/**
 * Whether the window shows the colours of Windows.
 * @returns the state of the "Use Windows colors" box
 */
export function readUseWindowColors(): boolean {
  return appWindowColorsCheckbox.checked;
}

/**
 * When the colour cycle started.
 * @returns the start in milliseconds since 1970, null while the cycle is off
 */
export function readColorCycleSince(): number | null {
  return cycleSince;
}

/** Paint the window and the swatches next to the sliders in the colours the sliders show. */
export function applyAppTheme(): void {
  const palette = appPalette(readAppStyle());
  for (const [name, value] of Object.entries(palette)) appRoot.style.setProperty(name, value);
  appPrimarySwatch.style.background = palette["--primary"];
  appSecondarySwatch.style.background = palette["--secondary"];
}

/**
 * Ask to be told whenever the colours of the app change (a slider was released, the Windows colours
 * were switched or changed, the default colours were restored, the colour cycle moved on).
 * @param listener called with the new colours and whether they are a step of the colour cycle
 */
export function onAppStyleChange(listener: AppStyleListener): void {
  listeners.push(listener);
}

/**
 * Hand the colours the sliders show to everybody who follows them.
 * @param isCycleStep whether this is a step of the colour cycle
 */
function tellListeners(isCycleStep: boolean): void {
  const style = readAppStyle();
  for (const listener of listeners) listener(style, isCycleStep);
}

/** Tell everybody who follows the app colours that they changed (not for a step of the colour cycle). */
export function notifyAppStyleChange(): void {
  tellListeners(false);
}

/**
 * The colours to show instead of the user's own ones.
 * @returns the colours of the cycle while it runs, those of Windows while that box is ticked, else null
 */
function borrowedStyle(): AppStyle | null {
  if (cycleSince !== null) return cycleStyle(follower.saved().primary, cycleSince, Date.now());
  return appWindowColorsCheckbox.checked ? windowColorStyle(windowAccent) : null;
}

/** Show the colours that belong to the state of the boxes, the accent colour of Windows and the time, and paint the window. */
function showCurrentColors(): void {
  const borrowed = borrowedStyle();
  follower.sync(borrowed !== null, borrowed ?? readAppStyle());
  applyAppTheme();
}

/** The colour cycle moves on: show the new colours, tell the cards and wait for the next step. */
function cycleStep(): void {
  cycleTimer = null;
  showCurrentColors();
  tellListeners(true);
  scheduleCycleStep();
}

/** Wait for the next step of the colour cycle (the timer of the step before is dropped); nothing while the cycle is off. */
function scheduleCycleStep(): void {
  if (cycleTimer !== null) clearTimeout(cycleTimer);
  cycleTimer = cycleSince === null ? null : setTimeout(cycleStep, msToNextStep(cycleSince, Date.now()));
}

/** Turn the colour cycle off (the box and the timer); the colours are not repainted here. */
function stopColorCycle(): void {
  cycleSince = null;
  appColorCycleCheckbox.checked = false;
  scheduleCycleStep();
}

/**
 * Write saved values into the sliders and paint the window with them.
 * @param style the user's own saved colours
 * @param useWindowColors whether the window shows the colours of Windows instead
 * @param accent the accent colour of Windows (`RRGGBBAA`), or null when unknown
 * @param colorCycleSince when the colour cycle started, null while it is off (it wins over the Windows colours)
 */
export function showAppTheme(
  style: AppStyle,
  useWindowColors: boolean,
  accent: string | null,
  colorCycleSince: number | null,
): void {
  windowAccent = accent;
  cycleSince = colorCycleSince;
  appColorCycleCheckbox.checked = colorCycleSince !== null;
  appWindowColorsCheckbox.checked = useWindowColors && colorCycleSince === null;
  follower.load(style);
  showCurrentColors();
  scheduleCycleStep();
}

/** The "Use Windows colors" box was changed: show the matching colours (ticking it ends the cycle) and tell the cards. */
export function windowColorsToggled(): void {
  if (appWindowColorsCheckbox.checked) stopColorCycle();
  showCurrentColors();
  notifyAppStyleChange();
}

/** The "Color cycle" box was changed: start the cycle at the colour on the slider (turning it on ends the Windows colours) or end it, and tell the cards. */
export function colorCycleToggled(): void {
  const on = appColorCycleCheckbox.checked;
  if (on) appWindowColorsCheckbox.checked = false;
  cycleSince = on ? Date.now() : null;
  showCurrentColors();
  scheduleCycleStep();
  notifyAppStyleChange();
}

/**
 * Windows reported another accent colour; the window and the cards follow it while the box is ticked.
 * @param accent the new accent colour (`RRGGBBAA`), or null when Windows gave none
 */
export function setWindowAccent(accent: string | null): void {
  windowAccent = accent;
  if (!appWindowColorsCheckbox.checked) return;
  showCurrentColors();
  notifyAppStyleChange();
}

/** Turn the Windows colours and the colour cycle off and restore the default colours. */
export function resetAppColors(): void {
  appWindowColorsCheckbox.checked = false;
  stopColorCycle();
  follower.load(APP_DEFAULT_STYLE);
  showCurrentColors();
  notifyAppStyleChange();
}
