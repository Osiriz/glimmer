/** What the Beszel card starts with, worked out from the saved settings: the same in the app and on the server (D116). */

import type { AppStyle } from "../../shared/appearance/appTheme";
import type { IpcArgs } from "../../shared/ipc";
import type { BeszelSettings } from "./settings";

/**
 * The arguments that recolour the running card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `beszel:setStyle`
 */
export function beszelStyle(
  saved: Pick<BeszelSettings, "beszelTheme">,
  colors: AppStyle,
): IpcArgs<"beszel:setStyle"> {
  return [colors.primary, colors.secondary, saved.beszelTheme];
}

/**
 * The arguments that start the card.
 * @param saved the saved settings
 * @param colors the colours the card shows
 * @returns the arguments of `beszel:start`
 */
export function beszelStart(
  saved: Pick<
    BeszelSettings,
    "beszelUrl" | "beszelSystem" | "beszelTheme" | "beszelLayout" | "beszelHistory"
  >,
  colors: AppStyle,
): IpcArgs<"beszel:start"> {
  return [
    saved.beszelUrl,
    saved.beszelSystem,
    ...beszelStyle(saved, colors),
    saved.beszelLayout,
    saved.beszelHistory,
  ];
}
