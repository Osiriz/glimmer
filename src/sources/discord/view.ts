/**
 * View model of the Discord card: every text the template shows, derived from the card and the
 * current time (how long an activity runs, how old the newest message is). Pure and DOM-free, so
 * the template page only writes strings into elements and the logic is unit-tested.
 *
 * Imports are type-only, so the template bundle does not pull in zod.
 */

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
  const age = Math.max(0, now - at);
  if (age < MINUTE_MS) return "just now";
  if (age < HOUR_MS) return `${Math.floor(age / MINUTE_MS)} min ago`;
  if (age < DAY_MS) return `${Math.floor(age / HOUR_MS)} h ago`;
  return `${Math.floor(age / DAY_MS)} d ago`;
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
