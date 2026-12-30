/**
 * View model of the Discord card: every text the template shows, derived from the card and the
 * current time (how long an activity runs, how old the newest message is). Pure and DOM-free, so
 * the template page only writes strings into elements and the logic is unit-tested.
 *
 * It imports nothing that needs zod, because the template page bundles it.
 */

import { relativeText } from "../../sourcekit/format";
import { arcPath, ROUND_TRACK } from "../../sourcekit/roundShapes";
import type { RoundStroke } from "../../sourcekit/roundShapes";
import type { DiscordActivity, DiscordServerCard, DiscordStatusValue, DiscordVoiceMember } from "./model";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** One row of the online list. */
export interface DiscordPersonView {
  readonly name: string;
  readonly avatar: string;
  readonly status: DiscordStatusValue;
  /** What the member does, or its status in words. */
  readonly text: string;
  /** How long the activity runs, for example "42m" ("" when unknown). */
  readonly elapsed: string;
  readonly voice: boolean;
}

/** One active voice channel. */
export interface DiscordVoiceView {
  readonly name: string;
  /** For example "3 in voice". */
  readonly countText: string;
  readonly members: readonly DiscordVoiceMember[];
  /** Members that are not shown ("" when all are). */
  readonly moreText: string;
  /** Someone streams with "Go Live". */
  readonly live: boolean;
}

/** The picked channel. */
export interface DiscordChannelView {
  /** For example "#general". */
  readonly name: string;
  /** For example "2 min ago" ("" without a message). */
  readonly ago: string;
  readonly author: string;
  readonly avatar: string;
  /** The message, or a note that there is none. */
  readonly text: string;
  readonly empty: boolean;
}

/** What the whole card shows. */
export interface DiscordView {
  readonly kind: "square";
  readonly name: string;
  readonly icon: string;
  /** For example "14 online". */
  readonly onlineText: string;
  /** For example "Online — 14". */
  readonly peopleTitle: string;
  readonly people: readonly DiscordPersonView[];
  readonly voice: readonly DiscordVoiceView[];
  readonly channel: DiscordChannelView | null;
  readonly live: boolean;
}

/**
 * A running time in short form.
 * @param ms the time in milliseconds (negative counts as 0)
 * @returns for example "0m", "42m", "1h", "2h 5m" or "3d"
 */
export function formatElapsed(ms: number): string {
  const value = Math.max(0, ms);
  if (value < HOUR_MS) return `${Math.floor(value / MINUTE_MS)}m`;
  if (value < DAY_MS) {
    const hours = Math.floor(value / HOUR_MS);
    const minutes = Math.floor((value % HOUR_MS) / MINUTE_MS);
    return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  }
  return `${Math.floor(value / DAY_MS)}d`;
}

/**
 * How long ago something happened.
 * @param at the time it happened (epoch ms)
 * @param now the current time (epoch ms)
 * @returns for example "just now", "5 min ago", "3 h ago" or "4 d ago"
 */
export function formatAgo(at: number, now: number): string {
  // The clocks can differ a little: a message is never from the future.
  return relativeText(Math.min(at, now), now);
}

/**
 * An activity in words.
 * @param activity the activity
 * @returns for example "Playing Valorant", "Spotify: Song title" or the custom status
 */
export function activityText(activity: DiscordActivity): string {
  switch (activity.kind) {
    case "playing":
      return `Playing ${activity.name}`;
    case "streaming":
      return `Streaming ${activity.detail ?? activity.name}`;
    case "listening":
      return activity.detail === null
        ? `Listening to ${activity.name}`
        : `${activity.name}: ${activity.detail}`;
    case "watching":
      return `Watching ${activity.name}`;
    case "competing":
      return `Competing in ${activity.name}`;
    case "custom":
      return activity.name;
    default: {
      const unreachable: never = activity.kind;
      throw new Error(`Unknown activity: ${String(unreachable)}`);
    }
  }
}

/** A status in words. */
const STATUS_TEXT: Readonly<Record<DiscordStatusValue, string>> = {
  online: "Online",
  idle: "Idle",
  dnd: "Do Not Disturb",
};

/**
 * Derive the texts of the card.
 * @param card the server card
 * @param now the current time (epoch ms)
 * @returns the view model
 */
export function buildDiscordView(card: DiscordServerCard, now: number): DiscordView {
  const people = card.people.map((person): DiscordPersonView => {
    const activity = person.activity;
    let text = STATUS_TEXT[person.status];
    if (activity) text = activityText(activity);
    else if (person.voice) text = "In a voice channel";
    return {
      name: person.name,
      avatar: person.avatar,
      status: person.status,
      text,
      elapsed: activity?.since == null ? "" : formatElapsed(now - activity.since),
      voice: person.voice,
    };
  });
  const voice = card.voice.map((channel): DiscordVoiceView => ({
    name: channel.name,
    countText: `${channel.count} in voice`,
    members: channel.members,
    moreText: channel.count > channel.members.length ? `+${channel.count - channel.members.length}` : "",
    live: channel.members.some((member) => member.live),
  }));
  const message = card.channel?.message ?? null;
  const channel: DiscordChannelView | null = card.channel
    ? {
        name: `#${card.channel.name}`,
        ago: message ? formatAgo(message.at, now) : "",
        author: message?.author ?? "",
        avatar: message?.avatar ?? "",
        text: message ? message.text : "No messages yet.",
        empty: message === null,
      }
    : null;
  return {
    kind: "square",
    name: card.name,
    icon: card.icon,
    onlineText: `${card.online} online`,
    peopleTitle: `Online — ${card.online}`,
    people,
    voice,
    channel,
    live: !card.stale,
  };
}

/** The radius of the middle of the round view's ring. */
const ROUND_RING_RADIUS = 224;

/** The width of the round view's ring. */
const ROUND_RING_WIDTH = 16;

/** One row of the round view's online list. */
export interface DiscordRoundPerson {
  readonly name: string;
  readonly avatar: string;
  readonly status: DiscordStatusValue;
  /** What the member does ("" shows the name alone, vertically centred). */
  readonly text: string;
}

/** The compact round view of the server. */
export interface DiscordRoundView {
  readonly kind: "round";
  readonly name: string;
  readonly icon: string;
  /** The first letter of the name, for the avatar without a picture. */
  readonly initial: string;
  /** For example "14 online" or "Nobody online". */
  readonly onlineText: string;
  /** Nobody is online: the list and the voice line give way. */
  readonly nobody: boolean;
  readonly people: readonly DiscordRoundPerson[];
  /** The first voice channel with someone in it ("" without one). */
  readonly voiceName: string;
  /** The people in that channel (0 without one). */
  readonly voiceCount: number;
  /** The card is outdated: only the track is lit. */
  readonly stale: boolean;
  readonly strokes: readonly RoundStroke[];
}

/**
 * Derive the compact round view from the card. It does not depend on the time: the ring shows the share
 * of the members that are online, the list the first online members and their activities.
 * @param card the server card
 * @returns the round view model
 */
export function buildDiscordRoundView(card: DiscordServerCard): DiscordRoundView {
  const nobody = card.online === 0;
  const voiceChannel = card.voice.find((channel) => channel.count > 0) ?? null;
  const people = card.people.slice(0, 3).map((person): DiscordRoundPerson => {
    const text = person.activity ? activityText(person.activity) : person.voice ? "In a voice channel" : "";
    return { name: person.name, avatar: person.avatar, status: person.status, text };
  });
  const strokes: RoundStroke[] = [
    { d: arcPath(ROUND_RING_RADIUS, 0, 360), color: ROUND_TRACK, width: ROUND_RING_WIDTH },
  ];
  if (!card.stale && card.total > 0 && card.online > 0) {
    strokes.push({
      d: arcPath(ROUND_RING_RADIUS, 0, 360 * Math.min(1, card.online / card.total)),
      color: "var(--online)",
      width: ROUND_RING_WIDTH,
    });
  }
  return {
    kind: "round",
    name: card.name,
    icon: card.icon,
    initial: card.name.slice(0, 1).toUpperCase(),
    onlineText: nobody ? "Nobody online" : `${card.online} online`,
    nobody,
    people: nobody ? [] : people,
    voiceName: nobody ? "" : (voiceChannel?.name ?? ""),
    voiceCount: nobody ? 0 : (voiceChannel?.count ?? 0),
    stale: card.stale,
    strokes,
  };
}
