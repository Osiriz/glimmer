/**
 * The state of one watched server, built from gateway events: its name and icon, channels,
 * members, the presences of everyone who is not offline, the voice states and the newest message
 * of the picked channel. `selection()` turns it into what the card shows (who is listed, in which
 * order, which voice channels).
 *
 * Pure (no timers, no network): the service feeds it events and REST answers, so every rule is
 * unit-tested with plain payloads. Events of other servers and payloads that do not parse are
 * ignored.
 */

import * as z from "zod";
import {
  DISCORD_ID_PATTERN,
  DISCORD_MAX_PEOPLE,
  DISCORD_MAX_VOICE_CHANNELS,
  DISCORD_MAX_VOICE_MEMBERS,
} from "../model";
import type {
  DiscordActivity,
  DiscordActivityKind,
  DiscordPersonInput,
  DiscordSelection,
  DiscordStatusValue,
  DiscordVoiceMemberInput,
} from "../model";
import {
  CHANNEL_TYPE,
  guildIconUrl,
  lenientArray,
  memberAvatarUrl,
  WireChannelSchema,
  WireGuildSchema,
  WireMemberSchema,
  WireMessageSchema,
  WirePresenceSchema,
  WireUserSchema,
  WireVoiceStateSchema,
} from "./wire";
import type { WireActivity, WireMember, WireMessage, WireUser } from "./wire";

const Id = z.string().regex(DISCORD_ID_PATTERN);
const InGuild = z.object({ guild_id: Id });
const ReadySchema = z.object({ guilds: lenientArray(z.object({ id: Id })) });
const GuildDeleteSchema = z.object({ id: Id, unavailable: z.boolean().optional().catch(undefined) });
const GuildUpdateSchema = WireGuildSchema.pick({ id: true, name: true, icon: true });
const MemberEventSchema = WireMemberSchema.extend({ user: WireUserSchema });
const MemberRemoveSchema = z.object({ user: WireUserSchema });
const MembersChunkSchema = z.object({ members: lenientArray(WireMemberSchema) }).catch({ members: [] });
const MessageDeleteSchema = z.object({ id: Id, channel_id: Id });
const MessageDeleteBulkSchema = z.object({ ids: z.array(z.string()).catch([]), channel_id: Id });

/** Message types shown on the card: a normal message and a reply (no joins, pins, boosts…). */
const SHOWN_MESSAGE_TYPES: ReadonlySet<number> = new Set([0, 19]);

/** Discord's activity type numbers. */
const ACTIVITY_KINDS: Readonly<Record<number, DiscordActivityKind>> = {
  0: "playing",
  1: "streaming",
  2: "listening",
  3: "watching",
  4: "custom",
  5: "competing",
};
/** Which activity is shown when a member has several (lower first). */
const ACTIVITY_RANK: Readonly<Record<DiscordActivityKind, number>> = {
  streaming: 0,
  playing: 1,
  competing: 2,
  watching: 3,
  listening: 4,
  custom: 5,
};
/** The status values that count as online. */
const ONLINE_STATES: ReadonlySet<string> = new Set(["online", "idle", "dnd"]);

/** What is known about a member. */
interface MemberRecord {
  readonly user: WireUser;
  readonly nick: string | null;
  /** The avatar set for this server (null: the user's own). */
  readonly avatar: string | null;
}

interface VoiceRecord {
  readonly channelId: string;
  readonly muted: boolean;
  readonly deafened: boolean;
  readonly live: boolean;
  readonly video: boolean;
}

interface ChannelRecord {
  readonly name: string;
  readonly type: number;
  readonly position: number;
}

/** The newest message of the picked channel, ready for the card. */
interface MessageRecord {
  readonly id: string;
  readonly author: string;
  readonly avatarUrl: string;
  readonly text: string;
  readonly at: number;
}

/**
 * The activity a member shows on the card.
 * @param activities the activities of the presence
 * @returns the most telling one (a stream before a game, a game before music, music before a
 *   custom status), or null when none has a usable text
 */
export function pickActivity(activities: readonly WireActivity[]): DiscordActivity | null {
  let best: DiscordActivity | null = null;
  for (const activity of activities) {
    const kind = ACTIVITY_KINDS[activity.type];
    if (!kind) continue;
    let candidate: DiscordActivity | null;
    if (kind === "custom") {
      // A custom status is "{emoji} {state}"; only a standard emoji has a character to show.
      const emoji = activity.emoji && activity.emoji.id === null ? (activity.emoji.name ?? "") : "";
      const text = [emoji, activity.state ?? ""].filter((part) => part !== "").join(" ");
      candidate = text === "" ? null : { kind, name: text, detail: null, since: null };
    } else if (activity.name === "") {
      candidate = null;
    } else {
      const detail = kind === "streaming" || kind === "listening" ? activity.details : null;
      // The running time of a song says nothing; a game's or a stream's does.
      const since = kind === "listening" ? null : (activity.timestamps?.start ?? activity.created_at ?? null);
      candidate = { kind, name: activity.name, detail, since };
    }
    if (candidate && (best === null || ACTIVITY_RANK[candidate.kind] < ACTIVITY_RANK[best.kind])) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Where a person goes in the online list: doing something (a game, music, voice) first, then by
 * status.
 * @param person the row
 * @returns the rank (lower first)
 */
function personRank(person: DiscordPersonInput): number {
  if ((person.activity && person.activity.kind !== "custom") || person.voice) return 0;
  return { online: 1, idle: 2, dnd: 3 }[person.status];
}

/**
 * Whether a message ID is newer than another (IDs are snowflakes, ordered by time).
 * @param id the candidate
 * @param than the current one
 * @returns true when id is newer
 */
function isNewer(id: string, than: string): boolean {
  return BigInt(id) > BigInt(than);
}

/** The state of one server, see the module comment. */
export class GuildState {
  readonly guildId: string;
  readonly channelId: string | null;
  /** The server data arrived (GUILD_CREATE) and is current. */
  available = false;
  /** The bot is not (or no longer) in the server. */
  missing = false;
  /** The newest message has to be read again through REST (start, new session, the shown one was deleted). */
  messageWanted: boolean;
  private name = "";
  private iconUrl = "";
  private total = 0;
  private readonly channels = new Map<string, ChannelRecord>();
  private readonly members = new Map<string, MemberRecord>();
  private readonly presences = new Map<
    string,
    { readonly status: DiscordStatusValue; readonly activity: DiscordActivity | null }
  >();
  private readonly voice = new Map<string, VoiceRecord>();
  private message: MessageRecord | null = null;
  /** The message shown when a new session began: it may have been edited or deleted in the gap. */
  private outdatedId: string | null = null;

  /**
   * @param guildId the watched server
   * @param channelId the channel whose newest message is shown (null: none)
   */
  constructor(guildId: string, channelId: string | null) {
    this.guildId = guildId;
    this.channelId = channelId;
    this.messageWanted = channelId !== null;
  }

  /**
   * Fold one gateway event into the state.
   * @param type the event name
   * @param data the event payload
   * @returns whether the state changed (the card may have to be rebuilt)
   */
  apply(type: string, data: unknown): boolean {
    switch (type) {
      case "READY":
        return this.ready(data);
      case "GUILD_CREATE":
        return this.guildCreate(data);
      case "GUILD_UPDATE":
        return this.guildUpdate(data);
      case "GUILD_DELETE":
        return this.guildDelete(data);
      case "CHANNEL_CREATE":
      case "CHANNEL_UPDATE":
      case "CHANNEL_DELETE":
        return this.channel(type, data);
      case "GUILD_MEMBER_ADD":
      case "GUILD_MEMBER_UPDATE":
        return this.memberEvent(type, data);
      case "GUILD_MEMBER_REMOVE":
        return this.memberRemove(data);
      case "GUILD_MEMBERS_CHUNK":
        return this.membersChunk(data);
      case "PRESENCE_UPDATE":
        return this.inGuild(data) && this.presence(data);
      case "VOICE_STATE_UPDATE":
        return this.inGuild(data) && this.voiceState(data);
      case "MESSAGE_CREATE":
      case "MESSAGE_UPDATE":
        return this.inGuild(data) && this.messageEvent(type, data);
      case "MESSAGE_DELETE":
      case "MESSAGE_DELETE_BULK":
        return this.messageDelete(type, data);
      default:
        return false;
    }
  }

  /**
   * Show a message read through REST (the newest of the channel when the card starts).
   * @param message the message, or null when the channel has none
   * @returns whether the shown message changed
   */
  setLatestMessage(message: WireMessage | null): boolean {
    this.messageWanted = false;
    const outdated = this.message !== null && this.message.id === this.outdatedId;
    this.outdatedId = null;
    if (message === null) {
      if (this.message === null) return false;
      this.message = null;
      return true;
    }
    // What was read replaces an outdated message even when it is older; one that arrived live meanwhile stays.
    if (outdated) this.message = null;
    return this.showMessage(message, false) || outdated;
  }

  /**
   * Members that are online or in voice but whose name the gateway has not sent (large servers).
   * @returns up to 100 user IDs
   */
  unknownMemberIds(): string[] {
    const ids = new Set([...this.presences.keys(), ...this.voice.keys()]);
    return [...ids].filter((id) => !this.members.has(id)).slice(0, 100);
  }

  /**
   * What the card shows right now.
   * @returns the selection (avatars as addresses)
   */
  selection(): DiscordSelection {
    const people: DiscordPersonInput[] = [];
    for (const [id, presence] of this.presences) {
      const member = this.members.get(id);
      if (!member || member.user.bot) continue;
      people.push({
        name: this.displayName(member),
        avatarUrl: memberAvatarUrl(this.guildId, member.user, member.avatar),
        status: presence.status,
        activity: presence.activity,
        voice: this.voice.has(id),
      });
    }
    people.sort((a, b) => personRank(a) - personRank(b) || a.name.localeCompare(b.name));

    const byChannel = new Map<string, DiscordVoiceMemberInput[]>();
    for (const [id, state] of this.voice) {
      const member = this.members.get(id);
      const list = byChannel.get(state.channelId) ?? [];
      list.push({
        name: member ? this.displayName(member) : "Unknown member",
        avatarUrl: memberAvatarUrl(
          this.guildId,
          member?.user ?? { id, avatar: null },
          member?.avatar ?? null,
        ),
        muted: state.muted,
        deafened: state.deafened,
        live: state.live,
        video: state.video,
      });
      byChannel.set(state.channelId, list);
    }
    const voice = [...byChannel]
      .map(([channelId, members]) => ({ channel: this.channels.get(channelId), members }))
      .filter(
        (entry): entry is { channel: ChannelRecord; members: DiscordVoiceMemberInput[] } =>
          entry.channel !== undefined,
      )
      .toSorted((a, b) => a.channel.position - b.channel.position)
      .slice(0, DISCORD_MAX_VOICE_CHANNELS)
      .map(({ channel, members }) => ({
        name: channel.name,
        count: members.length,
        members: members.toSorted((a, b) => a.name.localeCompare(b.name)).slice(0, DISCORD_MAX_VOICE_MEMBERS),
      }));

    const channel =
      this.channelId === null
        ? null
        : {
            name: this.channels.get(this.channelId)?.name ?? "channel",
            message: this.message && {
              author: this.message.author,
              avatarUrl: this.message.avatarUrl,
              text: this.message.text,
              at: this.message.at,
            },
          };

    return {
      name: this.name,
      iconUrl: this.iconUrl,
      online: this.presences.size,
      total: this.total,
      voice,
      channel,
      people: people.slice(0, DISCORD_MAX_PEOPLE),
    };
  }

  /**
   * READY: a new session. Everything arrives again with GUILD_CREATE; the message stays until the newest one was read.
   * @param data the READY payload
   * @returns true
   */
  private ready(data: unknown): boolean {
    this.available = false;
    this.channels.clear();
    this.members.clear();
    this.presences.clear();
    this.voice.clear();
    // Messages of the gap between two sessions are not sent again: the newest one has to be read.
    this.messageWanted = this.channelId !== null;
    this.outdatedId = this.message?.id ?? null;
    const parsed = ReadySchema.safeParse(data);
    this.missing = parsed.success && !parsed.data.guilds.some((guild) => guild.id === this.guildId);
    return true;
  }

  /**
   * GUILD_CREATE: the full server (on connect, after an outage, after the bot was added).
   * @param data the payload
   * @returns whether it was the watched server
   */
  private guildCreate(data: unknown): boolean {
    const parsed = WireGuildSchema.safeParse(data);
    if (!parsed.success || parsed.data.id !== this.guildId) return false;
    const guild = parsed.data;
    this.missing = false;
    if (guild.unavailable) {
      this.available = false;
      return true;
    }
    this.name = guild.name;
    this.iconUrl = guildIconUrl(guild.id, guild.icon);
    this.total = guild.member_count;
    this.channels.clear();
    for (const channel of guild.channels) this.setChannel(channel);
    this.members.clear();
    for (const member of guild.members) this.upsertMember(member);
    this.presences.clear();
    for (const presence of guild.presences) this.presence(presence);
    this.voice.clear();
    for (const state of guild.voice_states) this.voiceState(state);
    this.available = true;
    return true;
  }

  /**
   * GUILD_UPDATE: name or icon changed.
   * @param data the payload
   * @returns whether it was the watched server
   */
  private guildUpdate(data: unknown): boolean {
    const parsed = GuildUpdateSchema.safeParse(data);
    if (!parsed.success || parsed.data.id !== this.guildId) return false;
    this.name = parsed.data.name;
    this.iconUrl = guildIconUrl(parsed.data.id, parsed.data.icon);
    return true;
  }

  /**
   * GUILD_DELETE: an outage (unavailable) or the bot was removed.
   * @param data the payload
   * @returns whether it was the watched server
   */
  private guildDelete(data: unknown): boolean {
    const parsed = GuildDeleteSchema.safeParse(data);
    if (!parsed.success || parsed.data.id !== this.guildId) return false;
    this.available = false;
    this.missing = parsed.data.unavailable !== true;
    return true;
  }

  /**
   * CHANNEL_CREATE/UPDATE/DELETE.
   * @param type the event name
   * @param data the payload (a channel)
   * @returns whether a channel of the watched server changed
   */
  private channel(type: string, data: unknown): boolean {
    if (!this.inGuild(data)) return false;
    const parsed = WireChannelSchema.safeParse(data);
    if (!parsed.success) return false;
    if (type === "CHANNEL_DELETE") return this.channels.delete(parsed.data.id);
    this.setChannel(parsed.data);
    return true;
  }

  /**
   * GUILD_MEMBER_ADD/UPDATE.
   * @param type the event name
   * @param data the payload (a member with guild_id)
   * @returns whether it was the watched server
   */
  private memberEvent(type: string, data: unknown): boolean {
    if (!this.inGuild(data)) return false;
    const parsed = MemberEventSchema.safeParse(data);
    if (!parsed.success) return false;
    // ADD "may also be sent for users who are already members": count only new ones.
    if (type === "GUILD_MEMBER_ADD" && !this.members.has(parsed.data.user.id)) this.total += 1;
    this.upsertMember(parsed.data);
    return true;
  }

  /**
   * GUILD_MEMBER_REMOVE.
   * @param data the payload
   * @returns whether it was the watched server
   */
  private memberRemove(data: unknown): boolean {
    if (!this.inGuild(data)) return false;
    const parsed = MemberRemoveSchema.safeParse(data);
    if (!parsed.success) return false;
    const id = parsed.data.user.id;
    this.members.delete(id);
    this.presences.delete(id);
    this.voice.delete(id);
    this.total = Math.max(0, this.total - 1);
    return true;
  }

  /**
   * GUILD_MEMBERS_CHUNK: the answer to a member request.
   * @param data the payload
   * @returns whether a member of the watched server arrived
   */
  private membersChunk(data: unknown): boolean {
    if (!this.inGuild(data)) return false;
    const { members } = MembersChunkSchema.parse(data);
    for (const member of members) this.upsertMember(member);
    return members.length > 0;
  }

  /**
   * A presence (from GUILD_CREATE or PRESENCE_UPDATE).
   * @param data the presence
   * @returns whether it parsed
   */
  private presence(data: unknown): boolean {
    const parsed = WirePresenceSchema.safeParse(data);
    if (!parsed.success) return false;
    const { user, status, activities } = parsed.data;
    // The user in a presence is partial; it fills in what is not known yet.
    this.mergeUser(user);
    if (ONLINE_STATES.has(status)) {
      this.presences.set(user.id, {
        status: status as DiscordStatusValue,
        activity: pickActivity(activities),
      });
    } else {
      this.presences.delete(user.id);
    }
    return true;
  }

  /**
   * A voice state (from GUILD_CREATE or VOICE_STATE_UPDATE).
   * @param data the voice state
   * @returns whether it parsed
   */
  private voiceState(data: unknown): boolean {
    const parsed = WireVoiceStateSchema.safeParse(data);
    if (!parsed.success) return false;
    const state = parsed.data;
    if (state.member?.user) this.upsertMember(state.member);
    if (state.channel_id === null) {
      this.voice.delete(state.user_id);
    } else {
      this.voice.set(state.user_id, {
        channelId: state.channel_id,
        muted: state.mute || state.self_mute,
        deafened: state.deaf || state.self_deaf,
        live: state.self_stream,
        video: state.self_video,
      });
    }
    return true;
  }

  /**
   * MESSAGE_CREATE/UPDATE in the picked channel.
   * @param type the event name
   * @param data the message
   * @returns whether the shown message changed
   */
  private messageEvent(type: string, data: unknown): boolean {
    const parsed = WireMessageSchema.safeParse(data);
    if (!parsed.success || parsed.data.channel_id !== this.channelId) return false;
    return this.showMessage(parsed.data, type === "MESSAGE_UPDATE");
  }

  /**
   * MESSAGE_DELETE/MESSAGE_DELETE_BULK: when the shown message goes, the next newest is wanted.
   * @param type the event name
   * @param data the payload
   * @returns whether the shown message was deleted
   */
  private messageDelete(type: string, data: unknown): boolean {
    const shown = this.message;
    if (!shown) return false;
    let deleted = false;
    if (type === "MESSAGE_DELETE") {
      const parsed = MessageDeleteSchema.safeParse(data);
      deleted = parsed.success && parsed.data.channel_id === this.channelId && parsed.data.id === shown.id;
    } else {
      const parsed = MessageDeleteBulkSchema.safeParse(data);
      deleted =
        parsed.success && parsed.data.channel_id === this.channelId && parsed.data.ids.includes(shown.id);
    }
    if (!deleted) return false;
    this.message = null;
    this.messageWanted = true;
    return true;
  }

  /**
   * Show a message when it is the newest (or an edit of the shown one).
   * @param message the message
   * @param edit whether it is an edit (only the shown message is updated then)
   * @returns whether the shown message changed
   */
  private showMessage(message: WireMessage, edit: boolean): boolean {
    if (!SHOWN_MESSAGE_TYPES.has(message.type)) return false;
    const at = Date.parse(message.timestamp);
    if (!Number.isFinite(at) || at < 0) return false;
    const shown = this.message;
    if (edit ? shown?.id !== message.id : shown !== null && !isNewer(message.id, shown.id)) return false;
    const known = this.members.get(message.author.id);
    const nick = message.member?.nick ?? known?.nick ?? null;
    const avatar = message.member?.avatar ?? known?.avatar ?? null;
    this.message = {
      id: message.id,
      author: nick ?? message.author.global_name ?? message.author.username ?? "Unknown member",
      avatarUrl: memberAvatarUrl(this.guildId, message.author, avatar),
      text: this.messageText(message),
      at,
    };
    return true;
  }

  /**
   * The text of a message for the card: mentions, channels and custom emoji in readable form,
   * line breaks as spaces, and a word for a message without text.
   * @param message the message
   * @returns the text
   */
  private messageText(message: WireMessage): string {
    const mentioned = new Map(message.mentions.map((user) => [user.id, user]));
    const text = message.content
      .replace(/<@!?(\d+)>/g, (_match, id: string) => {
        const member = this.members.get(id);
        const user = member?.user ?? mentioned.get(id);
        const name = member?.nick ?? user?.global_name ?? user?.username;
        return `@${name ?? "unknown"}`;
      })
      .replace(/<@&\d+>/g, "@role")
      .replace(/<#(\d+)>/g, (_match, id: string) => `#${this.channels.get(id)?.name ?? "channel"}`)
      .replace(/<a?:(\w+):\d+>/g, ":$1:")
      .replace(/\s+/g, " ")
      .trim();
    if (text !== "") return text;
    if (message.attachments.length > 0) return "Sent an attachment";
    const sticker = message.sticker_items?.[0]?.name;
    if (sticker) return `Sticker: ${sticker}`;
    if (message.embeds.length > 0) return "Sent an embed";
    return "";
  }

  /**
   * The name a member is shown with: the server nickname, the display name, the user name.
   * @param member the member
   * @returns the name
   */
  private displayName(member: MemberRecord): string {
    return member.nick ?? member.user.global_name ?? member.user.username ?? "Unknown member";
  }

  /**
   * Store a member that comes with its user.
   * @param member the member
   */
  private upsertMember(member: WireMember): void {
    if (!member.user) return;
    this.members.set(member.user.id, { user: member.user, nick: member.nick, avatar: member.avatar });
  }

  /**
   * Fill in the user fields a (partial) presence carries.
   * @param user the user of the presence
   */
  private mergeUser(user: WireUser): void {
    const known = this.members.get(user.id);
    if (!known) {
      // Without a name the member cannot be listed; the service asks for it (op 8).
      if (user.username !== null) this.members.set(user.id, { user, nick: null, avatar: null });
      return;
    }
    // An absent field cannot be told from a cleared one here: only the fields that came along are taken.
    this.members.set(user.id, {
      ...known,
      user: {
        id: user.id,
        username: user.username ?? known.user.username,
        global_name: user.global_name ?? known.user.global_name,
        avatar: user.avatar ?? known.user.avatar,
        bot: known.user.bot || user.bot,
      },
    });
  }

  /**
   * Store a channel (only the kinds the card uses: text for the message, voice and stage).
   * @param channel the channel
   * @param channel.id the channel ID
   * @param channel.type the channel type
   * @param channel.name the name
   * @param channel.position the position in the server's list
   */
  private setChannel(channel: {
    readonly id: string;
    readonly type: number;
    readonly name: string | null;
    readonly position: number;
  }): void {
    const used: readonly number[] = [
      CHANNEL_TYPE.text,
      CHANNEL_TYPE.announcement,
      CHANNEL_TYPE.voice,
      CHANNEL_TYPE.stage,
    ];
    if (!used.includes(channel.type)) return;
    this.channels.set(channel.id, {
      name: channel.name ?? "",
      type: channel.type,
      position: channel.position,
    });
  }

  /**
   * Whether an event belongs to the watched server.
   * @param data the payload
   * @returns true when its guild_id is the watched server
   */
  private inGuild(data: unknown): boolean {
    const parsed = InGuild.safeParse(data);
    return parsed.success && parsed.data.guild_id === this.guildId;
  }
}
