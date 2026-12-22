/**
 * The server and channel dropdowns of the Discord form: filling a <select> with options, and the
 * saved choice at startup. DOM only (element creation); which entries and which choice are decided
 * in options.ts. Kept apart from options.ts so the settings module can use it without an import
 * cycle (options.ts saves the settings).
 */

import { t } from "../../../shared/i18n/translate";
import { discordChannelSelect, discordGuildSelect } from "./elements";
import type { DiscordOption } from "../model";
import { discordState } from "./state";

/**
 * The saved choice as the only entry of a dropdown.
 * @param id the saved ID ("" when none)
 * @param name the entry's text
 * @returns the entry, or none
 */
function savedEntry(id: string, name: string): DiscordOption[] {
  return id === "" ? [] : [{ id, name }];
}

/**
 * Fill a dropdown: a first entry for "nothing picked", then the entries.
 * @param select the dropdown
 * @param items the servers or channels
 * @param selected the ID to select (the first entry when it is not in the list)
 * @param emptyLabel the text of the first entry
 * @returns the ID that is selected now ("" for the first entry)
 */
export function fillDiscordSelect(
  select: HTMLSelectElement,
  items: readonly DiscordOption[],
  selected: string,
  emptyLabel: string,
): string {
  select.replaceChildren(
    new Option(emptyLabel, ""),
    ...items.map((item) => new Option(item.name === "" ? item.id : item.name, item.id)),
  );
  const value = items.some((item) => item.id === selected) ? selected : "";
  select.value = value;
  return value;
}

/**
 * Show the saved choice before the lists were read (the dropdowns hold only it then).
 * @param guildId the saved server ID ("" when none)
 * @param channelId the saved channel ID ("" when none)
 */
export function showDiscordSelection(guildId: string, channelId: string): void {
  discordState.guildId = guildId;
  discordState.channelId = channelId;
  fillDiscordSelect(
    discordGuildSelect,
    savedEntry(guildId, t("discord.savedServer")),
    guildId,
    t("discord.noServer"),
  );
  fillDiscordSelect(
    discordChannelSelect,
    savedEntry(channelId, t("discord.savedChannel")),
    channelId,
    t("discord.noChannel"),
  );
}
