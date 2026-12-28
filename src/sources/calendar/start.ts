/** What the Calendar card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { AppStyle } from "../../shared/appearance/appTheme";
import type { IpcArgs } from "../../shared/ipc";
import type { CalendarSettings } from "./settings";

/**
 * The arguments that recolour the running card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `calendar:setStyle`
 */
export function calendarStyle(
  saved: Pick<CalendarSettings, "calendarTheme">,
  colors: AppStyle,
): IpcArgs<"calendar:setStyle"> {
  return [colors.primary, colors.secondary, saved.calendarTheme];
}

/**
 * The arguments that start the card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `calendar:start`
 */
export function calendarStart(
  saved: Pick<CalendarSettings, "calendarList" | "calendarTheme">,
  colors: AppStyle,
): IpcArgs<"calendar:start"> {
  return [saved.calendarList, ...calendarStyle(saved, colors)];
}
