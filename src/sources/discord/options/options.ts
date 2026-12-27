/** What the app does with the Discord form: the token, the server and the channel are sent to the main process, which connects. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { DiscordStatusSchema } from "../model";
import { discord } from "./bridge";
import { discordCardForm } from "./form";

export const discordActions = cardFormActions({
  mode: "discord",
  label: "Discord",
  form: discordCardForm,
  bridge: discord,
  secret: { store: discord, status: DiscordStatusSchema, required: true, removed: "discord.tokenDeleted" },
  content: { keys: ["discordGuildId", "discordChannelId"], empty: "discord.pickServerFirst" },
  start: ({ discordGuildId, discordChannelId }) =>
    discordGuildId === "" ? null : () => discord.start(discordGuildId, discordChannelId),
});
