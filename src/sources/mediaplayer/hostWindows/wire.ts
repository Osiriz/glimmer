/**
 * What the worker thread sends to the main process. The Windows media session library runs in a
 * worker (its calls block the thread they run on, which would freeze the main process), so every
 * change travels as one of the messages below. The main process checks each one again with Zod: the
 * worker is our own code, but the data in it comes from other programs.
 */

import * as z from "zod";
import { errorCode } from "../../../core/security";
import { COVER_MAX_BYTES } from "../model";

/** One media session as the worker reports it (no cover: that is a message of its own). */
export const WireSessionSchema = z.object({
  appId: z.string().max(260),
  title: z.string(),
  artist: z.string(),
  album: z.string(),
  /** The status number of Windows (4 playing, 5 paused, ...). */
  status: z.number().int(),
  /** Seconds. */
  position: z.number().finite(),
  /** Seconds, 0 when unknown. */
  duration: z.number().finite(),
});
export type WireSession = z.infer<typeof WireSessionSchema>;

/** The messages of the worker. */
export const WireMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("sessions"),
    /** The session Windows treats as current ("" when none). */
    current: z.string().max(260),
    sessions: z.array(WireSessionSchema).max(64),
  }),
  z.object({
    type: z.literal("cover"),
    appId: z.string().max(260),
    /** {@link trackKey} of the track the cover belongs to. */
    key: z.string().max(1200),
    bytes: z
      .instanceof(Uint8Array)
      .refine((bytes) => bytes.byteLength > 0 && bytes.byteLength <= COVER_MAX_BYTES),
  }),
  /** The media session library could not be started (Windows too old, or not Windows). */
  z.object({
    type: z.literal("fatal"),
    /** The code of the error (`ERR_DLOPEN_FAILED`), "unknown" without one. */
    code: z.string().regex(/^[A-Za-z0-9_]{1,40}$/),
    /** The type of the error. Its message stays in the worker: it can quote a path. */
    name: z.string().regex(/^[A-Za-z0-9_]{1,40}$/),
  }),
]);
export type WireMessage = z.infer<typeof WireMessageSchema>;

/**
 * The type of an error for the log.
 * @param error what was thrown
 * @returns its name, "unknown" for anything that is no plain identifier
 */
export function errorName(error: unknown): string {
  return error instanceof Error && /^[A-Za-z0-9_]{1,40}$/.test(error.name) ? error.name : "unknown";
}

/**
 * The message for a library that cannot be started.
 * @param error what loading or starting it threw
 * @returns the message with the code and the type of the error
 */
export function toFatalMessage(error: unknown): WireMessage {
  return { type: "fatal", code: errorCode(error), name: errorName(error) };
}

/**
 * Check a message of the worker.
 * @param raw what arrived
 * @returns the message, or null when it does not have the expected shape
 */
export function parseWireMessage(raw: unknown): WireMessage | null {
  const parsed = WireMessageSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Identify a track, so a cover is only used for the track it was sent for.
 * @param appId the app
 * @param title the title
 * @param artist the artist
 * @param album the album
 * @returns a key that differs when the app, title, artist or album differs
 */
export function trackKey(appId: string, title: string, artist: string, album: string): string {
  return [appId, title, artist, album].join("\u0000");
}

/** The part of the library's session object the worker reads. */
export interface SessionInfoLike {
  readonly sourceAppId: string;
  readonly media: {
    readonly title: string;
    readonly artist: string;
    readonly albumTitle: string;
    readonly albumArtist: string;
    readonly thumbnail?: Uint8Array | null | undefined;
  };
  readonly playback: { readonly playbackStatus: number };
  readonly timeline: { readonly position: number; readonly duration: number };
}

/**
 * The artist of a session: the track artist, else the album artist.
 * @param media the media properties of the session
 * @returns the name to show
 */
function artistOf(media: SessionInfoLike["media"]): string {
  return media.artist !== "" ? media.artist : media.albumArtist;
}

/**
 * A time of the library as seconds: finite and not negative.
 * @param value the time
 * @returns the time, 0 for anything that is not a usable number
 */
function seconds(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Turn a session of the library into the worker's message form.
 * @param info the session
 * @returns the session without its cover
 */
export function toWireSession(info: SessionInfoLike): WireSession {
  return {
    appId: info.sourceAppId,
    title: info.media.title,
    artist: artistOf(info.media),
    album: info.media.albumTitle,
    status: info.playback.playbackStatus,
    position: seconds(info.timeline.position),
    duration: seconds(info.timeline.duration),
  };
}

/**
 * The cover message of a session.
 * @param info the session
 * @returns the message, or null when the session has no cover
 */
export function toCoverMessage(info: SessionInfoLike): WireMessage | null {
  const bytes = info.media.thumbnail;
  if (!bytes || bytes.byteLength === 0) return null;
  const session = toWireSession(info);
  return {
    type: "cover",
    appId: session.appId,
    key: trackKey(session.appId, session.title, session.artist, session.album),
    bytes: new Uint8Array(bytes),
  };
}
