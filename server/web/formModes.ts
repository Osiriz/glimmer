/**
 * The sources the configuration page has a form for, and their groups in the dropdown. The form of a source is in its
 * folder `sources/<name>/`; `ui/sourceForms.ts` puts them together.
 */

import type { MessageKey } from "../../src/shared/i18n/messages";
import type { ServerScreenMode } from "../src/sources/sourceTable";

/** Every source the server offers (a test compares the two). */
export type FormMode = Exclude<ServerScreenMode, "mediaplayer">;

/** The groups of the content dropdown, like the Windows app's; a source that is not offered is left out. */
export const SOURCE_GROUPS: readonly { readonly label: MessageKey; readonly modes: readonly FormMode[] }[] = [
  { label: "web.groupThisServer", modes: ["clock", "gallery", "lhm"] },
  { label: "content.groupWeb", modes: ["website", "weather", "rss", "calendar"] },
  { label: "content.groupAccounts", modes: ["steam", "discord", "openrouter"] },
  {
    label: "content.groupHomeNetwork",
    modes: ["unraid", "pihole", "adguardhome", "uptimekuma", "customapi"],
  },
];
