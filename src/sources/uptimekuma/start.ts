/** What the Uptime Kuma card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { AppStyle } from "../../shared/appearance/appTheme";
import type { IpcArgs } from "../../shared/ipc";
import type { UptimekumaSettings } from "./settings";

/**
 * The arguments that recolour the running card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `uptimekuma:setStyle`
 */
export function uptimekumaStyle(
  saved: Pick<UptimekumaSettings, "uptimekumaTheme">,
  colors: AppStyle,
): IpcArgs<"uptimekuma:setStyle"> {
  return [colors.primary, colors.secondary, saved.uptimekumaTheme];
}

/**
 * The arguments that start the card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `uptimekuma:start`
 */
export function uptimekumaStart(
  saved: Pick<UptimekumaSettings, "uptimekumaUrl" | "uptimekumaTheme">,
  colors: AppStyle,
): IpcArgs<"uptimekuma:start"> {
  return [saved.uptimekumaUrl, ...uptimekumaStyle(saved, colors)];
}
