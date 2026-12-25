/**
 * The saved settings in the Uptime Kuma form (address, colours): reading them as validated values and showing them.
 * Kept apart from options.ts so the settings module can use it without an import cycle (options.ts saves the settings).
 */

import type { AppStyle } from "../../../shared/appearance/appTheme";
import { createCardColors } from "../../../sourcekit/options/cardColors";
import { UPTIMEKUMA_DEFAULT_STYLE } from "../model";
import type { UptimekumaSettings } from "../settings";
import {
  uptimekumaAppColorsCheckbox,
  uptimekumaHue2Range,
  uptimekumaHueRange,
  uptimekumaSwatch,
  uptimekumaSwatch2,
  uptimekumaThemeSelect,
  uptimekumaUrlInput,
} from "./elements";

/** The colours of the form. */
export const uptimekumaColors = createCardColors(
  {
    hueRange: uptimekumaHueRange,
    hue2Range: uptimekumaHue2Range,
    themeSelect: uptimekumaThemeSelect,
    appColorsCheckbox: uptimekumaAppColorsCheckbox,
    swatch: uptimekumaSwatch,
    swatch2: uptimekumaSwatch2,
  },
  UPTIMEKUMA_DEFAULT_STYLE,
);

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readUptimekumaSettings(): UptimekumaSettings {
  const { hue, hue2, theme } = uptimekumaColors.saved();
  return {
    uptimekumaUrl: uptimekumaUrlInput.value.trim(),
    uptimekumaHue: hue,
    uptimekumaHue2: hue2,
    uptimekumaTheme: theme,
    uptimekumaUseAppColors: uptimekumaColors.followsApp(),
  };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 * @param appStyle the colours of the app (shown while the card follows them)
 */
export function showUptimekumaSettings(saved: UptimekumaSettings, appStyle: AppStyle): void {
  uptimekumaUrlInput.value = saved.uptimekumaUrl;
  uptimekumaColors.show(
    { hue: saved.uptimekumaHue, hue2: saved.uptimekumaHue2, theme: saved.uptimekumaTheme },
    saved.uptimekumaUseAppColors,
    appStyle,
  );
}
