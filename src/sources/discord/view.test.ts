import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import type { DiscordActivity, DiscordServerCard, DiscordVoiceMember } from "./model";
import { activityText, buildDiscordView, formatAgo, formatElapsed } from "./view";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 9, 12);

// A voice member, live or not.
function member(live = false): DiscordVoiceMember {
  return { name: "member", avatar: "", muted: false, deafened: false, live, video: false };
}

// A server card with one person per kind of row.
function card(overrides: Partial<DiscordServerCard> = {}): DiscordServerCard {
  return {
    kind: "server",
    name: "Server",
    icon: "",
    online: 14,
    total: 40,
    voice: [
      { name: "Lounge", count: 5, members: [member(), member(true)] },
      { name: "Quiet", count: 1, members: [member()] },
    ],
    channel: {
      name: "general",
      message: { author: "Mira", avatar: "", text: "Patch notes", at: NOW - 2 * MIN },
    },
    people: [
      {
        name: "Luca",
        avatar: "",
        status: "online",
        activity: { kind: "playing", name: "Valorant", detail: null, since: NOW - 42 * MIN },
        voice: false,
      },
      { name: "Jana", avatar: "", status: "online", activity: null, voice: true },
      { name: "Finn", avatar: "", status: "dnd", activity: null, voice: false },
      { name: "Moritz", avatar: "", status: "idle", activity: null, voice: false },
      {
        name: "Ada",
        avatar: "",
        status: "online",
        activity: { kind: "custom", name: "brb", detail: null, since: null },
        voice: false,
      },
    ],
    stale: false,
    ...overrides,
  };
}

describe("formatElapsed", () => {
  it("carries minutes, hours and days", () => {
    expect(digitGroups(formatElapsed(-5))).toEqual(["0"]);
    expect(digitGroups(formatElapsed(42 * MIN + 59_000))).toEqual(["42"]);
    expect(digitGroups(formatElapsed(HOUR))).toEqual(["1"]);
    expect(digitGroups(formatElapsed(2 * HOUR + 5 * MIN))).toEqual(["2", "5"]);
    expect(digitGroups(formatElapsed(3 * DAY + 5 * HOUR))).toEqual(["3"]);
  });

  it("keeps the units apart", () => {
    const texts = [formatElapsed(MIN), formatElapsed(HOUR), formatElapsed(DAY)];
    expect(new Set(texts).size).toBe(3);
  });
});

describe("formatAgo", () => {
  it("carries the age and treats the future as now", () => {
    expect(digitGroups(formatAgo(NOW - 30_000, NOW))).toEqual([]);
    expect(formatAgo(NOW + MIN, NOW)).toBe(formatAgo(NOW, NOW));
    expect(digitGroups(formatAgo(NOW - 5 * MIN, NOW))).toEqual(["5"]);
    expect(digitGroups(formatAgo(NOW - 3 * HOUR, NOW))).toEqual(["3"]);
    expect(digitGroups(formatAgo(NOW - 4 * DAY, NOW))).toEqual(["4"]);
    expect(
      new Set([formatAgo(NOW - MIN, NOW), formatAgo(NOW - HOUR, NOW), formatAgo(NOW - DAY, NOW)]).size,
    ).toBe(3);
  });
});

// An activity named "Name" of the given kind.
function of(kind: DiscordActivity["kind"], detail: string | null = null): DiscordActivity {
  return { kind, name: "Name", detail, since: null };
}

describe("activityText", () => {
  it("names the activity and tells the kinds apart", () => {
    const kinds = ["playing", "streaming", "listening", "watching", "competing"] as const;
    const texts = kinds.map((kind) => activityText(of(kind)));
    for (const text of texts) expect(text).toContain("Name");
    expect(new Set(texts).size).toBe(kinds.length);
  });

  it("shows the custom status as it is and adds useful details", () => {
    expect(activityText(of("custom"))).toBe("Name");
    expect(activityText(of("listening", "Song"))).toContain("Song");
    expect(activityText(of("listening", "Song"))).toContain("Name");
    expect(activityText(of("streaming", "Stream title"))).toContain("Stream title");
  });

  it("refuses an unknown kind", () => {
    const unknown = { kind: "unknown", name: "x", detail: null, since: null } as unknown as DiscordActivity;
    expect(() => activityText(unknown)).toThrow();
  });
});

describe("buildDiscordView", () => {
  it("derives the header and the people rows", () => {
    const view = buildDiscordView(card(), NOW);
    expect(view.name).toBe("Server");
    expect(view.live).toBe(true);
    expect(digitGroups(view.onlineText)).toEqual(["14"]);
    expect(digitGroups(view.peopleTitle)).toEqual(["14"]);
    const [luca, jana, finn, moritz, ada] = view.people;
    expect(luca?.text).toContain("Valorant");
    expect(digitGroups(luca?.elapsed ?? "")).toEqual(["42"]);
    expect(ada?.text).toBe("brb");
    expect(ada?.elapsed).toBe("");
    expect(jana?.voice).toBe(true);
    expect(jana?.elapsed).toBe("");
    expect(new Set([jana?.text, finn?.text, moritz?.text]).size).toBe(3);
    expect(finn?.status).toBe("dnd");
  });

  it("derives the voice channels with the members that are not shown", () => {
    const [lounge, quiet] = buildDiscordView(card(), NOW).voice;
    expect(digitGroups(lounge?.countText ?? "")).toEqual(["5"]);
    expect(digitGroups(lounge?.moreText ?? "")).toEqual(["3"]);
    expect(lounge?.live).toBe(true);
    expect(quiet?.moreText).toBe("");
    expect(quiet?.live).toBe(false);
  });

  it("derives the channel with and without a message", () => {
    const channel = buildDiscordView(card(), NOW).channel;
    expect(channel).toMatchObject({ author: "Mira", text: "Patch notes", empty: false });
    expect(channel?.name).toContain("general");
    expect(digitGroups(channel?.ago ?? "")).toEqual(["2"]);
    const empty = buildDiscordView(card({ channel: { name: "general", message: null } }), NOW).channel;
    expect(empty).toMatchObject({ ago: "", author: "", avatar: "", empty: true });
    expect(empty?.text).not.toBe("");
    expect(buildDiscordView(card({ channel: null }), NOW).channel).toBeNull();
  });

  it("marks a stale card as not live", () => {
    expect(buildDiscordView(card({ stale: true }), NOW).live).toBe(false);
  });
});

describe("view boundaries", () => {
  it("formatElapsed switches to the next unit exactly at the hour and the day", () => {
    expect(digitGroups(formatElapsed(HOUR - 1))).toEqual(["59"]);
    expect(digitGroups(formatElapsed(DAY - 1))).toEqual(["23", "59"]);
    expect(digitGroups(formatElapsed(DAY))).toEqual(["1"]);
    expect(digitGroups(formatElapsed(DAY + 23 * HOUR))).toEqual(["1"]);
  });

  it("formatAgo switches to the next unit exactly at the minute, the hour and the day", () => {
    const justNow = formatAgo(NOW, NOW);
    expect(justNow).not.toBe("");
    expect(formatAgo(NOW - (MIN - 1), NOW)).toBe(justNow);
    expect(digitGroups(formatAgo(NOW - MIN, NOW))).toEqual(["1"]);
    expect(digitGroups(formatAgo(NOW - (HOUR - 1), NOW))).toEqual(["59"]);
    expect(digitGroups(formatAgo(NOW - HOUR, NOW))).toEqual(["1"]);
    expect(digitGroups(formatAgo(NOW - (DAY - 1), NOW))).toEqual(["23"]);
    expect(digitGroups(formatAgo(NOW - DAY, NOW))).toEqual(["1"]);
  });

  it("activityText tells competing apart from a custom status and never prints a missing detail", () => {
    expect(activityText(of("competing"))).toContain("Name");
    expect(activityText(of("competing"))).not.toBe(activityText(of("custom")));
    expect(activityText(of("listening"))).toContain("Name");
    expect(activityText(of("listening"))).not.toContain("null");
    expect(activityText(of("listening"))).not.toBe(activityText(of("listening", "Song")));
  });

  it("activityText names an unknown kind in its error", () => {
    const unknown = {
      kind: "bogus-kind",
      name: "x",
      detail: null,
      since: null,
    } as unknown as DiscordActivity;
    expect(() => activityText(unknown)).toThrow(/bogus-kind/);
  });

  it("shows a member in a voice channel differently from one who is only online", () => {
    const base = { name: "P", avatar: "", status: "online", activity: null } as const;
    const view = buildDiscordView(
      card({
        people: [
          { ...base, voice: true },
          { ...base, voice: false },
        ],
      }),
      NOW,
    );
    const [inVoice, plain] = view.people;
    expect(inVoice?.text).not.toBe("");
    expect(inVoice?.text).not.toBe(plain?.text);
  });
});
