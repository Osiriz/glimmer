/**
 * The persisted fields of the Clock form (the two colour sliders, the "use the app colors" box and the
 * minimal switch): reading them as validated values and writing saved values back. While the box is
 * ticked the sliders show the colours of the app and are locked; the colours the user picked are
 * remembered, saved and come back when the box is turned off. Kept apart from options.ts so the settings
 * module can use it without an import cycle (options.ts saves the settings).
 */

import {
  clockAppColorsCheckbox,
  clockMinimalCheckbox,
  clockPrimaryRange,
  clockPrimarySwatch,
  clockSecondaryRange,
  clockSecondarySwatch,
} from "./elements";
import { createColorFollower } from "../../../renderer/colorFollowLogic";
import type { AppStyle } from "../../../shared/appearance/appTheme";
import { CLOCK_DEFAULT_STYLE } from "../model";
import type { ClockSettings } from "../settings";
import type { ClockStyle } from "../model";
import { HueSchema } from "../../../shared/appearance/cardStyle";
import { accentPalette } from "../../../shared/appearance/accentPalette";

/**
 * The colours shown in the form: the picked ones, or the ones of the app while the box is ticked.
 * @returns the two slider positions (defaults for unreadable values)
 */
export function readClockStyle(): ClockStyle {
  return {
    primary: HueSchema.catch(CLOCK_DEFAULT_STYLE.primary).parse(Number(clockPrimaryRange.value)),
    secondary: HueSchema.catch(CLOCK_DEFAULT_STYLE.secondary).parse(Number(clockSecondaryRange.value)),
  };
}

/** Paint the swatches next to the sliders in the colours of the card. */
export function updateClockSwatches(): void {
  const palette = accentPalette(readClockStyle());
  clockPrimarySwatch.style.background = palette["--primary"];
  clockSecondarySwatch.style.background = palette["--secondary"];
}

const follower = createColorFollower<ClockStyle>({
  read: readClockStyle,
  write: (style) => {
    clockPrimaryRange.value = String(style.primary);
    clockSecondaryRange.value = String(style.secondary);
    updateClockSwatches();
  },
  lock: (locked) => {
    clockPrimaryRange.disabled = locked;
    clockSecondaryRange.disabled = locked;
  },
});

/**
 * The colours the user picked, also while the colours of the app are shown (what is saved).
 * @returns the two slider positions of the user's own colours
 */
export function readClockSavedStyle(): ClockStyle {
  return follower.saved();
}

/**
 * Whether the card takes the colours of the app.
 * @returns the state of the "use the app colors" box
 */
export function readClockFollowsApp(): boolean {
  return clockAppColorsCheckbox.checked;
}

/**
 * Whether the minimal clock is picked.
 * @returns true for the variant with only the date, the time and the seconds bar
 */
export function readClockMinimal(): boolean {
  return clockMinimalCheckbox.checked;
}

/**
 * Show the colours that belong to the state of the box: the ones of the app, or the user's own.
 * @param appStyle the colours of the app
 */
export function syncClockColors(appStyle: AppStyle): void {
  follower.sync(clockAppColorsCheckbox.checked, appStyle);
}

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readClockSettings(): ClockSettings {
  const { primary, secondary } = readClockSavedStyle();
  return {
    clockHuePrimary: primary,
    clockHueSecondary: secondary,
    clockMinimal: readClockMinimal(),
    clockUseAppColors: readClockFollowsApp(),
  };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 * @param appStyle the colours of the app (shown while the card follows them)
 */
export function showClockSettings(saved: ClockSettings, appStyle: AppStyle): void {
  clockMinimalCheckbox.checked = saved.clockMinimal;
  clockAppColorsCheckbox.checked = saved.clockUseAppColors;
  follower.load({ primary: saved.clockHuePrimary, secondary: saved.clockHueSecondary });
  syncClockColors(appStyle);
}
