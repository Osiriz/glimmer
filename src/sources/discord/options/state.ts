/** What the Discord form remembers besides its controls. */

export const discordState: {
  /** The server shown, "" for none (saved). */
  guildId: string;
  /** The channel whose newest message is shown, "" for none (saved). */
  channelId: string;
} = { guildId: "", channelId: "" };
