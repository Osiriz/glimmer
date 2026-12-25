/**
 * The saved settings in the calendar form (calendars, colours): reading them as validated values and
 * showing them. Kept apart from options.ts so the settings module can use it without an import cycle (options.ts saves
 * the settings).
 */

import {
  calendarAppColorsCheckbox,
  calendarHue2Range,
  calendarHueRange,
  calendarSwatch,
  calendarSwatch2,
  calendarThemeSelect,
} from "./elements";
import type { AppStyle } from "../../../shared/appearance/appTheme";
import { createCardColors } from "../../../sourcekit/options/cardColors";
import { CALENDAR_DEFAULT_STYLE } from "../model";
import type { CalendarSettings } from "../settings";
import { showCalendarList } from "./calendarList";
import { calendarState } from "./state";

/** The colours of the form. */
export const calendarColors = createCardColors(
  {
    hueRange: calendarHueRange,
    hue2Range: calendarHue2Range,
    themeSelect: calendarThemeSelect,
    appColorsCheckbox: calendarAppColorsCheckbox,
    swatch: calendarSwatch,
    swatch2: calendarSwatch2,
  },
  CALENDAR_DEFAULT_STYLE,
);

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readCalendarSettings(): CalendarSettings {
  const { hue, hue2, theme } = calendarColors.saved();
  return {
    calendarList: calendarState.list,
    calendarHue: hue,
    calendarHue2: hue2,
    calendarTheme: theme,
    calendarUseAppColors: calendarColors.followsApp(),
  };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 * @param appStyle the colours of the app (shown while the card follows them)
 */
export function showCalendarSettings(saved: CalendarSettings, appStyle: AppStyle): void {
  calendarState.list = saved.calendarList;
  showCalendarList(saved.calendarList);
  calendarColors.show(
    { hue: saved.calendarHue, hue2: saved.calendarHue2, theme: saved.calendarTheme },
    saved.calendarUseAppColors,
    appStyle,
  );
}
