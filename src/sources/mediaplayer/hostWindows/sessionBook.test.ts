import { describe, expect, it } from "vitest";
import { SessionBook } from "./sessionBook";
import { trackKey } from "./wire";
import type { WireMessage, WireSession } from "./wire";

/**
 * A wire session with sensible defaults.
 * @param overrides what differs
 * @returns the session
 */
function wire(overrides: Partial<WireSession> = {}): WireSession {
  return {
    appId: "Spotify.exe",
    title: "Midnight Horizon",
    artist: "Klangwerk",
    album: "Glass Frequencies",
    status: 4,
    position: 10,
    duration: 200,
    ...overrides,
  };
}

/**
 * A sessions message.
 * @param list the sessions
 * @param current the current app
 * @returns the message
 */
function sessions(list: WireSession[], current = "Spotify.exe"): WireMessage {
  return { type: "sessions", current, sessions: list };
}

/**
 * A cover message for a wire session.
 * @param session the session whose track the cover belongs to
 * @param bytes the image
 * @returns the message
 */
function cover(session: WireSession, bytes = new Uint8Array([1, 2, 3])): WireMessage {
  return {
    type: "cover",
    appId: session.appId,
    key: trackKey(session.appId, session.title, session.artist, session.album),
    bytes,
  };
}

describe("SessionBook", () => {
  it("knows nothing before the first report and shows nothing then", () => {
    const book = new SessionBook();
    expect(book.known).toBe(false);
    expect(book.select()).toBeNull();
    book.apply({ type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" }, 1000);
    expect(book.known).toBe(false);
  });

  it("selects the playing session in whole milliseconds, stamped with the arrival time", () => {
    const book = new SessionBook();
    book.apply(sessions([wire({ position: 10.0004 })]), 5000);
    expect(book.known).toBe(true);
    expect(book.select()?.session).toMatchObject({
      appId: "Spotify.exe",
      status: "playing",
      positionMs: 10_000,
      durationMs: 200_000,
      asOfMs: 5000,
    });
  });

  it("says whether the session the card would show is playing", () => {
    const book = new SessionBook();
    expect(book.playing).toBe(false);
    book.apply(sessions([wire()]), 1000);
    expect(book.playing).toBe(true);
    book.apply(sessions([wire({ status: 5 })]), 2000);
    expect(book.playing).toBe(false);
    // A session without title and artist says nothing, so it does not count either.
    book.apply(sessions([wire({ title: "", artist: "" })]), 3000);
    expect(book.playing).toBe(false);
  });

  it("keeps the stamp while the position does not change and renews it when it does", () => {
    const book = new SessionBook();
    book.apply(sessions([wire()]), 5000);
    book.apply(sessions([wire({ title: "Other" })]), 9000);
    expect(book.select()?.session.asOfMs).toBe(5000);
    book.apply(sessions([wire({ position: 40 })]), 12_000);
    expect(book.select()?.session.asOfMs).toBe(12_000);
    book.apply(sessions([wire({ position: 40, status: 5 })]), 15_000);
    expect(book.select()?.session.asOfMs).toBe(15_000);
    book.apply(sessions([wire({ position: 40, status: 5, duration: 300 })]), 16_000);
    expect(book.select()?.session.asOfMs).toBe(16_000);
  });

  it.each([{ title: "Next track" }, { artist: "Someone else" }])(
    "starts the clock again for a new track at position 0: %j",
    (next) => {
      const book = new SessionBook();
      book.apply(sessions([wire({ position: 0, duration: 0 })]), 1000);
      book.apply(sessions([wire({ position: 0, duration: 0 })]), 2000);
      expect(book.select()?.session.asOfMs).toBe(1000);
      book.apply(sessions([wire({ position: 0, duration: 0, ...next })]), 181_000);
      expect(book.select()?.session.asOfMs).toBe(181_000);
    },
  );

  it("stamps a session that shows up later", () => {
    const book = new SessionBook();
    book.apply(sessions([wire({ appId: "a.exe", status: 5 })], "a.exe"), 1000);
    book.apply(sessions([wire({ appId: "a.exe", status: 5 }), wire({ appId: "b.exe" })], "a.exe"), 2000);
    expect(book.select()?.session).toMatchObject({ appId: "b.exe", asOfMs: 2000 });
  });

  it("gives the cover only to the track it was sent for", () => {
    const book = new SessionBook();
    const session = wire();
    book.apply(cover(session), 1000);
    book.apply(sessions([session]), 1000);
    expect([...(book.select()?.cover ?? [])]).toEqual([1, 2, 3]);
    book.apply(sessions([wire({ title: "Next track" })]), 2000);
    expect(book.select()?.cover).toBeNull();
  });

  it("drops the cover of a session that is gone", () => {
    const book = new SessionBook();
    const session = wire();
    book.apply(sessions([session]), 1000);
    book.apply(cover(session), 1000);
    book.apply(sessions([]), 2000);
    book.apply(sessions([session]), 3000);
    expect(book.select()?.cover).toBeNull();
  });

  it("follows the current session when nothing plays", () => {
    const book = new SessionBook();
    book.apply(sessions([wire({ status: 5 })], ""), 1000);
    expect(book.select()).toBeNull();
    book.apply(sessions([wire({ status: 5 })], "Spotify.exe"), 2000);
    expect(book.select()?.session.status).toBe("paused");
  });
});
