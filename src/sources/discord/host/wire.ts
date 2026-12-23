/**
 * The parts of Discord's objects (REST answers and gateway events) the Discord source reads, as
 * lenient Zod schemas, plus the CDN addresses of avatars and server icons.
 *
 * Only used fields are declared. A list drops a broken entry instead of failing as a whole, and
 * a missing optional field falls back to a neutral value: a change in an undocumented corner of
 * a payload degrades the card instead of breaking it (the Discord docs warn that undocumented
 * fields are unsupported).
 */

import * as z from "zod";
import { DISCORD_ID_PATTERN } from "../model";

const Id = z.string().regex(DISCORD_ID_PATTERN);
/** An image hash of Discord's CDN (`a_` marks an animated one). Anything else is treated as absent. */
const IMAGE_HASH_PATTERN = /^(?:a_)?[0-9a-f]{32}$/;
const ImageHash = z
  .string()
  .nullable()
  .optional()
  .catch(null)
  .transform((value) => (value && IMAGE_HASH_PATTERN.test(value) ? value : null));
const OptionalText = z
  .string()
  .nullable()
  .optional()
  .catch(null)
  .transform((value) => value ?? null);
const Flag = z
  .boolean()
  .optional()
  .catch(false)
  .transform((value) => value === true);

/**
 * An array whose broken entries are dropped (one odd entry must not empty a whole list).
 * @param schema the schema of one entry
 * @returns the array schema
 */
export function lenientArray<T extends z.ZodType>(schema: T) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((item) => {
        const parsed = schema.safeParse(item);
        return parsed.success ? [parsed.data as z.output<T>] : [];
      }),
    );
}

/** A user (in events it can be partial: only the ID is certain). */
export const WireUserSchema = z.object({
  id: Id,
  username: OptionalText,
  global_name: OptionalText,
  avatar: ImageHash,
  bot: Flag,
});
export type WireUser = z.infer<typeof WireUserSchema>;

/** A server member. */
export const WireMemberSchema = z.object({
  user: WireUserSchema.optional().catch(undefined),
  nick: OptionalText,
  avatar: ImageHash,
});
export type WireMember = z.infer<typeof WireMemberSchema>;

/** A channel of the server. */
export const WireChannelSchema = z.object({
  id: Id,
  type: z.number().int(),
  name: OptionalText,
  position: z
    .number()
    .int()
    .optional()
    .catch(0)
    .transform((value) => value ?? 0),
});
export type WireChannel = z.infer<typeof WireChannelSchema>;

/** An activity of a presence. */
export const WireActivitySchema = z.object({
  name: z.string().catch(""),
  type: z.number().int().catch(0),
  created_at: z.number().int().nonnegative().optional().catch(undefined),
  timestamps: z
    .object({ start: z.number().int().nonnegative().optional().catch(undefined) })
    .optional()
    .catch(undefined),
  details: OptionalText,
  state: OptionalText,
  emoji: z
    .object({ name: OptionalText, id: OptionalText })
    .nullable()
    .optional()
    .catch(null)
    .transform((value) => value ?? null),
});
export type WireActivity = z.infer<typeof WireActivitySchema>;

/** A presence (in GUILD_CREATE and PRESENCE_UPDATE). */
export const WirePresenceSchema = z.object({
  user: WireUserSchema,
  status: z.string().catch("offline"),
  activities: lenientArray(WireActivitySchema),
});
export type WirePresence = z.infer<typeof WirePresenceSchema>;

/** A voice state (in GUILD_CREATE without guild_id, and VOICE_STATE_UPDATE). */
export const WireVoiceStateSchema = z.object({
  user_id: Id,
  channel_id: Id.nullable().catch(null),
  member: WireMemberSchema.optional().catch(undefined),
  mute: Flag,
  deaf: Flag,
  self_mute: Flag,
  self_deaf: Flag,
  self_stream: Flag,
  self_video: Flag,
  suppress: Flag,
});
export type WireVoiceState = z.infer<typeof WireVoiceStateSchema>;

/** A message (REST answer and MESSAGE_CREATE/MESSAGE_UPDATE). */
export const WireMessageSchema = z.object({
  id: Id,
  channel_id: Id,
  author: WireUserSchema,
  /** The member of the author (gateway events; it carries no user there). */
  member: WireMemberSchema.optional().catch(undefined),
  content: z.string().catch(""),
  timestamp: z.string(),
  type: z.number().int().catch(0),
  attachments: z.array(z.unknown()).catch([]),
  embeds: z.array(z.unknown()).catch([]),
  sticker_items: lenientArray(z.object({ name: z.string().catch("") })).optional(),
  mentions: lenientArray(WireUserSchema),
});
export type WireMessage = z.infer<typeof WireMessageSchema>;

/** The parts of GUILD_CREATE the card needs. */
export const WireGuildSchema = z.object({
  id: Id,
  name: z.string().catch(""),
  icon: ImageHash,
  member_count: z.number().int().nonnegative().catch(0),
  unavailable: Flag,
  members: lenientArray(WireMemberSchema),
  presences: lenientArray(WirePresenceSchema),
  voice_states: lenientArray(WireVoiceStateSchema),
  channels: lenientArray(WireChannelSchema),
});
export type WireGuild = z.infer<typeof WireGuildSchema>;

/** Channel types (Discord's numbers). */
export const CHANNEL_TYPE = {
  text: 0,
  voice: 2,
  category: 4,
  announcement: 5,
  stage: 13,
} as const;

const CDN = "https://cdn.discordapp.com";
/** Avatars on the card are at most 40 px; 64 is the next size the CDN offers. */
const IMAGE_SIZE = 64;

/**
 * The avatar address of a user: their own picture or one of Discord's default ones.
 * @param user the user's ID and avatar hash
 * @param user.id the user ID
 * @param user.avatar the avatar hash (null for the default picture)
 * @returns the CDN address (a still PNG, also for animated avatars)
 */
export function userAvatarUrl(user: { readonly id: string; readonly avatar: string | null }): string {
  if (user.avatar) return `${CDN}/avatars/${user.id}/${user.avatar}.png?size=${IMAGE_SIZE}`;
  // The default picture of the current username system: (user_id >> 22) % 6.
  const index = Number((BigInt(user.id) >> 22n) % 6n);
  return `${CDN}/embed/avatars/${index}.png`;
}

/**
 * The avatar address of a member: the picture set for this server, else the user's own.
 * @param guildId the server ID
 * @param user the user's ID and avatar hash
 * @param user.id the user ID
 * @param user.avatar the avatar hash (null for the default picture)
 * @param memberAvatar the server-specific avatar hash (null when none is set)
 * @returns the CDN address
 */
export function memberAvatarUrl(
  guildId: string,
  user: { readonly id: string; readonly avatar: string | null },
  memberAvatar: string | null,
): string {
  if (memberAvatar) {
    return `${CDN}/guilds/${guildId}/users/${user.id}/avatars/${memberAvatar}.png?size=${IMAGE_SIZE}`;
  }
  return userAvatarUrl(user);
}

/**
 * The icon address of a server.
 * @param guildId the server ID
 * @param icon the icon hash (null when the server has none)
 * @returns the CDN address, or "" without an icon
 */
export function guildIconUrl(guildId: string, icon: string | null): string {
  return icon ? `${CDN}/icons/${guildId}/${icon}.png?size=${IMAGE_SIZE}` : "";
}

/**
 * Only https images from Discord's CDN may be fetched, so a manipulated payload cannot make the
 * app contact arbitrary hosts.
 * @param url the image URL
 * @returns whether the URL may be fetched
 */
export function isDiscordImageUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && hostname === "cdn.discordapp.com";
  } catch {
    return false;
  }
}
