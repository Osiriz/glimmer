/**
 * Media player content source: the card the template shows (the track that Windows reports through
 * its System Media Transport Controls, SMTC), the rules that pick the session to show and the
 * progress arithmetic.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested in Node and shared by
 * the main process (builds the card) and the template page (renders it, type-only). There is no
 * secret and no setting: the data comes from the PC itself. Titles, artists and albums are shown on
 * the card but never logged.
 */

import * as z from "zod";
import { currentPositionMs } from "./view";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/** Longest text (title, artist, album) on the card; longer ones are cut. */
export const PLAYER_TEXT_MAX = 300;
/** Longest app name on the card. */
export const PLAYER_APP_MAX = 32;
/** Largest cover image taken over (bytes before the base64 encoding); larger ones are left out. */
export const COVER_MAX_BYTES = 3 * 1024 * 1024;
/** Longest cover data URL the card may carry (base64 of {@link COVER_MAX_BYTES} plus the prefix). */
export const COVER_DATA_URL_MAX = Math.ceil((COVER_MAX_BYTES * 4) / 3) + 64;
/** How far a reported position may differ from the running one before it counts as a jump (ms). */
export const POSITION_TOLERANCE_MS = 2000;

/** What the player is doing. */
export const PlayerStatusSchema = z.enum(["playing", "paused", "stopped"]);
export type PlayerStatus = z.infer<typeof PlayerStatusSchema>;

/** The track card: what plays, in which app, how far it is and the cover. */
export const PlayerCardSchema = z.object({
  kind: z.literal("player"),
  status: PlayerStatusSchema,
  title: z.string().max(PLAYER_TEXT_MAX),
  artist: z.string().max(PLAYER_TEXT_MAX),
  album: z.string().max(PLAYER_TEXT_MAX),
  /** Friendly name of the app that plays ("Spotify"), "" when unknown. */
  app: z.string().max(PLAYER_APP_MAX),
  /** The cover as a data URL, "" when the player gave none. */
  cover: z.string().max(COVER_DATA_URL_MAX),
  /** Position in the track at {@link PlayerCard.asOfMs}. */
  positionMs: z.number().int().min(0),
  /** Length of the track, 0 when the player gave none (live streams, many browser players). */
  durationMs: z.number().int().min(0),
  /** Epoch time at which `positionMs` was valid; a playing track runs on from there. */
  asOfMs: z.number().int().min(0),
});
export type PlayerCard = z.infer<typeof PlayerCardSchema>;

/** Everything the template can be asked to show. */
export const MediaplayerCardSchema = z.discriminatedUnion("kind", [PlayerCardSchema, MessageCardSchema]);
export type MediaplayerCard = z.infer<typeof MediaplayerCardSchema>;

/** One media session of Windows as the card builder needs it. */
export interface MediaSession {
  /** The id Windows gives the app ("Spotify.exe" or a package id). */
  readonly appId: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly status: PlayerStatus;
  readonly positionMs: number;
  readonly durationMs: number;
  /** Epoch time at which `positionMs` was valid. */
  readonly asOfMs: number;
}

/**
 * Map the playback status number of Windows to a status.
 * @param value the number (0 closed, 1 opened, 2 changing, 3 stopped, 4 playing, 5 paused)
 * @returns "playing" for 4, "stopped" for 0 and 3, "paused" for everything else
 */
export function playerStatus(value: number): PlayerStatus {
  if (value === 4) return "playing";
  if (value === 0 || value === 3) return "stopped";
  return "paused";
}

/** Display names of apps whose id is not their name. Keys are the lower-case id without `.exe`. */
const APP_NAMES: Readonly<Record<string, string>> = {
  msedge: "Edge",
  chrome: "Chrome",
  firefox: "Firefox",
  zunemusic: "Media Player",
  zunevideo: "Movies & TV",
  vlc: "VLC",
  foobar2000: "foobar2000",
  musicbee: "MusicBee",
  itunes: "iTunes",
  applemusic: "Apple Music",
  applemusicwin: "Apple Music",
  spotifymusic: "Spotify",
  amazonmusic: "Amazon Music",
  tidal: "TIDAL",
  youtubemusic: "YouTube Music",
};

/**
 * The name of an app for the card.
 * @param appId the id Windows reports ("Spotify.exe", "chrome.exe" or "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify")
 * @returns a short display name; "" when the id is empty
 */
export function friendlyAppName(appId: string): string {
  // A package id ends with "!<application>"; the file name of a program has no "!".
  let name = appId.slice(appId.lastIndexOf("!") + 1);
  name = name.replace(/\.exe$/i, "");
  // "Microsoft.ZuneMusic" -> "ZuneMusic".
  name = name.slice(name.lastIndexOf(".") + 1).trim();
  const key = name.toLowerCase();
  // Own keys only: a program called "constructor" must not find what every object inherits.
  const known = Object.hasOwn(APP_NAMES, key) ? APP_NAMES[key] : undefined;
  const result = known ?? `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  return result.slice(0, PLAYER_APP_MAX);
}

/**
 * Pick the session the card shows: a playing one (the system's current one when several play), else
 * the system's current one. A session without title and artist says nothing and is never picked.
 * @param sessions every session of Windows
 * @param currentAppId the id of the session Windows treats as current ("" when unknown)
 * @returns the session, or null when there is nothing to show
 */
export function pickSession(sessions: readonly MediaSession[], currentAppId: string): MediaSession | null {
  const usable = sessions.filter((session) => session.title !== "" || session.artist !== "");
  const playing = usable.filter((session) => session.status === "playing");
  if (playing.length > 0) return playing.find((session) => session.appId === currentAppId) ?? playing[0]!;
  return usable.find((session) => session.appId === currentAppId) ?? null;
}

/**
 * A number of the player as whole non-negative milliseconds.
 * @param value the number
 * @returns the rounded number, 0 for anything that is not a usable number
 */
function whole(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

/**
 * Build the track card.
 * @param session the picked session
 * @param cover the cover as a data URL ("" for none)
 * @returns the card (texts cut to their limits, position and length in whole milliseconds)
 */
export function buildPlayerCard(session: MediaSession, cover: string): PlayerCard {
  const durationMs = whole(session.durationMs);
  const positionMs = whole(session.positionMs);
  return {
    kind: "player",
    status: session.status,
    title: session.title.slice(0, PLAYER_TEXT_MAX),
    artist: session.artist.slice(0, PLAYER_TEXT_MAX),
    album: session.album.slice(0, PLAYER_TEXT_MAX),
    app: friendlyAppName(session.appId),
    cover,
    positionMs: durationMs > 0 ? Math.min(positionMs, durationMs) : positionMs,
    durationMs,
    asOfMs: whole(session.asOfMs),
  };
}

/**
 * Whether a new card changes nothing the page would not work out itself: the same track, status,
 * texts and cover, and a position that is where the old card's clock would be. Such a card is not
 * published (players that report their position every second would otherwise repaint the display
 * and resend the cover each time).
 * @param previous the card on the screen
 * @param next the card that was just built
 * @returns true when showing `next` would look the same as `previous`
 */
export function sameProgress(previous: PlayerCard, next: PlayerCard): boolean {
  // The cover (a data URL of up to a few MB) is compared on its own: the service hands out the same string
  // while the cover stays, so the check costs nothing, and the rest is small to serialize every second.
  const flat = (card: PlayerCard): string => JSON.stringify({ ...card, cover: "", positionMs: 0, asOfMs: 0 });
  return (
    previous.cover === next.cover &&
    flat(previous) === flat(next) &&
    Math.abs(currentPositionMs(previous, next.asOfMs) - next.positionMs) <= POSITION_TOLERANCE_MS
  );
}

/**
 * The type of an image by its first bytes (the player's word for it is not trusted).
 * @param bytes the image file
 * @returns the MIME type for JPEG, PNG, GIF, WebP and BMP; null for anything else
 */
export function sniffImageType(bytes: Uint8Array): string | null {
  const at = (index: number): number => bytes[index] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "image/png";
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return "image/gif";
  if (at(0) === 0x42 && at(1) === 0x4d) return "image/bmp";
  const riff = at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46;
  if (riff && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return "image/webp";
  return null;
}
