/** What the app and the server need to know about the Discord source: its page, settings, secret and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { DISCORD_UPDATE_MIN_MS } from "./intervals";
import { DISCORD_TOKEN_PATTERN, DiscordCardSchema } from "./model";

export const discordSource = {
  templateDir: "discord",
  cardSchema: DiscordCardSchema,
  settingKeys: ["discordGuildId", "discordChannelId"],
  refresh: { everyMs: DISCORD_UPDATE_MIN_MS, live: true },
  followsAppColors: false,
  secret: {
    file: "discord-token.bin",
    pattern: DISCORD_TOKEN_PATTERN,
    label: "secret.botToken",
    variable: "DISCORD_BOT_TOKEN",
    optional: false,
    address: null,
  },
  ready: (settings, hasSecret) => hasSecret && settings.discordGuildId !== "",
} as const satisfies SourceDescriptor;
