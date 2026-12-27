/** What the Discord form asks of the main process. */

import { cardBridge, invokeSource, secretBridge } from "../../../sourcekit/options/cardBridge";

export const discord = {
  ...cardBridge("discord"),
  ...secretBridge("discord"),
  // Open the template and connect to the server ("" as channel: no message shown).
  start: (guildId: string, channelId: string) => invokeSource("discord:start", guildId, channelId),
};
