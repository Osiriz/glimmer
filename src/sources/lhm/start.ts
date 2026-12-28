/** What the LibreHardwareMonitor card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { AppStyle } from "../../shared/appearance/appTheme";
import type { IpcArgs } from "../../shared/ipc";
import type { LhmSettings } from "./settings";

/**
 * The arguments that recolour the running card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `lhm:setStyle`
 */
export function lhmStyle(saved: Pick<LhmSettings, "lhmTheme">, colors: AppStyle): IpcArgs<"lhm:setStyle"> {
  return [colors.primary, colors.secondary, saved.lhmTheme];
}

/**
 * The arguments that start the card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `lhm:start`
 */
export function lhmStart(
  saved: Pick<LhmSettings, "lhmHost" | "lhmPort" | "lhmLayout" | "lhmHistory" | "lhmTheme">,
  colors: AppStyle,
): IpcArgs<"lhm:start"> {
  return [saved.lhmHost, saved.lhmPort, ...lhmStyle(saved, colors), saved.lhmLayout, saved.lhmHistory];
}
