/** What the RSS card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { AppStyle } from "../../shared/appearance/appTheme";
import type { IpcArgs } from "../../shared/ipc";
import type { RssSettings } from "./settings";

/**
 * The arguments that recolour the running card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `rss:setStyle`
 */
export function rssStyle(saved: Pick<RssSettings, "rssTheme">, colors: AppStyle): IpcArgs<"rss:setStyle"> {
  return [colors.primary, colors.secondary, saved.rssTheme];
}

/**
 * The arguments that start the card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `rss:start`
 */
export function rssStart(
  saved: Pick<RssSettings, "rssFeeds" | "rssPageSeconds" | "rssTheme">,
  colors: AppStyle,
): IpcArgs<"rss:start"> {
  return [saved.rssFeeds, ...rssStyle(saved, colors), saved.rssPageSeconds];
}
