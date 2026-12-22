/**
 * The saved settings in the Discord form: reading and showing them. Kept apart from options.ts so the settings module
 * can use it without an import cycle (options.ts saves the settings).
 */

import { showDiscordSelection } from "./selects";
import type { DiscordSettings } from "../settings";
import { discordState } from "./state";

/**
 * Read the settings from the form.
 * @returns the settings to save
 */
export function readDiscordSettings(): DiscordSettings {
  return { discordGuildId: discordState.guildId, discordChannelId: discordState.channelId };
}

/**
 * Show saved settings in the form.
 * @param saved the saved settings
 */
export function showDiscordSettings(saved: DiscordSettings): void {
  showDiscordSelection(saved.discordGuildId, saved.discordChannelId);
}
