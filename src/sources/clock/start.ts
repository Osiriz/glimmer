/** What the Clock card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { AppStyle } from "../../shared/appearance/appTheme";
import type { IpcArgs } from "../../shared/ipc";
import type { ClockSettings } from "./settings";

/**
 * The arguments that start the clock, and those that recolour the running one: they are the same.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `clock:start` and `clock:setStyle`
 */
export function clockStyle(
  saved: Pick<ClockSettings, "clockMinimal">,
  colors: AppStyle,
): IpcArgs<"clock:setStyle"> {
  return [colors.primary, colors.secondary, saved.clockMinimal];
}
