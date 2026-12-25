/**
 * Which content sources the server offers. The table names
 * every screen mode of `ScreenModeSchema` except the test pattern: a source, or "unavailable" with a reason
 * code. A mode added to the schema without a row here does not compile, so the server cannot forget a source.
 */

import type { ScreenModeSetting, TemplateMode } from "../../../src/shared/settings";
import { SOURCES } from "../../../src/sources/registry";

/** The screen modes the server knows: every mode but the test pattern (a developer tool). */
export type ServerScreenMode = Exclude<ScreenModeSetting, "test">;

/**
 * Why the server does not offer a source.
 * - `windowsMediaSessions`: it needs the media sessions of Windows (technically impossible on the server).
 * - `notYetPorted`: work still to do; never a reason in a release.
 */
export type UnavailableReason = "windowsMediaSessions" | "notYetPorted";

/**
 * One row of the source table.
 * - `template`: a source of the exe (its module and its card page in `src/sources`).
 * - `page`: a source of the server alone with a card page of its own (`server/pages`): the gallery.
 * - `website`: a web page in a browser of its own.
 */
export type SourceRow =
  | { readonly kind: "template"; readonly templateDir: string }
  | { readonly kind: "page"; readonly pageDir: string }
  | { readonly kind: "website" }
  | { readonly kind: "unavailable"; readonly reason: UnavailableReason };

/**
 * The row of a card source that the server offers.
 * @param mode the card source
 * @returns the row with the folder of its page
 */
const card = (mode: TemplateMode): SourceRow => ({
  kind: "template",
  templateDir: SOURCES[mode].templateDir,
});

/** The source table. */
export const SOURCE_TABLE: Readonly<Record<ServerScreenMode, SourceRow>> = {
  clock: card("clock"),
  website: { kind: "website" },
  gallery: { kind: "page", pageDir: "gallery" },
  steam: card("steam"),
  openrouter: card("openrouter"),
  unraid: card("unraid"),
  weather: card("weather"),
  lhm: card("lhm"),
  rss: card("rss"),
  calendar: card("calendar"),
  discord: card("discord"),
  pihole: card("pihole"),
  adguardhome: card("adguardhome"),
  uptimekuma: card("uptimekuma"),
  customapi: card("customapi"),
  mediaplayer: { kind: "unavailable", reason: "windowsMediaSessions" },
};

/**
 * The modes the server offers, in the order of the table.
 * @param table the source table
 * @returns the available modes
 */
export function availableModes(
  table: Readonly<Record<ServerScreenMode, SourceRow>> = SOURCE_TABLE,
): ServerScreenMode[] {
  return (Object.keys(table) as ServerScreenMode[]).filter((mode) => table[mode].kind !== "unavailable");
}
