/** The IPC channels of the Discord source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels, NO_ARGS, secretChannels } from "../../sourcekit/ipcSchemas";
import { DISCORD_ID_PATTERN, DISCORD_TOKEN_PATTERN } from "./model";
import { DiscordIdSettingSchema } from "./settings";

export const discordIpc = {
  ...cardChannels("discord"),
  ...secretChannels("discord", z.tuple([z.string().max(256).regex(DISCORD_TOKEN_PATTERN)])),
  // The servers the bot is in (REST, with the stored token); the answer is validated again in the renderer.
  "discord:guilds": NO_ARGS,
  // The text channels of a server.
  "discord:channels": z.tuple([z.string().regex(DISCORD_ID_PATTERN)]),
  // The server and the channel whose newest message is shown ("" = none).
  "discord:start": z.tuple([z.string().regex(DISCORD_ID_PATTERN), DiscordIdSettingSchema]),
} as const;
