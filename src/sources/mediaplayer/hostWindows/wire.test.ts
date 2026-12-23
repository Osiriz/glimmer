import { describe, expect, it } from "vitest";
import { COVER_MAX_BYTES } from "../model";
import { errorName, parseWireMessage, toCoverMessage, toFatalMessage, toWireSession, trackKey } from "./wire";
import type { SessionInfoLike } from "./wire";

/**
 * A session of the library with sensible defaults.
 * @param overrides what differs in the media properties
 * @param thumbnail the cover bytes, undefined for none
 * @returns the session
 */
function info(overrides: Partial<SessionInfoLike["media"]> = {}, thumbnail?: Uint8Array): SessionInfoLike {
  return {
    sourceAppId: "Spotify.exe",
    media: {
      title: "Midnight Horizon",
      artist: "Klangwerk",
      albumTitle: "Glass Frequencies",
      albumArtist: "",
      ...(thumbnail ? { thumbnail } : {}),
      ...overrides,
    },
    playback: { playbackStatus: 4 },
    timeline: { position: 138.2, duration: 225 },
  };
}

describe("toFatalMessage", () => {
  it("carries the code and the type of the error, never its message", () => {
    const error = Object.assign(new TypeError("C:/Users/someone/library.node"), {
      code: "ERR_DLOPEN_FAILED",
    });
    const message = toFatalMessage(error);
    expect(message).toEqual({ type: "fatal", code: "ERR_DLOPEN_FAILED", name: "TypeError" });
    expect(parseWireMessage(message)).toEqual(message);
  });

  it("stays readable for anything that was thrown", () => {
    const before = Object.assign(new Error("x"), { name: "C:/ and a name" });
    const after = Object.assign(new Error("x"), { name: "Error C:/" });
    for (const thrown of [before, after, "text", null]) {
      expect(errorName(thrown)).toBe("unknown");
      expect(parseWireMessage(toFatalMessage(thrown))).toEqual({
        type: "fatal",
        code: "unknown",
        name: "unknown",
      });
    }
  });
});

describe("toWireSession", () => {
  it("maps the library's fields", () => {
    expect(toWireSession(info())).toEqual({
      appId: "Spotify.exe",
      title: "Midnight Horizon",
      artist: "Klangwerk",
      album: "Glass Frequencies",
      status: 4,
      position: 138.2,
      duration: 225,
    });
  });

  it("uses the album artist when there is no track artist", () => {
    expect(toWireSession(info({ artist: "", albumArtist: "Various" })).artist).toBe("Various");
  });

  it("turns impossible times into zero", () => {
    const broken: SessionInfoLike = { ...info(), timeline: { position: Number.NaN, duration: -3 } };
    const wire = toWireSession(broken);
    expect([wire.position, wire.duration]).toEqual([0, 0]);
  });
});

describe("toCoverMessage", () => {
  it("copies the cover under the key of its track", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const message = toCoverMessage(info({}, bytes));
    expect(message).toMatchObject({
      type: "cover",
      appId: "Spotify.exe",
      key: trackKey("Spotify.exe", "Midnight Horizon", "Klangwerk", "Glass Frequencies"),
    });
    expect(message?.type === "cover" && message.bytes).not.toBe(bytes);
    expect(message?.type === "cover" && [...message.bytes]).toEqual([1, 2, 3]);
  });

  it("has nothing to send without a cover", () => {
    expect(toCoverMessage(info())).toBeNull();
    expect(toCoverMessage(info({ thumbnail: null }))).toBeNull();
    expect(toCoverMessage(info({}, new Uint8Array(0)))).toBeNull();
  });
});

describe("trackKey", () => {
  it("differs when any part differs", () => {
    const keys = [
      trackKey("a", "b", "c", "d"),
      trackKey("x", "b", "c", "d"),
      trackKey("a", "x", "c", "d"),
      trackKey("a", "b", "x", "d"),
      trackKey("a", "b", "c", "x"),
      trackKey("a", "bc", "", "d"),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("parseWireMessage", () => {
  const session = toWireSession(info());

  it("accepts the three messages", () => {
    expect(parseWireMessage({ type: "sessions", current: "", sessions: [session] })).not.toBeNull();
    expect(
      parseWireMessage({ type: "cover", appId: "a", key: "k", bytes: new Uint8Array([1]) }),
    ).not.toBeNull();
    expect(parseWireMessage({ type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" })).toEqual({
      type: "fatal",
      code: "ERR_DLOPEN_FAILED",
      name: "Error",
    });
  });

  it.each([
    null,
    "stop",
    { type: "bogus" },
    { type: "sessions", current: "", sessions: [{ ...toWireSession(info()), status: 1.5 }] },
    {
      type: "sessions",
      current: "",
      sessions: [{ ...toWireSession(info()), position: Number.POSITIVE_INFINITY }],
    },
    { type: "sessions", current: "", sessions: Array.from({ length: 65 }, () => toWireSession(info())) },
    { type: "fatal", code: "C:/ERR_DLOPEN_FAILED", name: "Error" },
    { type: "fatal", code: "ERR_DLOPEN_FAILED C:/", name: "Error" },
    { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "C:/Error" },
    { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error C:/" },
    { type: "cover", appId: "a", key: "k", bytes: [1, 2] },
    { type: "cover", appId: "a", key: "k", bytes: new Uint8Array(0) },
    { type: "cover", appId: "a", key: "k", bytes: new Uint8Array(COVER_MAX_BYTES + 1) },
  ])("refuses malformed input %#", (raw) => {
    expect(parseWireMessage(raw)).toBeNull();
  });
});

/**
 * A cover message with a cover of the given size.
 * @param size the number of bytes
 * @returns the raw message
 */
function coverOfSize(size: number): unknown {
  return { type: "cover", appId: "a", key: "k", bytes: new Uint8Array(size) };
}

describe("the cover size limit", () => {
  it("accepts a cover of exactly the largest size and refuses one byte more", () => {
    expect(parseWireMessage(coverOfSize(COVER_MAX_BYTES))).not.toBeNull();
    expect(parseWireMessage(coverOfSize(COVER_MAX_BYTES + 1))).toBeNull();
    expect(parseWireMessage(coverOfSize(1))).not.toBeNull();
  });
});
