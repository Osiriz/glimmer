/**
 * View model of the Media player card: everything the template writes into the page (texts, the
 * state of the badge, the progress) computed from the card, DOM- and zod-free so it is unit-tested
 * in Node and the template page does not bundle the schemas.
 *
 * The running time and the clock depend on the current time: the page evaluates this on a timer and
 * only repaints when the result changed.
 */

import type { PlayerCard, PlayerStatus } from "./model";
import { formatClock } from "../../sourcekit/format";
import type { RoundStroke } from "../../sourcekit/roundShapes";
import { arcPath, roundPoint } from "../../sourcekit/roundShapes";

/** The page when nothing is known about the title or the artist. */
export const UNKNOWN_TITLE = "Unknown title";

/** What the page writes for a track. */
export interface PlayerView {
  readonly kind: "square";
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
    kind: "square",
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

/** The radius of the progress ring of the round view. */
const ROUND_RING_RADIUS = 221;

/** The width of the progress ring of the round view. */
const ROUND_RING_WIDTH = 12;

/** How many gradient pieces draw the lit part of the ring. */
const ROUND_PIECES = 120;

/** The gradient of the lit part of the ring: blue over purple to orange. */
const ROUND_STOPS: readonly (readonly [number, number, number])[] = [
  [56, 189, 248],
  [168, 85, 247],
  [251, 146, 60],
];

/** The dim base ring under the lit part. */
const ROUND_BASE: readonly string[] = ["#0000008c", "#ffffff26"];

/** The round view the template shows on the round display. */
export interface PlayerRoundView {
  readonly kind: "round";
  readonly title: string;
  /** "" hides the line. */
  readonly artist: string;
  /** The cover data URL, "" for none (the page shows the placeholder). */
  readonly cover: string;
  /** The time line ("mm:ss / mm:ss") or the state when the player gave no length. */
  readonly timeText: string;
  /** The place of the knob as an SVG point, "" without a timeline. */
  readonly knob: string;
  readonly strokes: readonly RoundStroke[];
}

/**
 * The colour of one gradient piece of the ring.
 * @param fraction the place along the lit part, 0 to 1
 * @returns the colour as an rgb() string
 */
function roundColor(fraction: number): string {
  const clamped = Math.min(1, Math.max(0, fraction));
  // The gradient has two spans (blue to purple, purple to orange); clamped in [0, 1] keeps both indexes in bounds.
  const index = clamped < 0.5 ? 0 : 1;
  const mix = clamped * 2 - index;
  const stop = ROUND_STOPS[index]!;
  const next = ROUND_STOPS[index + 1]!;
  const channel = (first: number, last: number): number => Math.round(first + (last - first) * mix);
  return `rgb(${channel(stop[0], next[0])},${channel(stop[1], next[1])},${channel(stop[2], next[2])})`;
}

/**
 * The lit part of the ring as overlapping gradient pieces with butt caps.
 * @param end the sweep of the lit part in degrees (0 to 360)
 * @returns the pieces (only pieces with a visible arc)
 */
function roundLitPieces(end: number): RoundStroke[] {
  const strokes: RoundStroke[] = [];
  const piece = (from: number, to: number, fraction: number): void => {
    const d = arcPath(ROUND_RING_RADIUS, from, to);
    if (d !== "") strokes.push({ d, color: roundColor(fraction), width: ROUND_RING_WIDTH });
  };
  piece(0, 0.5, 0);
  for (let i = 0; i < ROUND_PIECES; i++) {
    const from = (i * end) / ROUND_PIECES;
    piece(from, Math.min(end, ((i + 1.4) * end) / ROUND_PIECES), i / (ROUND_PIECES - 1));
  }
  return strokes;
}

/**
 * Everything the round page shows for a track at a given time.
 * @param card the track card
 * @param nowMs the current time in epoch ms (the running position)
 * @returns the round view model
 */
export function buildPlayerRoundView(card: PlayerCard, nowMs: number): PlayerRoundView {
  const hasTimeline = card.durationMs > 0;
  const position = currentPositionMs(card, nowMs);
  const share = hasTimeline ? Math.min(1, position / card.durationMs) : 0;
  const end = 3.6 * share * 100;
  return {
    kind: "round",
    title: card.title === "" ? UNKNOWN_TITLE : card.title,
    artist: card.artist,
    cover: card.cover,
    timeText: hasTimeline
      ? `${formatTrackTime(position)} / ${formatTrackTime(card.durationMs)}`
      : badgeText(card.status),
    knob: hasTimeline ? roundPoint(end, ROUND_RING_RADIUS) : "",
    strokes: [
      ...ROUND_BASE.map((color) => ({
        d: arcPath(ROUND_RING_RADIUS, 0, 360),
        color,
        width: ROUND_RING_WIDTH,
      })),
      ...(hasTimeline ? roundLitPieces(end) : []),
    ],
  };
}
