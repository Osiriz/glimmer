import { describe, expect, it } from "vitest";
import { buildPlayerCard } from "./model";
import type { MediaSession, PlayerCard } from "./model";
import { UNKNOWN_TITLE, badgeText, buildPlayerView, formatClock, formatTrackTime } from "./view";
import { digitGroups } from "../../testUtils";

const NOW = 1_800_000_000_000;

/**
 * A card with sensible defaults.
 * @param overrides what differs in the session
 * @param cover the cover data URL
 * @returns the card
 */
function card(overrides: Partial<MediaSession> = {}, cover = ""): PlayerCard {
  return buildPlayerCard(
    {
      appId: "Spotify.exe",
      title: "Midnight Horizon",
      artist: "Klangwerk",
      album: "Glass Frequencies",
      status: "playing",
      positionMs: 138_000,
      durationMs: 225_000,
      asOfMs: NOW,
      ...overrides,
    },
    cover,
  );
}

describe("formatTrackTime", () => {
  it.each([
    [0, "00:00"],
    [999, "00:00"],
    [138_000, "02:18"],
    [225_000, "03:45"],
    [3_599_000, "59:59"],
    [3_723_000, "1:02:03"],
    [-5000, "00:00"],
  ])("writes %s ms as %s", (ms, text) => {
    expect(formatTrackTime(ms)).toBe(text);
  });
});

describe("formatClock", () => {
  it("is a 24 hour time with two digit hours and minutes", () => {
    expect(formatClock(NOW)).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe("badgeText", () => {
  it("has a text for every status and refuses an unknown one", () => {
    expect(new Set(["playing", "paused", "stopped"].map((s) => badgeText(s as never))).size).toBe(3);
    expect(() => badgeText("bogus" as never)).toThrow();
  });
});

describe("buildPlayerView", () => {
  it("shows the running time of a playing track", () => {
    const view = buildPlayerView(card(), NOW + 2000);
    expect(digitGroups(view.elapsedText)).toEqual(["02", "20"]);
    expect(digitGroups(view.remainingText)).toEqual(["01", "25"]);
    expect(view.remainingText.startsWith("-")).toBe(true);
    expect(digitGroups(view.totalText)).toEqual(["03", "45"]);
    expect(view.hasTimeline).toBe(true);
    expect(view.progressText).toBe("62.2%");
  });

  it("stands still when paused", () => {
    const view = buildPlayerView(card({ status: "paused" }), NOW + 60_000);
    expect(digitGroups(view.elapsedText)).toEqual(["02", "18"]);
    expect(view.status).toBe("paused");
  });

  it("fills the bar at the end of the track", () => {
    expect(buildPlayerView(card(), NOW + 1_000_000).progressText).toBe("100.0%");
  });

  it("has no timeline when the player gave no length", () => {
    const view = buildPlayerView(card({ durationMs: 0 }), NOW);
    expect(view.hasTimeline).toBe(false);
    expect([view.elapsedText, view.remainingText, view.totalText]).toEqual(["", "", ""]);
    expect(view.progressText).toBe("0.0%");
  });

  it("passes the texts, the app and the cover on, and names a missing title", () => {
    const view = buildPlayerView(card({}, "data:image/png;base64,AAAA"), NOW);
    expect([view.title, view.artist, view.album]).toEqual([
      "Midnight Horizon",
      "Klangwerk",
      "Glass Frequencies",
    ]);
    expect(view.appText).toBe("Spotify");
    expect(view.cover).toBe("data:image/png;base64,AAAA");
    expect(buildPlayerView(card({ title: "" }), NOW).title).toBe(UNKNOWN_TITLE);
  });
});

describe("survivors of the mutation run", () => {
  it("gives every status a badge text and names the unknown one in the error", () => {
    for (const status of ["playing", "paused", "stopped"] as const) {
      expect(badgeText(status).trim(), status).not.toBe("");
    }
    expect(() => badgeText("bogus" as never)).toThrow(/bogus/);
  });
});
