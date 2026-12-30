/**
 * The web pages the info texts of the settings may open in the user's browser. The main process
 * opens nothing else: a compromised renderer cannot make the app open an arbitrary address.
 */

import * as z from "zod";

/** Every address an info text links to (an exact match is required). */
export const INFO_LINK_URLS = [
  "https://github.com/LibreHardwareMonitor/LibreHardwareMonitor",
  "https://steamcommunity.com/dev/apikey",
  "https://partner.steamgames.com/doc/webapi_overview",
  "https://discord.com/developers/applications",
  "https://openrouter.ai/settings/management-keys",
  "https://openrouter.ai/docs/api-reference/overview",
  "https://open-meteo.com/",
  "https://www.geonames.org/",
  "https://www.beszel.dev/guide/user-accounts",
  "https://github.com/electron/electron",
  "https://zod.dev/",
  "https://github.com/LeagueTavern/node-windows-smtc-monitor",
  "https://www.typescriptlang.org/",
  "https://github.com/evanw/esbuild",
  "https://github.com/electron-userland/electron-builder",
  "https://vitest.dev/",
  "https://oxc.rs/docs/guide/usage/linter",
  "https://prettier.io/",
  "https://nodejs.org/",
  "https://playwright.dev/",
  "https://serialport.io/",
  "https://github.com/mathoudebine/turing-smart-screen-python",
  "https://github.com/xushouzun/TurzxOpenSource",
  "https://github.com/sgtaziz/lian-li-linux",
  "https://github.com/unawakened1986/beadapanel-python",
  "https://github.com/emaspa/InfoPanel-linux",
  "https://github.com/usausa/turing-smart-screen",
  "https://github.com/Lexonight1/thermalright-trcc-linux",
  "https://github.com/deniswsrosa/thermaltake-6inch-lcd-linux",
  "https://github.com/borferkic/corelcd-linux",
  "https://github.com/syntensa/libre-panel",
  "https://github.com/Savathun/LanScreen",
  "https://github.com/jurkovic-nikola/OpenLinkHub",
  "https://github.com/Dycool/corsair-elite-display",
] as const;

export const InfoLinkUrlSchema = z.enum(INFO_LINK_URLS);
export type InfoLinkUrl = z.infer<typeof InfoLinkUrlSchema>;

/**
 * Whether a text is one of the allowed addresses.
 * @param value anything, for example the href of a link
 * @returns true for an allowed address
 */
export function isInfoLinkUrl(value: unknown): value is InfoLinkUrl {
  return InfoLinkUrlSchema.safeParse(value).success;
}
