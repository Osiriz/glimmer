/**
 * The persisted fields of the calendar form (colour slider, "use the app color" box, theme): reading them as
 * validated values and writing saved values back. While the box is ticked the slider shows the colour of
 * the app and is locked; the colour the user picked is remembered, saved and comes back when the box is
 * turned off. Kept apart from options.ts so the settings module can use it without an import cycle (options.ts
 * saves the settings).
 */

import {
  calendarAppColorsCheckbox,
  calendarHue2Range,
  calendarHueRange,
  calendarSwatch,
  calendarSwatch2,
  calendarThemeSelect,
} from "./elements";
import { createColorFollower } from "../../../renderer/colorFollowLogic";
import { cardColorsFromApp } from "../../../shared/appearance/appTheme";
import type { AppStyle } from "../../../shared/appearance/appTheme";
import { HueSchema, CardThemeSchema } from "../../../shared/appearance/cardStyle";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { cardPalette } from "../../../sourcekit/cardPalette";
import { CALENDAR_DEFAULT_STYLE } from "../model";
import type { CalendarSettings } from "../settings";
import { showCalendarList } from "./calendarList";
import { calendarState } from "./state";

/**
 * The colours shown in the form: the picked or app colours and the theme.
 * @returns the two slider positions and theme (defaults for unreadable values)
 */
export function readCalendarStyle(): CardStyle {
  return {
    hue: HueSchema.catch(CALENDAR_DEFAULT_STYLE.hue).parse(Number(calendarHueRange.value)),
    hue2: HueSchema.catch(CALENDAR_DEFAULT_STYLE.hue2).parse(Number(calendarHue2Range.value)),
    theme: CardThemeSchema.catch(CALENDAR_DEFAULT_STYLE.theme).parse(calendarThemeSelect.value),
  };
}

/** Paint the swatches next to the colour sliders in the accent colours of the card. */
export function updateCalendarSwatch(): void {
  const palette = cardPalette(readCalendarStyle());
  calendarSwatch.style.background = palette["--accent"];
  calendarSwatch2.style.background = palette["--accent-2"];
}

const follower = createColorFollower<Pick<CardStyle, "hue" | "hue2">>({
  read: () => {
    const { hue, hue2 } = readCalendarStyle();
    return { hue, hue2 };
  },
  write: (colors) => {
    calendarHueRange.value = String(colors.hue);
    calendarHue2Range.value = String(colors.hue2);
    updateCalendarSwatch();
  },
  lock: (locked) => {
    calendarHueRange.disabled = locked;
    calendarHue2Range.disabled = locked;
  },
});

/**
 * The colours to save: the colours the user picked (also while the colours of the app are shown) and the theme.
 * @returns the two slider positions and theme
 */
export function readCalendarSavedStyle(): CardStyle {
  return { ...follower.saved(), theme: readCalendarStyle().theme };
}

/**
 * Whether the card takes the colours of the app.
 * @returns the state of the "use the app colors" box
 */
export function readCalendarFollowsApp(): boolean {
  return calendarAppColorsCheckbox.checked;
}

/**
 * Show the colours that belong to the state of the box: the ones of the app, or the user's own.
 * @param appStyle the colours of the app
 */
export function syncCalendarColors(appStyle: AppStyle): void {
  follower.sync(calendarAppColorsCheckbox.checked, cardColorsFromApp(appStyle));
}

/**
 * Read the settings from the form.
 * @returns the settings to save: the user's own colours, also while the ones of the app are shown
 */
export function readCalendarSettings(): CalendarSettings {
  const { hue, hue2, theme } = readCalendarSavedStyle();
  return {
    calendarList: calendarState.list,
    calendarHue: hue,
    calendarHue2: hue2,
    calendarTheme: theme,
    calendarUseAppColors: readCalendarFollowsApp(),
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
  calendarThemeSelect.value = saved.calendarTheme;
  calendarAppColorsCheckbox.checked = saved.calendarUseAppColors;
  follower.load({ hue: saved.calendarHue, hue2: saved.calendarHue2 });
  syncCalendarColors(appStyle);
}
