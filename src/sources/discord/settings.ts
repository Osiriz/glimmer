/**
 * The saved settings of the Discord source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { DISCORD_ID_PATTERN } from "./model";

/** A saved server or channel ID ("" when none is picked). */
export const DiscordIdSettingSchema = z.union([z.literal(""), z.string().regex(DISCORD_ID_PATTERN)]);

export const discordSettings = {
  // The server to show and the channel whose newest message is shown.
  discordGuildId: DiscordIdSettingSchema.default(""),
  discordChannelId: DiscordIdSettingSchema.default(""),
};

export type DiscordSettings = z.infer<z.ZodObject<typeof discordSettings>>;
