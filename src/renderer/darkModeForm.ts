/**
 * The dark mode of the settings dialog (the switch and the two time fields of the "Dark mode" section): reading them
 * as a validated setting, showing a saved one, and the colour-free look of the preview while the mode is active. The
 * mode itself is applied where the frame for the panel is captured (`captureFrame` in sceneCore.ts, D74).
 */

import { DARK_PREVIEW_FILTER, darkModeFromFields, formatDayMinute } from "../shared/display/darkMode";
import type { DarkModeSetting } from "../shared/display/darkMode";
import { canvas, darkModeCheckbox, darkModeFromInput, darkModeTimes, darkModeToInput } from "./elements";
import { darkModeNow } from "./sceneCore";
import { state } from "./state";

/**
 * The dark mode the controls show. A time field that is empty or unfinished keeps the time it had.
 * @returns the switch and the two times of the day
 */
export function readDarkMode(): DarkModeSetting {
  return darkModeFromFields(
    darkModeCheckbox.checked,
    darkModeFromInput.value,
    darkModeToInput.value,
    state.darkMode,
  );
}

/** Show the preview without colour and a little darker while the dark mode is active (the panel gets exact greys). */
export function updateDarkPreview(): void {
  const filter = darkModeNow() ? DARK_PREVIEW_FILTER : "";
  if (canvas.style.filter !== filter) canvas.style.filter = filter;
}

/**
 * Put a dark mode into the controls and take it over; the preview follows.
 * @param setting the dark mode to show
 */
export function showDarkMode(setting: DarkModeSetting): void {
  state.darkMode = setting;
  darkModeCheckbox.checked = setting.enabled;
  darkModeFromInput.value = formatDayMinute(setting.from);
  darkModeToInput.value = formatDayMinute(setting.to);
  darkModeTimes.disabled = !setting.enabled;
  updateDarkPreview();
}

/** A control of the dark mode was changed: take the new setting over (a time that is not valid snaps back). */
export function darkModeChanged(): void {
  showDarkMode(readDarkMode());
}
