/**
 * The saved settings in the LibreHardwareMonitor form (address, colours, history graphs): reading them as validated values and
 * showing them. Kept apart from options.ts so the settings module can use it without an import cycle (options.ts saves
 * the settings).
 */

import { t } from "../../../shared/i18n/translate";
import {
  lhmAppColorsCheckbox,
  lhmHistoryCheckbox,
  lhmHostInput,
  lhmHue2Range,
  lhmHueRange,
  lhmLoginHint,
  lhmPortInput,
  lhmSwatch,
  lhmSwatch2,
  lhmThemeSelect,
} from "./elements";
import type { AppStyle } from "../../../shared/appearance/appTheme";
import {
  LHM_DEFAULT_PORT,
  LHM_DEFAULT_STYLE,
  LhmPortSchema,
  normalizeLhmEndpoint,
  splitLhmAddress,
} from "../model";
import type { LhmSettings } from "../settings";
import { isLoopbackHost } from "../../../sourcekit/serverUrl";
import { createCardColors } from "../../../sourcekit/options/cardColors";
import { lhmState } from "./state";

/** The colours of the form. */
export const lhmColors = createCardColors(
  {
    hueRange: lhmHueRange,
    hue2Range: lhmHue2Range,
    themeSelect: lhmThemeSelect,
    appColorsCheckbox: lhmAppColorsCheckbox,
    swatch: lhmSwatch,
    swatch2: lhmSwatch2,
  },
  LHM_DEFAULT_STYLE,
);

/**
 * The port field as typed: digits only (a text field, so "0x50" or "1e3" must not count).
 * @returns the number, or NaN when the field is not a plain number
 */
function portValue(): number {
  const text = lhmPortInput.value.trim();
  return /^\d{1,5}$/.test(text) ? Number(text) : Number.NaN;
}

/**
 * The port field as a number (the default when it is empty or out of range).
 * @returns the port to save
 */
export function readLhmPort(): number {
  return LhmPortSchema.catch(LHM_DEFAULT_PORT).parse(portValue());
}

/**
 * The server origin of the host and port fields.
 * @returns `http://host:port`, or null when either field is not usable
 */
export function lhmOrigin(): string | null {
  return normalizeLhmEndpoint(lhmHostInput.value, portValue());
}

/** Warn that a login to another PC over plain HTTP travels unencrypted (not for this PC or https://). */
export function updateLhmLoginHint(): void {
  const address = splitLhmAddress(lhmHostInput.value);
  lhmLoginHint.textContent =
    address === null || address.scheme === "https:" || isLoopbackHost(address.host)
      ? ""
      : t("plainHttp.login");
}

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readLhmSettings(): LhmSettings {
  const { hue, hue2, theme } = lhmColors.saved();
  return {
    lhmHost: lhmHostInput.value.trim(),
    lhmPort: readLhmPort(),
    lhmHue: hue,
    lhmHue2: hue2,
    lhmTheme: theme,
    lhmUseAppColors: lhmColors.followsApp(),
    lhmConfigured: lhmState.configured,
    lhmLayout: lhmState.layout,
    lhmHistory: lhmState.history,
  };
}

/**
 * Whether the card may be offered: it was loaded once and the fields hold an address.
 * @returns false also for an unusable port in the field, which {@link readLhmPort} replaces by the default
 */
export function isLhmOffered(): boolean {
  return lhmState.configured && lhmOrigin() !== null;
}

/**
 * Show saved settings in the form (the cards are shown by cards.ts).
 * @param saved the saved settings
 * @param appStyle the colours of the app (shown while the card follows them)
 */
export function showLhmSettings(saved: LhmSettings, appStyle: AppStyle): void {
  lhmState.configured = saved.lhmConfigured;
  lhmState.layout = saved.lhmLayout;
  lhmState.history = saved.lhmHistory;
  lhmHistoryCheckbox.checked = saved.lhmHistory;
  lhmHostInput.value = saved.lhmHost;
  lhmPortInput.value = String(saved.lhmPort);
  lhmColors.show(
    { hue: saved.lhmHue, hue2: saved.lhmHue2, theme: saved.lhmTheme },
    saved.lhmUseAppColors,
    appStyle,
  );
  updateLhmLoginHint();
}
