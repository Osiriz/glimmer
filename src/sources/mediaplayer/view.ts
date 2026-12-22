/**
 * View model of the Media player card: everything the template writes into the page (texts, the
 * state of the badge, the progress) computed from the card, DOM- and zod-free so it is unit-tested
 * in Node and the template page does not bundle the schemas.
 *
 * The running time and the clock depend on the current time: the page evaluates this on a timer and
 * only repaints when the result changed.
 */

import type { PlayerCard, PlayerStatus } from "./model";

/** The page when nothing is known about the title or the artist. */
export const UNKNOWN_TITLE = "Unknown title";

/** What the page writes for a track. */
export interface PlayerView {
  readonly status: PlayerStatus;
  /** The pill at the top left ("Now Playing", "Paused", "Stopped"). */
  readonly badgeText: string;
  /** The app that plays, "" for none. */
  readonly appText: string;
  readonly clockText: string;
  readonly title: string;
  /** "" hides the line. */
  readonly artist: string;
  /** "" hides the album pill. */
  readonly album: string;
  /** The cover data URL, "" for none (the page shows the placeholder). */
  readonly cover: string;
  /** false hides the progress bar and its times (the player gave no length). */
  readonly hasTimeline: boolean;
  readonly elapsedText: string;
  readonly remainingText: string;
  readonly totalText: string;
  /** Width of the bar and place of the knob, for example "61.3%". */
  readonly progressText: string;
}

/**
 * Where a track is at a given time: a playing track runs on from the moment its position was valid.
 * @param card the track card
 * @param nowMs the time to evaluate for, epoch ms
 * @returns the position in ms (at most the length when that is known)
 */
export function currentPositionMs(card: PlayerCard, nowMs: number): number {
  const running = card.status === "playing" ? Math.max(0, nowMs - card.asOfMs) : 0;
  const position = card.positionMs + running;
  return card.durationMs > 0 ? Math.min(position, card.durationMs) : position;
}

/**
 * A clock time.
 * @param ms the time in epoch ms
 * @returns "HH:mm" in the local time zone, 24 hour clock
 */
export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * A time in a track.
 * @param ms the time in milliseconds
 * @returns "mm:ss" ("02:18"), "h:mm:ss" from one hour on
 */
export function formatTrackTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = String(total % 60).padStart(2, "0");
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${String(minutes).padStart(2, "0")}:${seconds}`;
}

/**
 * The text of the badge for a status.
 * @param status what the player is doing
 * @returns the badge text
 */
export function badgeText(status: PlayerStatus): string {
  switch (status) {
    case "playing":
      return "Now Playing";
    case "paused":
      return "Paused";
    case "stopped":
      return "Stopped";
    default: {
      const unreachable: never = status;
      throw new Error(`Unknown status: ${String(unreachable)}`);
    }
  }
}

/**
 * Everything the page shows for a track at a given time.
 * @param card the track card
 * @param nowMs the current time in epoch ms (the clock and the running position)
 * @returns the view model
 */
export function buildPlayerView(card: PlayerCard, nowMs: number): PlayerView {
  const hasTimeline = card.durationMs > 0;
  const position = currentPositionMs(card, nowMs);
  const share = hasTimeline ? Math.min(1, position / card.durationMs) : 0;
  return {
    status: card.status,
    badgeText: badgeText(card.status),
    appText: card.app,
    clockText: formatClock(nowMs),
    title: card.title === "" ? UNKNOWN_TITLE : card.title,
    artist: card.artist,
    album: card.album,
    cover: card.cover,
    hasTimeline,
    elapsedText: hasTimeline ? formatTrackTime(position) : "",
    remainingText: hasTimeline ? `-${formatTrackTime(card.durationMs - position)}` : "",
    totalText: hasTimeline ? formatTrackTime(card.durationMs) : "",
    progressText: `${(share * 100).toFixed(1)}%`,
  };
}
