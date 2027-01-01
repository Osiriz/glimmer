import { describe, expect, it } from "vitest";
import {
  COVER_DATA_URL_MAX,
  MediaplayerCardSchema,
  PLAYER_APP_MAX,
  PlayerCardSchema,
  PLAYER_TEXT_MAX,
  POSITION_TOLERANCE_MS,
  buildPlayerCard,
  friendlyAppName,
  pickSession,
  playerStatus,
  sameProgress,
  sniffImageType,
} from "./model";
import { messageCard } from "../../sourcekit/messageCard";
import type { MediaSession, PlayerCard } from "./model";
import { currentPositionMs } from "./view";

const NOW = 1_800_000_000_000;

/**
 * A session with sensible defaults.
 * @param overrides what differs
 * @returns the session
 */
function session(overrides: Partial<MediaSession> = {}): MediaSession {
  return {
    appId: "Spotify.exe",
    title: "Midnight Horizon",
    artist: "Klangwerk",
    album: "Glass Frequencies",
    status: "playing",
    positionMs: 138_000,
    durationMs: 225_000,
    asOfMs: NOW,
    ...overrides,
  };
}

/**
 * A card with sensible defaults.
 * @param overrides what differs
 * @returns the card
 */
function card(overrides: Partial<PlayerCard> = {}): PlayerCard {
  return buildPlayerCard({ ...session(), ...overrides }, overrides.cover ?? "");
}

describe("playerStatus", () => {
  it.each([
    [4, "playing"],
    [5, "paused"],
    [3, "stopped"],
    [0, "stopped"],
    [1, "paused"],
    [2, "paused"],
  ] as const)("maps %s to %s", (value, expected) => {
    expect(playerStatus(value)).toBe(expected);
  });
});

describe("friendlyAppName", () => {
  it.each([
    ["Spotify.exe", "Spotify"],
    ["chrome.exe", "Chrome"],
    ["msedge.exe", "Edge"],
    ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify"],
    ["Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic", "Media Player"],
    ["musicbee.exe", "MusicBee"],
    ["someplayer.exe", "Someplayer"],
    ["", ""],
    [".exe", ""],
  ])("names %s", (id, expected) => {
    expect(friendlyAppName(id)).toBe(expected);
  });

  it("cuts a long name", () => {
    expect(friendlyAppName(`${"x".repeat(100)}.exe`)).toHaveLength(PLAYER_APP_MAX);
  });
});

describe("pickSession", () => {
  const paused = session({ appId: "a.exe", status: "paused" });
  const playingA = session({ appId: "b.exe" });
  const playingB = session({ appId: "c.exe" });
  const empty = session({ appId: "d.exe", title: "", artist: "" });

  it("shows nothing without sessions", () => {
    expect(pickSession([], "")).toBeNull();
  });

  it("prefers a playing session over the current paused one", () => {
    expect(pickSession([paused, playingA], "a.exe")).toBe(playingA);
  });

  it("takes the current one when several play, else the first", () => {
    expect(pickSession([playingA, playingB], "c.exe")).toBe(playingB);
    expect(pickSession([playingA, playingB], "")).toBe(playingA);
  });

  it("falls back to the current paused session, never to another one", () => {
    expect(pickSession([paused], "a.exe")).toBe(paused);
    expect(pickSession([paused], "other.exe")).toBeNull();
  });

  it("ignores a session without title and artist", () => {
    expect(pickSession([empty], "d.exe")).toBeNull();
    expect(pickSession([empty, playingA], "d.exe")).toBe(playingA);
    expect(pickSession([session({ title: "", artist: "Someone" })], "Spotify.exe")).not.toBeNull();
  });
});

describe("buildPlayerCard", () => {
  it("carries the texts, the app and the position", () => {
    const built = buildPlayerCard(session(), "data:image/png;base64,AAAA");
    expect(built).toEqual({
      kind: "player",
      status: "playing",
      title: "Midnight Horizon",
      artist: "Klangwerk",
      album: "Glass Frequencies",
      app: friendlyAppName("Spotify.exe"),
      cover: "data:image/png;base64,AAAA",
      positionMs: 138_000,
      durationMs: 225_000,
      asOfMs: NOW,
    });
    expect(MediaplayerCardSchema.safeParse(built).success).toBe(true);
  });

  it("cuts long texts to what the schema allows", () => {
    const built = buildPlayerCard(session({ title: "t".repeat(1000), artist: "a".repeat(1000) }), "");
    expect(built.title).toHaveLength(PLAYER_TEXT_MAX);
    expect(built.artist).toHaveLength(PLAYER_TEXT_MAX);
    expect(MediaplayerCardSchema.safeParse(built).success).toBe(true);
  });

  it("keeps the position inside the length and rounds to whole milliseconds", () => {
    expect(buildPlayerCard(session({ positionMs: 300_000.4 }), "").positionMs).toBe(225_000);
    expect(buildPlayerCard(session({ positionMs: 1234.6 }), "").positionMs).toBe(1235);
  });

  it("keeps the position when the length is unknown and fixes impossible numbers", () => {
    const unknown = buildPlayerCard(session({ durationMs: 0, positionMs: 50_000 }), "");
    expect(unknown.durationMs).toBe(0);
    expect(unknown.positionMs).toBe(50_000);
    const broken = buildPlayerCard(
      session({ positionMs: Number.NaN, durationMs: -5, asOfMs: Number.NaN }),
      "",
    );
    expect([broken.positionMs, broken.durationMs, broken.asOfMs]).toEqual([0, 0, 0]);
  });
});

describe("currentPositionMs", () => {
  it("runs on from the moment of the report while playing", () => {
    expect(currentPositionMs(card(), NOW + 5000)).toBe(143_000);
  });

  it("stands still when paused or stopped", () => {
    expect(currentPositionMs(card({ status: "paused" }), NOW + 5000)).toBe(138_000);
    expect(currentPositionMs(card({ status: "stopped" }), NOW + 5000)).toBe(138_000);
  });

  it("does not run backwards and stops at the end", () => {
    expect(currentPositionMs(card(), NOW - 5000)).toBe(138_000);
    expect(currentPositionMs(card(), NOW + 1_000_000)).toBe(225_000);
  });

  it("runs without a limit when the length is unknown", () => {
    expect(currentPositionMs(card({ durationMs: 0, positionMs: 0 }), NOW + 1_000_000)).toBe(1_000_000);
  });
});

describe("sameProgress", () => {
  it("accepts a report that lies where the running clock is", () => {
    const next = card({ asOfMs: NOW + 10_000, positionMs: 148_000 + POSITION_TOLERANCE_MS });
    expect(sameProgress(card(), next)).toBe(true);
  });

  it("refuses a jump (a seek) and a change of status, track or cover", () => {
    expect(sameProgress(card(), card({ asOfMs: NOW + 10_000, positionMs: 30_000 }))).toBe(false);
    expect(sameProgress(card(), card({ status: "paused" }))).toBe(false);
    expect(sameProgress(card(), card({ title: "Other" }))).toBe(false);
    expect(sameProgress(card(), card({ cover: "data:image/png;base64,AA" }))).toBe(false);
  });

  it("compares a paused track by its place", () => {
    const paused = card({ status: "paused" });
    expect(sameProgress(paused, card({ status: "paused", asOfMs: NOW + 60_000 }))).toBe(true);
    expect(sameProgress(paused, card({ status: "paused", positionMs: 10_000 }))).toBe(false);
  });
});

describe("sniffImageType", () => {
  it.each([
    ["image/jpeg", [0xff, 0xd8, 0xff, 0xe0]],
    ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d]],
    ["image/gif", [0x47, 0x49, 0x46, 0x38, 0x39]],
    ["image/bmp", [0x42, 0x4d, 0x00]],
    ["image/webp", [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]],
  ])("recognizes %s", (type, bytes) => {
    expect(sniffImageType(new Uint8Array(bytes))).toBe(type);
  });

  it("refuses everything else, short input and a RIFF file that is no WebP", () => {
    expect(sniffImageType(new Uint8Array([]))).toBeNull();
    expect(sniffImageType(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
    expect(
      sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45])),
    ).toBeNull();
  });
});

describe("the card schema", () => {
  it("accepts a message card with the new reasons", () => {
    for (const reason of ["idle", "unsupported"] as const) {
      expect(MediaplayerCardSchema.safeParse(messageCard(reason, "t", "d")).success).toBe(true);
    }
  });

  it("lets a cover of the largest size through as a data URL, with room for its prefix and no more", () => {
    // base64 of 3 MiB is 4 MiB; the prefix ("data:image/webp;base64,") needs 23 more characters.
    expect(COVER_DATA_URL_MAX).toBeGreaterThanOrEqual(4 * 1024 * 1024 + 23);
    expect(COVER_DATA_URL_MAX).toBeLessThanOrEqual(4 * 1024 * 1024 + 1024);
    expect(
      MediaplayerCardSchema.safeParse({ ...card(), cover: "x".repeat(COVER_DATA_URL_MAX) }).success,
    ).toBe(true);
  });

  it("refuses an oversized cover and a negative position", () => {
    expect(
      MediaplayerCardSchema.safeParse({ ...card(), cover: "x".repeat(COVER_DATA_URL_MAX + 1) }).success,
    ).toBe(false);
    expect(MediaplayerCardSchema.safeParse({ ...card(), positionMs: -1 }).success).toBe(false);
  });
});

describe("survivors of the mutation run: app names, session choice, album and image signatures", () => {
  it("does not cut a name at an '.exe' that is not the end of the id", () => {
    expect(friendlyAppName("My.exeplayer")).toBe("Exeplayer");
  });

  it("gives no name for an id that is only whitespace or whitespace after the last dot", () => {
    expect(friendlyAppName("   ")).toBe("");
    expect(friendlyAppName("vendor. ")).toBe("");
    expect(friendlyAppName("vendor. foo ")).toBe("Foo");
  });

  it("picks a session that has a title but no artist", () => {
    const titleOnly = session({ title: "Podcast Episode", artist: "" });
    expect(pickSession([titleOnly], "Spotify.exe")).toBe(titleOnly);
  });

  it("cuts a long album to the limit like the other texts", () => {
    const built = buildPlayerCard(session({ album: "b".repeat(1000) }), "");
    expect(built.album.length).toBe(PLAYER_TEXT_MAX);
    expect(MediaplayerCardSchema.safeParse(built).success).toBe(true);
  });

  const SIGNATURES: readonly (readonly [string, readonly number[]])[] = [
    ["image/jpeg", [0xff, 0xd8, 0xff, 0xe0]],
    ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]],
    ["image/gif", [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]],
    ["image/bmp", [0x42, 0x4d, 0x00, 0x00]],
    ["image/webp", [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]],
  ];
  /** The positions of each signature that identify the type (the other bytes are free). */
  const SIGNATURE_POSITIONS: Readonly<Record<string, readonly number[]>> = {
    "image/jpeg": [0, 1, 2],
    "image/png": [0, 1, 2, 3],
    "image/gif": [0, 1, 2, 3],
    "image/bmp": [0, 1],
    "image/webp": [0, 1, 2, 3, 8, 9, 10, 11],
  };

  it.each(SIGNATURES)("refuses %s when any single identifying byte is wrong", (type, bytes) => {
    expect(sniffImageType(new Uint8Array(bytes))).toBe(type);
    for (const position of SIGNATURE_POSITIONS[type] ?? []) {
      const broken = new Uint8Array(bytes);
      broken[position] = 0x00;
      expect(sniffImageType(broken), `${type} byte ${position}`).toBeNull();
    }
  });

  it("refuses input that is too short for its signature", () => {
    for (const [, bytes] of SIGNATURES) {
      for (let length = 0; length < (bytes.at(0) === 0x42 ? 2 : 3); length += 1) {
        expect(sniffImageType(new Uint8Array(bytes.slice(0, length)))).toBeNull();
      }
    }
    expect(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42]))).toBeNull();
  });
});

describe("the status of a card and app names like object members", () => {
  it.each(["playing", "paused", "stopped"] as const)("accepts a %s card", (status) => {
    expect(PlayerCardSchema.safeParse({ ...card(), status }).success).toBe(true);
  });

  it("names a program called like something every object has", () => {
    expect(friendlyAppName("constructor.exe")).toBe("Constructor");
  });
});
