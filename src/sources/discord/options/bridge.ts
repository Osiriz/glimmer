/** What the Discord form asks of the main process. */

import { cardBridge, invokeSource, secretBridge } from "../../../sourcekit/options/cardBridge";

export const discord = {
  ...cardBridge("discord"),
  ...secretBridge("discord"),
  // The servers the bot is in; parse the answer with DiscordListSchema.
  guilds: () => invokeSource("discord:guilds"),
  // The text channels of a server; parse the answer with DiscordListSchema.
  channels: (guildId: string) => invokeSource("discord:channels", guildId),
  // Open the template and connect to the server ("" as channel: no message shown).
  start: (guildId: string, channelId: string) => invokeSource("discord:start", guildId, channelId),
};
