/**
 * The saved settings in the Custom API form (cards, colours): reading them as validated values and showing them. Kept
 * apart from options.ts so the settings module can use it without an import cycle (options.ts saves the settings).
 */

import type { AppStyle } from "../../../shared/appearance/appTheme";
import { createCardColors } from "../../../sourcekit/options/cardColors";
import { CUSTOMAPI_DEFAULT_STYLE } from "../model";
import type { CustomapiSettings } from "../settings";
import { setupSummary } from "../summary";
import {
  customapiAppColorsCheckbox,
  customapiHue2Range,
  customapiHueRange,
  customapiSummary,
  customapiSwatch,
  customapiSwatch2,
  customapiThemeSelect,
} from "./elements";
import { customapiState } from "./state";

/** The colours of the form. */
export const customapiColors = createCardColors(
  {
    hueRange: customapiHueRange,
    hue2Range: customapiHue2Range,
    themeSelect: customapiThemeSelect,
    appColorsCheckbox: customapiAppColorsCheckbox,
    swatch: customapiSwatch,
    swatch2: customapiSwatch2,
  },
  CUSTOMAPI_DEFAULT_STYLE,
);

/** Say in the form what is set up. */
export function showCustomapiSummary(): void {
  customapiSummary.textContent = setupSummary(customapiState.hasConnection ? customapiState.setup : null);
}

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readCustomapiSettings(): CustomapiSettings {
  const { hue, hue2, theme } = customapiColors.saved();
  return {
    customapiSetup: customapiState.setup,
    customapiHue: hue,
    customapiHue2: hue2,
    customapiTheme: theme,
    customapiUseAppColors: customapiColors.followsApp(),
  };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 * @param appStyle the colours of the app (shown while the card follows them)
 */
export function showCustomapiSettings(saved: CustomapiSettings, appStyle: AppStyle): void {
  customapiState.setup = saved.customapiSetup;
  showCustomapiSummary();
  customapiColors.show(
    { hue: saved.customapiHue, hue2: saved.customapiHue2, theme: saved.customapiTheme },
    saved.customapiUseAppColors,
    appStyle,
  );
}
