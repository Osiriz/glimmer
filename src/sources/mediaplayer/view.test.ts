import { describe, expect, it } from "vitest";
import { buildPlayerCard } from "./model";
import type { MediaSession, PlayerCard } from "./model";
import { UNKNOWN_TITLE, badgeText, buildPlayerRoundView, buildPlayerView, formatTrackTime } from "./view";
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

describe("buildPlayerRoundView", () => {
  it("draws the base ring and the lit gradient pieces with the knob", () => {
    const view = buildPlayerRoundView(card(), NOW + 2000);
    expect(view.kind).toBe("round");
    const bases = view.strokes.slice(0, 2);
    expect(bases.map((stroke) => stroke.color)).toEqual(["#0000008c", "#ffffff26"]);
    expect(bases.every((stroke) => stroke.d.split("A").length === 3)).toBe(true);
    const lit = view.strokes.slice(2);
    expect(lit.length).toBeGreaterThan(100);
    expect(lit.every((stroke) => stroke.width === 12)).toBe(true);
    expect(lit.every((stroke) => stroke.d.startsWith("M"))).toBe(true);
    expect(lit.some((stroke) => stroke.color === "rgb(56,189,248)")).toBe(true);
    expect(lit.some((stroke) => stroke.color === "rgb(251,146,60)")).toBe(true);
    expect(new Set(lit.map((stroke) => stroke.color)).size).toBeGreaterThan(10);
    expect(view.knob.split(" ")).toHaveLength(2);
  });

  it("shows the running time of a playing track and keeps still when paused", () => {
    const playing = buildPlayerRoundView(card(), NOW + 2000);
    expect(digitGroups(playing.timeText)).toEqual(["02", "20", "03", "45"]);
    expect(playing.timeText.includes("/")).toBe(true);
    const atNow = buildPlayerRoundView(card(), NOW);
    const paused = buildPlayerRoundView(card({ status: "paused" }), NOW + 60_000);
    expect(digitGroups(paused.timeText)).toEqual(["02", "18", "03", "45"]);
    expect(paused.strokes).toEqual(atNow.strokes);
    const running = buildPlayerRoundView(card(), NOW + 60_000);
    expect(running.strokes).not.toEqual(atNow.strokes);
  });

  it("clamps the lit part to the full circle at the end of the track", () => {
    const view = buildPlayerRoundView(card(), NOW + 1_000_000);
    const lit = view.strokes.slice(2);
    expect(lit.at(-1)?.color).toBe("rgb(251,146,60)");
    const paths = lit.map((stroke) => stroke.d);
    expect(paths.every((d) => d !== "")).toBe(true);
  });

  it("draws only the base ring and keeps the knob at the top without a timeline", () => {
    const view = buildPlayerRoundView(card({ durationMs: 0 }), NOW);
    expect(view.strokes).toHaveLength(2);
    expect(view.knob).toBe("");
    expect(view.timeText).not.toBe("");
  });

  it("draws nothing lit at the start of the track", () => {
    const view = buildPlayerRoundView(card({ positionMs: 0 }), NOW);
    const lit = view.strokes.slice(2);
    // Only the starting nub of the gradient stays; every other piece collapses.
    expect(lit).toHaveLength(1);
    expect(lit[0]?.color).toBe("rgb(56,189,248)");
  });

  it("passes the cover and the artist on and names a missing title", () => {
    const withCover = buildPlayerRoundView(card({}, "data:image/png;base64,AAAA"), NOW);
    expect(withCover.cover).toBe("data:image/png;base64,AAAA");
    expect(withCover.artist).toBe("Klangwerk");
    expect(buildPlayerRoundView(card({ title: "" }), NOW).title).toBe(UNKNOWN_TITLE);
    expect(buildPlayerRoundView(card({ artist: "" }), NOW).artist).toBe("");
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

const numbers = (text: string) => text.match(/-?[\d.]+/g)?.map(Number) ?? [];
// A stroke path is "M x y A r r 0 0 1 x y A r r 0 0 1 x y".
const chord = (d: string) => {
  const values = numbers(d);
  return Math.hypot(values.at(-2)! - values[0]!, values.at(-1)! - values[1]!);
};

describe("the player ring geometry", () => {
  it("marks the square view and passes the title on", () => {
    expect(buildPlayerView(card(), NOW).kind).toBe("square");
    expect(buildPlayerRoundView(card(), NOW).title).toBe("Midnight Horizon");
    expect(UNKNOWN_TITLE).not.toBe("");
  });

  it("puts the knob at the bottom halfway through, and builds the lit part from short pieces up to it", () => {
    const view = buildPlayerRoundView(card({ status: "paused", positionMs: 112_500 }), NOW);
    const [x, y] = numbers(view.knob);
    expect(x).toBe(240);
    expect(y).toBeGreaterThan(450);
    const lit = view.strokes.slice(2);
    expect(Math.max(...lit.map((stroke) => chord(stroke.d)))).toBeLessThan(15);
    expect(numbers(lit.at(-1)!.d).slice(-2)).toEqual([x, y]);
    // The pieces follow each other clockwise down the right half.
    const starts = lit.map((stroke) => numbers(stroke.d)[1]!);
    expect(starts).toEqual(starts.toSorted((a, b) => a - b));
    expect(starts.at(-1)).toBeGreaterThan(450);
  });
});
