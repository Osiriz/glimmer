/**
 * The persisted fields of the LibreHardwareMonitor form (host, port, the two colour
 * sliders, "use the app colors" box, theme): reading them as validated values and
 * writing saved values back. While the box is ticked the sliders show the colours
 * of the app and are locked; the colours the user picked are remembered, saved and
 * come back when the box is turned off. Kept apart from options.ts so the settings
 * module can use it without an import cycle (options.ts saves the settings).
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
import { createColorFollower } from "../../../renderer/colorFollowLogic";
import { cardColorsFromApp } from "../../../shared/appearance/appTheme";
import type { AppStyle } from "../../../shared/appearance/appTheme";
import {
  LHM_DEFAULT_PORT,
  LHM_DEFAULT_STYLE,
  LhmPortSchema,
  normalizeLhmEndpoint,
  splitLhmAddress,
} from "../model";
import type { LhmSettings } from "../settings";
import { HueSchema, CardThemeSchema } from "../../../shared/appearance/cardStyle";
import { isLoopbackHost } from "../../../sourcekit/serverUrl";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { cardPalette } from "../../../sourcekit/cardPalette";
import { lhmState } from "./state";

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

/**
 * The colours shown in the form: the picked or app colours and the theme.
 * @returns the two slider positions and theme (defaults for unreadable values)
 */
export function readLhmStyle(): CardStyle {
  return {
    hue: HueSchema.catch(LHM_DEFAULT_STYLE.hue).parse(Number(lhmHueRange.value)),
    hue2: HueSchema.catch(LHM_DEFAULT_STYLE.hue2).parse(Number(lhmHue2Range.value)),
    theme: CardThemeSchema.catch(LHM_DEFAULT_STYLE.theme).parse(lhmThemeSelect.value),
  };
}

/** Paint the swatches next to the colour sliders in the accent colours of the card. */
export function updateLhmSwatch(): void {
  const palette = cardPalette(readLhmStyle());
  lhmSwatch.style.background = palette["--accent"];
  lhmSwatch2.style.background = palette["--accent-2"];
}

const follower = createColorFollower<Pick<CardStyle, "hue" | "hue2">>({
  read: () => {
    const { hue, hue2 } = readLhmStyle();
    return { hue, hue2 };
  },
  write: (colors) => {
    lhmHueRange.value = String(colors.hue);
    lhmHue2Range.value = String(colors.hue2);
    updateLhmSwatch();
  },
  lock: (locked) => {
    lhmHueRange.disabled = locked;
    lhmHue2Range.disabled = locked;
  },
});

/**
 * The colours to save: the colours the user picked (also while the colours of the app are shown) and the theme.
 * @returns the two slider positions and theme
 */
export function readLhmSavedStyle(): CardStyle {
  return { ...follower.saved(), theme: readLhmStyle().theme };
}

/**
 * Whether the card takes the colours of the app.
 * @returns the state of the "use the app colors" box
 */
export function readLhmFollowsApp(): boolean {
  return lhmAppColorsCheckbox.checked;
}

/**
 * Show the colours that belong to the state of the box: the ones of the app, or the user's own.
 * @param appStyle the colours of the app
 */
export function syncLhmColors(appStyle: AppStyle): void {
  follower.sync(lhmAppColorsCheckbox.checked, cardColorsFromApp(appStyle));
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
  const { hue, hue2, theme } = readLhmSavedStyle();
  return {
    lhmHost: lhmHostInput.value.trim(),
    lhmPort: readLhmPort(),
    lhmHue: hue,
    lhmHue2: hue2,
    lhmTheme: theme,
    lhmUseAppColors: readLhmFollowsApp(),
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
  lhmThemeSelect.value = saved.lhmTheme;
  lhmAppColorsCheckbox.checked = saved.lhmUseAppColors;
  follower.load({ hue: saved.lhmHue, hue2: saved.lhmHue2 });
  syncLhmColors(appStyle);
  updateLhmLoginHint();
}
