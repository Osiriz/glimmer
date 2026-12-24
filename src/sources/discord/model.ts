/**
 * Discord content source: the input rules (bot token, server and channel IDs), the answers of the
 * server and channel lists, and the card the template renders (a server's online members with
 * their activity, its active voice channels and the newest message of one channel).
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested in Node and shared
 * by the main process (builds the card), the renderer (form) and the template page (type-only).
 *
 * The data comes from the user's own bot through Discord's official gateway (see D34): a friends
 * list is not available to bots, so the card shows the members of one server instead.
 */

import * as z from "zod";
import { CardImage } from "../../sourcekit/cardImage";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/**
 * A bot token: three base64url parts separated by dots (user ID, timestamp, signature). The
 * bounds are generous; Discord does not document the exact lengths.
 */
export const DISCORD_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}\.[A-Za-z0-9_-]{4,16}\.[A-Za-z0-9_-]{16,128}$/;
/** A Discord ID (snowflake): a 64-bit number in decimal. */
export const DISCORD_ID_PATTERN = /^\d{15,20}$/;

/** Online members on the card at most: as many as the longest display shows (the page hides what does not fit). */
export const DISCORD_MAX_PEOPLE = 30;
/** Active voice channels on the card at most. */
export const DISCORD_MAX_VOICE_CHANNELS = 6;
/** Members shown per voice channel at most (the rest is a count). */
export const DISCORD_MAX_VOICE_MEMBERS = 12;
/** Longest name (server, channel, member) on the card. */
export const DISCORD_MAX_NAME_LENGTH = 100;
/** Longest activity text on the card. */
export const DISCORD_MAX_ACTIVITY_LENGTH = 128;
/** Longest message text on the card. */
export const DISCORD_MAX_MESSAGE_LENGTH = 300;
/** The most servers or channels a list in the form holds. */
export const DISCORD_MAX_LIST = 200;

const Count = z.number().int().nonnegative();
const Id = z.string().regex(DISCORD_ID_PATTERN);
/** A point in time, milliseconds since the epoch. */
const Time = z.number().int().nonnegative();

/** Result of the main-process token store query (no secrets). */
export const DiscordStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
});
export type DiscordStatus = z.infer<typeof DiscordStatusSchema>;

/** Why a server or channel list could not be read. A stable code; the renderer words it. */
export const DISCORD_LIST_REASONS = [
  "no-token",
  "unauthorized",
  "not-found",
  "rate-limited",
  "unreachable",
  "error",
] as const;
export type DiscordListReason = (typeof DISCORD_LIST_REASONS)[number];

/** One server or channel in a list of the form. */
export const DiscordOptionSchema = z.object({ id: Id, name: z.string().max(DISCORD_MAX_NAME_LENGTH) });
export type DiscordOption = z.infer<typeof DiscordOptionSchema>;

/** The answer of `discord:guilds` and `discord:channels`: the entries, or why there are none. */
export const DiscordListSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), items: z.array(DiscordOptionSchema).max(DISCORD_MAX_LIST) }),
  z.object({ ok: z.literal(false), reason: z.enum(DISCORD_LIST_REASONS) }),
]);
export type DiscordList = z.infer<typeof DiscordListSchema>;

/** Online states shown on the card (offline members are not listed). */
export const DiscordStatusValueSchema = z.enum(["online", "idle", "dnd"]);
export type DiscordStatusValue = z.infer<typeof DiscordStatusValueSchema>;

/** What a member is doing (Discord's activity types, custom status included). */
export const DiscordActivityKindSchema = z.enum([
  "playing",
  "streaming",
  "listening",
  "watching",
  "competing",
  "custom",
]);
export type DiscordActivityKind = z.infer<typeof DiscordActivityKindSchema>;

/** The activity shown next to a member. */
export const DiscordActivitySchema = z.object({
  kind: DiscordActivityKindSchema,
  /** The game, the app (for example "Spotify") or the custom status text. */
  name: z.string().max(DISCORD_MAX_ACTIVITY_LENGTH),
  /** More detail where it is useful (the song while listening), else null. */
  detail: z.string().max(DISCORD_MAX_ACTIVITY_LENGTH).nullable(),
  /** When it started (null when unknown or meaningless, like a song). */
  since: Time.nullable(),
});
export type DiscordActivity = z.infer<typeof DiscordActivitySchema>;

/** One row of the online list. */
export const DiscordPersonSchema = z.object({
  name: z.string().max(DISCORD_MAX_NAME_LENGTH),
  avatar: CardImage,
  status: DiscordStatusValueSchema,
  activity: DiscordActivitySchema.nullable(),
  /** The member is in a voice channel right now. */
  voice: z.boolean(),
});
export type DiscordPerson = z.infer<typeof DiscordPersonSchema>;

/** A member in a voice channel. */
export const DiscordVoiceMemberSchema = z.object({
  name: z.string().max(DISCORD_MAX_NAME_LENGTH),
  avatar: CardImage,
  muted: z.boolean(),
  deafened: z.boolean(),
  /** Streaming with "Go Live". */
  live: z.boolean(),
  video: z.boolean(),
});
export type DiscordVoiceMember = z.infer<typeof DiscordVoiceMemberSchema>;

/** A voice channel with members in it. */
export const DiscordVoiceChannelSchema = z.object({
  name: z.string().max(DISCORD_MAX_NAME_LENGTH),
  /** Members in the channel (also those that are not shown). */
  count: Count,
  members: z.array(DiscordVoiceMemberSchema).max(DISCORD_MAX_VOICE_MEMBERS),
});
export type DiscordVoiceChannel = z.infer<typeof DiscordVoiceChannelSchema>;

/** The newest message of the picked channel. */
export const DiscordMessageSchema = z.object({
  author: z.string().max(DISCORD_MAX_NAME_LENGTH),
  avatar: CardImage,
  text: z.string().max(DISCORD_MAX_MESSAGE_LENGTH),
  at: Time,
});
export type DiscordMessage = z.infer<typeof DiscordMessageSchema>;

/** The live card of a server. */
export const DiscordServerCardSchema = z.object({
  kind: z.literal("server"),
  name: z.string().max(DISCORD_MAX_NAME_LENGTH),
  icon: CardImage,
  /** Members that are not offline (bots included, as Discord counts them). */
  online: Count,
  /** All members of the server. */
  total: Count,
  voice: z.array(DiscordVoiceChannelSchema).max(DISCORD_MAX_VOICE_CHANNELS),
  /** The picked channel and its newest message (null when no channel was picked). */
  channel: z
    .object({ name: z.string().max(DISCORD_MAX_NAME_LENGTH), message: DiscordMessageSchema.nullable() })
    .nullable(),
  people: z.array(DiscordPersonSchema).max(DISCORD_MAX_PEOPLE),
  /** The connection to Discord is lost: the values are the last ones that arrived. */
  stale: z.boolean(),
});
export type DiscordServerCard = z.infer<typeof DiscordServerCardSchema>;

/** Everything the template can be asked to show. */
export const DiscordCardSchema = z.discriminatedUnion("kind", [DiscordServerCardSchema, MessageCardSchema]);
export type DiscordCard = z.infer<typeof DiscordCardSchema>;

/** A member as the service selected it, with the address of its avatar (not downloaded yet). */
export interface DiscordPersonInput extends Omit<DiscordPerson, "avatar"> {
  readonly avatarUrl: string;
}

/** A voice member as the service selected it, with the address of its avatar. */
export interface DiscordVoiceMemberInput extends Omit<DiscordVoiceMember, "avatar"> {
  readonly avatarUrl: string;
}

/** What the card is built from: the selected content with image addresses instead of images. */
export interface DiscordSelection {
  readonly name: string;
  readonly iconUrl: string;
  readonly online: number;
  readonly total: number;
  readonly voice: readonly {
    readonly name: string;
    readonly count: number;
    readonly members: readonly DiscordVoiceMemberInput[];
  }[];
  readonly channel: {
    readonly name: string;
    readonly message: (Omit<DiscordMessage, "avatar"> & { readonly avatarUrl: string }) | null;
  } | null;
  readonly people: readonly DiscordPersonInput[];
}

/**
 * Cut third-party text to a length the card accepts.
 * @param value the text from Discord
 * @param max the longest accepted length
 * @returns the text, shortened when it is longer than max
 */
export function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max).trimEnd();
}

/**
 * Every image address a selection needs (each once).
 * @param selection the selected content
 * @returns the addresses, without empty ones
 */
export function selectionImageUrls(selection: DiscordSelection): string[] {
  const urls = [
    selection.iconUrl,
    ...selection.voice.flatMap((channel) => channel.members.map((member) => member.avatarUrl)),
    selection.channel?.message?.avatarUrl ?? "",
    ...selection.people.map((person) => person.avatarUrl),
  ];
  return [...new Set(urls.filter((url) => url !== ""))];
}

/**
 * Assemble the card from the selection and the downloaded images.
 * @param selection the selected content
 * @param images image address → data URL (a missing image is an empty avatar)
 * @param stale whether the connection to Discord is lost
 * @returns the card for the template
 */
export function buildDiscordCard(
  selection: DiscordSelection,
  images: ReadonlyMap<string, string>,
  stale: boolean,
): DiscordServerCard {
  const image = (url: string): string => images.get(url) ?? "";
  const name = (value: string): string => clip(value, DISCORD_MAX_NAME_LENGTH);
  const message = selection.channel?.message ?? null;
  return {
    kind: "server",
    name: name(selection.name),
    icon: image(selection.iconUrl),
    online: selection.online,
    total: selection.total,
    voice: selection.voice.slice(0, DISCORD_MAX_VOICE_CHANNELS).map((channel) => ({
      name: name(channel.name),
      count: channel.count,
      members: channel.members.slice(0, DISCORD_MAX_VOICE_MEMBERS).map((member) => ({
        name: name(member.name),
        avatar: image(member.avatarUrl),
        muted: member.muted,
        deafened: member.deafened,
        live: member.live,
        video: member.video,
      })),
    })),
    channel: selection.channel
      ? {
          name: name(selection.channel.name),
          message: message
            ? {
                author: name(message.author),
                avatar: image(message.avatarUrl),
                text: clip(message.text, DISCORD_MAX_MESSAGE_LENGTH),
                at: message.at,
              }
            : null,
        }
      : null,
    people: selection.people.slice(0, DISCORD_MAX_PEOPLE).map((person) => ({
      name: name(person.name),
      avatar: image(person.avatarUrl),
      status: person.status,
      activity: person.activity
        ? {
            kind: person.activity.kind,
            name: clip(person.activity.name, DISCORD_MAX_ACTIVITY_LENGTH),
            detail:
              person.activity.detail === null
                ? null
                : clip(person.activity.detail, DISCORD_MAX_ACTIVITY_LENGTH),
            since: person.activity.since,
          }
        : null,
      voice: person.voice,
    })),
    stale,
  };
}

/**
 * The gateway intents a run needs: the server, its members, their presence and voice states,
 * and the messages with their text only when a channel is shown (the fewer privileged intents,
 * the fewer switches the user has to turn on).
 * @param withMessages whether a channel's messages are shown
 * @returns the intents bit field
 */
export function discordIntents(withMessages: boolean): number {
  const GUILDS = 1 << 0;
  const GUILD_MEMBERS = 1 << 1;
  const GUILD_VOICE_STATES = 1 << 7;
  const GUILD_PRESENCES = 1 << 8;
  const GUILD_MESSAGES = 1 << 9;
  const MESSAGE_CONTENT = 1 << 15;
  const base = GUILDS | GUILD_MEMBERS | GUILD_VOICE_STATES | GUILD_PRESENCES;
  return withMessages ? base | GUILD_MESSAGES | MESSAGE_CONTENT : base;
}
