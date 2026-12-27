/**
 * The sources the configuration page has a form for, and their groups in the dropdown. The form of a source is in its
 * folder `sources/<name>/`; `ui/sourceForms.ts` puts them together.
 */

import type { MessageKey } from "../../src/shared/i18n/messages";
import { isOwnMode, ScreenModeSchema } from "../../src/shared/settings";
import type { ServerScreenMode, ServerSource } from "../src/sources/sourceTable";

/** Every source the server offers (a test compares the two). All own cards share the form of the Custom API. */
export type FormMode = Exclude<ServerSource, "mediaplayer">;

/** An entry of the dropdown: a source, or one of the own cards. */
export type PageMode = Exclude<ServerScreenMode, "mediaplayer">;

/**
 * The form of an entry of the dropdown.
 * @param mode the entry
 * @returns the source with the form
 */
export function formOf(mode: PageMode): FormMode {
  return isOwnMode(mode) ? "customapi" : mode;
}

/**
 * Read a mode the server names.
 * @param value the name
 * @returns the entry of the dropdown, null for one this page has no form for
 */
export function readPageMode(value: string): PageMode | null {
  const mode = ScreenModeSchema.safeParse(value).data;
  return mode === undefined || mode === "test" || mode === "mediaplayer" ? null : mode;
}

/** The groups of the content dropdown, like the Windows app's; a source that is not offered is left out. The own cards follow them. */
export const SOURCE_GROUPS: readonly { readonly label: MessageKey; readonly modes: readonly PageMode[] }[] = [
  { label: "web.groupThisServer", modes: ["clock", "gallery", "lhm"] },
  { label: "content.groupWeb", modes: ["website", "weather", "rss", "calendar"] },
  { label: "content.groupAccounts", modes: ["steam", "discord", "openrouter"] },
  {
    label: "content.groupHomeNetwork",
    modes: ["unraid", "pihole", "adguardhome", "uptimekuma"],
  },
];
