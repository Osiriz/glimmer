/**
 * What the worker reported so far: the media sessions of Windows, the covers and the moment each
 * position was valid. Kept apart from the service so that the folding of the messages is tested
 * without a worker or timers.
 *
 * Windows reports a position without saying when it was valid, so the book stamps it with the time
 * the message arrived and keeps that stamp as long as the position does not change (a new
 * track at position 0 gets a new one). A player that only reports on play, pause and seek therefore keeps running from
 * the right place.
 */

import { pickSession, playerStatus } from "../model";
import type { MediaSession } from "../model";
import { trackKey } from "./wire";
import type { WireMessage } from "./wire";

/** The session to show and its cover. */
export interface Selection {
  readonly session: MediaSession;
  /** The cover image file, null when the player gave none for this track. */
  readonly cover: Uint8Array | null;
}

/** The state folded from the worker's messages. */
export class SessionBook {
  private sessions = new Map<string, MediaSession>();
  private readonly covers = new Map<string, { readonly key: string; readonly bytes: Uint8Array }>();
  private current = "";
  private reported = false;

  /**
   * Whether the worker reported the sessions at least once.
   * @returns true once a "sessions" message was taken over
   */
  get known(): boolean {
    return this.reported;
  }

  /**
   * Take over a message of the worker.
   * @param message the checked message (a "fatal" one changes nothing)
   * @param nowMs the arrival time (epoch ms), the stamp of a changed position
   */
  apply(message: WireMessage, nowMs: number): void {
    if (message.type === "cover") {
      this.covers.set(message.appId, { key: message.key, bytes: message.bytes });
      return;
    }
    if (message.type !== "sessions") return;
    const next = new Map<string, MediaSession>();
    for (const wire of message.sessions) {
      const status = playerStatus(wire.status);
      const positionMs = Math.round(wire.position * 1000);
      const durationMs = Math.round(wire.duration * 1000);
      const before = this.sessions.get(wire.appId);
      // A new track at position 0 starts now. Later in a track the title alone says nothing: a player that reports its
      // position only once may rename the track, and its clock has to go on.
      const restarted =
        positionMs === 0 &&
        before !== undefined &&
        (before.title !== wire.title || before.artist !== wire.artist);
      const unchanged =
        before !== undefined &&
        !restarted &&
        before.status === status &&
        before.positionMs === positionMs &&
        before.durationMs === durationMs;
      next.set(wire.appId, {
        appId: wire.appId,
        title: wire.title,
        artist: wire.artist,
        album: wire.album,
        status,
        positionMs,
        durationMs,
        asOfMs: unchanged ? before.asOfMs : nowMs,
      });
    }
    // A session that is gone takes its cover with it.
    for (const appId of this.covers.keys()) if (!next.has(appId)) this.covers.delete(appId);
    this.sessions = next;
    this.current = message.current;
    this.reported = true;
  }

  /**
   * Whether the session the card would show is playing.
   * @returns true while that session plays
   */
  get playing(): boolean {
    return pickSession([...this.sessions.values()], this.current)?.status === "playing";
  }

  /**
   * The session the card shows.
   * @returns the session with its cover, null when nothing plays and nothing is current
   */
  select(): Selection | null {
    const session = pickSession([...this.sessions.values()], this.current);
    if (session === null) return null;
    const cover = this.covers.get(session.appId);
    const key = trackKey(session.appId, session.title, session.artist, session.album);
    return { session, cover: cover !== undefined && cover.key === key ? cover.bytes : null };
  }
}
