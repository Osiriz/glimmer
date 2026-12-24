import { describe, expect, it } from "vitest";
import { GuildState, pickActivity } from "./guildState";
import { DISCORD_MAX_PEOPLE, DISCORD_MAX_VOICE_CHANNELS, DISCORD_MAX_VOICE_MEMBERS } from "../model";
import { WireActivitySchema, WireMessageSchema } from "./wire";
import type { WireMessage } from "./wire";

const GUILD = "123456789012345678";
const OTHER_GUILD = "290926798626999999";
const TEXT = "100000000000000001";
const VOICE = "100000000000000002";
const STAGE = "100000000000000003";
const VOICE_LATE = "100000000000000004";
const VOICE_UNKNOWN = "100000000000000005";
const HASH = "8342729096ea3675442027381ff50dfe";

// A user ID by number.
const uid = (n: number) => `2000000000000000${String(n).padStart(2, "0")}`;
// A message ID by number (larger is newer).
const mid = (n: number) => `3000000000000000${String(n).padStart(2, "0")}`;

// A complete user.
function user(n: number, extra: Record<string, unknown> = {}) {
  return { id: uid(n), username: `user${n}`, global_name: null, avatar: null, ...extra };
}

// A presence with optional activities.
function presence(n: number, status: string, activities: unknown[] = []) {
  return { user: { id: uid(n) }, status, activities };
}

// A full GUILD_CREATE payload.
function guildCreate(extra: Record<string, unknown> = {}) {
  return {
    id: GUILD,
    name: "Server",
    icon: HASH,
    member_count: 40,
    channels: [
      { id: TEXT, type: 0, name: "general", position: 0 },
      { id: VOICE, type: 2, name: "Lounge", position: 2 },
      { id: STAGE, type: 13, name: "Stage", position: 1 },
      { id: VOICE_LATE, type: 2, name: "Late", position: 3 },
      { id: "100000000000000009", type: 4, name: "Category", position: 0 },
    ],
    members: [
      { user: user(1), nick: "Luca" },
      { user: user(2, { global_name: "Mira" }) },
      { user: user(3) },
      { user: user(4, { bot: true }) },
      { user: user(5), avatar: HASH },
    ],
    presences: [
      presence(1, "online", [{ name: "Valorant", type: 0, timestamps: { start: 1000 } }]),
      presence(2, "idle"),
      presence(3, "dnd"),
      presence(4, "online"),
      presence(5, "online"),
      presence(6, "online"),
      presence(7, "offline"),
    ],
    voice_states: [{ user_id: uid(5), channel_id: VOICE, self_mute: true }],
    ...extra,
  };
}

// A message in the picked channel.
function message(n: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: mid(n),
    channel_id: TEXT,
    guild_id: GUILD,
    author: user(2, { global_name: "Mira" }),
    content: `message ${n}`,
    timestamp: "2026-12-09T12:00:00.000Z",
    type: 0,
    ...extra,
  };
}

// The same message as the REST client returns it.
const wire = (n: number, extra: Record<string, unknown> = {}): WireMessage =>
  WireMessageSchema.parse(message(n, extra));

// A state with the server loaded.
function loaded(channelId: string | null = TEXT): GuildState {
  const state = new GuildState(GUILD, channelId);
  state.apply("READY", { guilds: [{ id: GUILD }] });
  state.apply("GUILD_CREATE", guildCreate());
  return state;
}

const names = (state: GuildState) => state.selection().people.map((person) => person.name);
const activity = (value: Record<string, unknown>) => WireActivitySchema.parse(value);

describe("pickActivity", () => {
  it("prefers a stream, then a game, then music, then a custom status", () => {
    const listening = activity({ name: "Spotify", type: 2, details: "Song", timestamps: { start: 5 } });
    const custom = activity({ name: "Custom Status", type: 4, state: "brb" });
    const playing = activity({ name: "Game", type: 0, created_at: 7 });
    const streaming = activity({ name: "Twitch", type: 1, details: "Title" });
    expect(pickActivity([custom, listening])).toEqual({
      kind: "listening",
      name: "Spotify",
      detail: "Song",
      since: null,
    });
    expect(pickActivity([listening, playing, custom])).toEqual({
      kind: "playing",
      name: "Game",
      detail: null,
      since: 7,
    });
    expect(pickActivity([playing, streaming])).toMatchObject({
      kind: "streaming",
      detail: "Title",
      since: null,
    });
    expect(
      pickActivity([activity({ name: "Movie", type: 3 }), activity({ name: "Cup", type: 5 })])?.kind,
    ).toBe("competing");
  });

  it("builds the custom status from a standard emoji and the text", () => {
    expect(pickActivity([activity({ type: 4, state: "brb", emoji: { name: "☕" } })])?.name).toBe("☕ brb");
    expect(pickActivity([activity({ type: 4, emoji: { name: "x", id: "1" }, state: "away" })])?.name).toBe(
      "away",
    );
    expect(pickActivity([activity({ type: 4, emoji: { name: "☕" } })])?.name).toBe("☕");
    expect(pickActivity([activity({ type: 4, emoji: { name: null } })])).toBeNull();
    expect(pickActivity([activity({ type: 4 })])).toBeNull();
  });

  it("skips activities without a name and unknown types", () => {
    expect(pickActivity([activity({ name: "", type: 0 }), activity({ name: "x", type: 9 })])).toBeNull();
    expect(pickActivity([])).toBeNull();
  });

  it("prefers the start time over the creation time", () => {
    expect(
      pickActivity([activity({ name: "G", type: 0, timestamps: { start: 3 }, created_at: 9 })])?.since,
    ).toBe(3);
  });
});

describe("GuildState READY and GUILD_CREATE", () => {
  it("wants the newest message only with a channel", () => {
    expect(new GuildState(GUILD, TEXT).messageWanted).toBe(true);
    expect(new GuildState(GUILD, null).messageWanted).toBe(false);
  });

  it("notices when the bot is not in the server", () => {
    const state = new GuildState(GUILD, null);
    expect(state.apply("READY", { guilds: [{ id: OTHER_GUILD }] })).toBe(true);
    expect(state.missing).toBe(true);
    expect(state.apply("READY", "odd")).toBe(true);
    expect(state.missing).toBe(false);
    state.apply("READY", { guilds: [{ id: OTHER_GUILD }] });
    state.apply("GUILD_CREATE", guildCreate());
    expect(state.missing).toBe(false);
    expect(state.available).toBe(true);
  });

  it("ignores other servers and broken payloads", () => {
    const state = new GuildState(GUILD, null);
    expect(state.apply("GUILD_CREATE", guildCreate({ id: OTHER_GUILD }))).toBe(false);
    expect(state.apply("GUILD_CREATE", { id: "x" })).toBe(false);
    expect(state.apply("TYPING_START", {})).toBe(false);
    expect(state.available).toBe(false);
  });

  it("marks an unavailable server", () => {
    const state = loaded();
    expect(state.apply("GUILD_CREATE", { id: GUILD, unavailable: true })).toBe(true);
    expect(state.available).toBe(false);
  });

  it("starts empty again on READY", () => {
    const state = loaded();
    state.apply("READY", { guilds: [{ id: GUILD }] });
    expect(state.available).toBe(false);
    expect(state.selection().people).toEqual([]);
  });
});

describe("GuildState selection", () => {
  it("lists people online without bots, active ones first, then by status and name", () => {
    const state = loaded();
    const selection = state.selection();
    expect(selection.name).toBe("Server");
    expect(new URL(selection.iconUrl).pathname).toBe(`/icons/${GUILD}/${HASH}.png`);
    expect(selection.online).toBe(6);
    expect(selection.total).toBe(40);
    // Luca plays, user5 is in voice, user6 has no known name, user4 is a bot.
    expect(names(state)).toEqual(["Luca", "user5", "Mira", "user3"]);
    const [luca, five] = selection.people;
    expect(luca?.activity).toMatchObject({ kind: "playing", name: "Valorant", since: 1000 });
    expect(five?.voice).toBe(true);
    expect(new URL(five?.avatarUrl ?? "").pathname).toBe(
      `/guilds/${GUILD}/users/${uid(5)}/avatars/${HASH}.png`,
    );
    expect(selection.people.map((person) => person.status)).toEqual(["online", "online", "idle", "dnd"]);
  });

  it("puts a custom status with the ones that are just online", () => {
    const state = loaded();
    state.apply("PRESENCE_UPDATE", {
      guild_id: GUILD,
      ...presence(1, "online", [{ type: 4, state: "brb" }]),
    });
    expect(names(state)).toEqual(["user5", "Luca", "Mira", "user3"]);
  });

  it("groups voice channels by position with sorted members", () => {
    const state = loaded();
    for (const [n, channel] of [
      [1, VOICE],
      [3, STAGE],
      [6, VOICE_LATE],
      [8, VOICE_UNKNOWN],
    ] as const) {
      state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(n), channel_id: channel });
    }
    state.apply("VOICE_STATE_UPDATE", {
      guild_id: GUILD,
      user_id: uid(2),
      channel_id: VOICE,
      deaf: true,
      self_stream: true,
      self_video: true,
    });
    const voice = state.selection().voice;
    expect(voice.map((channel) => channel.name)).toEqual(["Stage", "Lounge", "Late"]);
    const lounge = voice[1];
    expect(lounge?.count).toBe(3);
    expect(lounge?.members.map((member) => member.name)).toEqual(["Luca", "Mira", "user5"]);
    expect(lounge?.members[1]).toMatchObject({ muted: false, deafened: true, live: true, video: true });
    expect(lounge?.members[2]).toMatchObject({ muted: true, deafened: false });
    // user6's name is unknown: listed with a placeholder and the default avatar.
    expect(voice[2]?.members[0]?.name).not.toBe("");
    expect(new URL(voice[2]?.members[0]?.avatarUrl ?? "").pathname).toMatch(/^\/embed\/avatars\/\d\.png$/);
  });

  it("lists a member without any name with a placeholder and skips members without a user", () => {
    const state = new GuildState(GUILD, null);
    state.apply(
      "GUILD_CREATE",
      guildCreate({
        channels: [{ id: VOICE, type: 2, position: 0 }],
        members: [{ user: { id: uid(1) } }, { nick: "no user" }],
        presences: [presence(1, "online")],
        voice_states: [{ user_id: uid(1), channel_id: VOICE }],
      }),
    );
    const selection = state.selection();
    expect(selection.people).toHaveLength(1);
    expect(selection.people[0]?.name).not.toBe("");
    expect(selection.voice[0]?.name).toBe("");
    expect(state.apply("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [{ nick: "no user" }] })).toBe(
      true,
    );
    expect(state.selection().people).toHaveLength(1);
  });

  it("caps the people and voice members", () => {
    const state = new GuildState(GUILD, null);
    const many = Array.from({ length: DISCORD_MAX_PEOPLE + 10 }, (_, i) => i + 10);
    state.apply(
      "GUILD_CREATE",
      guildCreate({
        members: many.map((n) => ({ user: user(n) })),
        presences: many.map((n) => presence(n, "online")),
        voice_states: many.map((n) => ({ user_id: uid(n), channel_id: VOICE })),
      }),
    );
    const selection = state.selection();
    expect(selection.people).toHaveLength(DISCORD_MAX_PEOPLE);
    expect(selection.voice[0]?.count).toBe(many.length);
    expect(selection.voice[0]?.members).toHaveLength(DISCORD_MAX_VOICE_MEMBERS);
  });

  it("names the channel even before its data arrived and shows none without a pick", () => {
    expect(new GuildState(GUILD, TEXT).selection().channel).toMatchObject({ message: null });
    expect(new GuildState(GUILD, TEXT).selection().channel?.name).not.toBe("");
    expect(loaded().selection().channel).toEqual({ name: "general", message: null });
    expect(loaded(null).selection().channel).toBeNull();
  });
});

describe("GuildState server events", () => {
  it("follows name and icon changes of the watched server only", () => {
    const state = loaded();
    expect(state.apply("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: null })).toBe(true);
    expect(state.selection()).toMatchObject({ name: "Renamed", iconUrl: "" });
    expect(state.apply("GUILD_UPDATE", { id: OTHER_GUILD, name: "x" })).toBe(false);
    expect(state.apply("GUILD_UPDATE", null)).toBe(false);
  });

  it("tells an outage from a removal", () => {
    const state = loaded();
    expect(state.apply("GUILD_DELETE", { id: GUILD, unavailable: true })).toBe(true);
    expect(state).toMatchObject({ available: false, missing: false });
    expect(state.apply("GUILD_DELETE", { id: GUILD })).toBe(true);
    expect(state.missing).toBe(true);
    expect(state.apply("GUILD_DELETE", { id: OTHER_GUILD })).toBe(false);
    expect(state.apply("GUILD_DELETE", {})).toBe(false);
  });

  it("follows channel changes", () => {
    const state = loaded();
    expect(state.apply("CHANNEL_UPDATE", { guild_id: GUILD, id: TEXT, type: 0, name: "chat" })).toBe(true);
    expect(state.selection().channel?.name).toBe("chat");
    expect(state.apply("CHANNEL_CREATE", { guild_id: GUILD, id: VOICE_UNKNOWN, type: 2, name: "New" })).toBe(
      true,
    );
    state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(1), channel_id: VOICE_UNKNOWN });
    expect(state.selection().voice.map((channel) => channel.name)).toContain("New");
    expect(state.apply("CHANNEL_DELETE", { guild_id: GUILD, id: VOICE_UNKNOWN, type: 2 })).toBe(true);
    expect(state.selection().voice.map((channel) => channel.name)).not.toContain("New");
    expect(state.apply("CHANNEL_DELETE", { guild_id: GUILD, id: VOICE_UNKNOWN, type: 2 })).toBe(false);
    expect(state.apply("CHANNEL_CREATE", { guild_id: OTHER_GUILD, id: TEXT, type: 0 })).toBe(false);
    expect(state.apply("CHANNEL_CREATE", { guild_id: GUILD, id: "x", type: 0 })).toBe(false);
  });
});

describe("GuildState member events", () => {
  it("counts only new members and follows nickname changes", () => {
    const state = loaded();
    expect(state.apply("GUILD_MEMBER_ADD", { guild_id: GUILD, user: user(1), nick: "Luca" })).toBe(true);
    expect(state.selection().total).toBe(40);
    state.apply("GUILD_MEMBER_ADD", { guild_id: GUILD, user: user(20) });
    expect(state.selection().total).toBe(41);
    state.apply("GUILD_MEMBER_UPDATE", { guild_id: GUILD, user: user(1), nick: "Lu" });
    expect(names(state)).toContain("Lu");
    expect(state.apply("GUILD_MEMBER_UPDATE", { guild_id: OTHER_GUILD, user: user(1) })).toBe(false);
    expect(state.apply("GUILD_MEMBER_UPDATE", { guild_id: GUILD, nick: "no user" })).toBe(false);
  });

  it("forgets a member that left", () => {
    const state = loaded();
    expect(state.apply("GUILD_MEMBER_REMOVE", { guild_id: GUILD, user: user(5) })).toBe(true);
    expect(names(state)).not.toContain("user5");
    expect(state.selection().voice).toEqual([]);
    expect(state.selection().total).toBe(39);
    expect(state.apply("GUILD_MEMBER_REMOVE", { guild_id: OTHER_GUILD, user: user(1) })).toBe(false);
    expect(state.apply("GUILD_MEMBER_REMOVE", { guild_id: GUILD })).toBe(false);
    const empty = new GuildState(GUILD, null);
    empty.apply("GUILD_MEMBER_REMOVE", { guild_id: GUILD, user: user(1) });
    expect(empty.selection().total).toBe(0);
  });

  it("fills in names from a member chunk", () => {
    const state = loaded();
    expect(state.unknownMemberIds()).toEqual([uid(6)]);
    expect(state.apply("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [{ user: user(6) }] })).toBe(true);
    expect(names(state)).toContain("user6");
    expect(state.unknownMemberIds()).toEqual([]);
    expect(state.apply("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [] })).toBe(false);
    expect(state.apply("GUILD_MEMBERS_CHUNK", { guild_id: OTHER_GUILD, members: [{ user: user(6) }] })).toBe(
      false,
    );
    expect(state.apply("GUILD_MEMBERS_CHUNK", { guild_id: GUILD })).toBe(false);
  });

  it("asks for at most 100 unknown members, those in voice included", () => {
    const state = new GuildState(GUILD, null);
    const many = Array.from({ length: 120 }, (_, i) => i);
    state.apply(
      "GUILD_CREATE",
      guildCreate({ members: [], presences: many.map((n) => presence(n, "online")), voice_states: [] }),
    );
    expect(state.unknownMemberIds()).toHaveLength(100);
    const one = new GuildState(GUILD, null);
    one.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(1), channel_id: VOICE });
    expect(one.unknownMemberIds()).toEqual([uid(1)]);
  });
});

describe("GuildState presences and voice", () => {
  it("adds, updates and removes online members", () => {
    const state = loaded();
    expect(state.apply("PRESENCE_UPDATE", { guild_id: GUILD, ...presence(3, "offline") })).toBe(true);
    expect(names(state)).not.toContain("user3");
    expect(state.selection().online).toBe(5);
    expect(state.apply("PRESENCE_UPDATE", { guild_id: OTHER_GUILD, ...presence(3, "online") })).toBe(false);
    expect(state.apply("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: "x" } })).toBe(false);
  });

  it("learns a new user from a full presence but not from a partial one", () => {
    const state = loaded();
    state.apply("PRESENCE_UPDATE", { guild_id: GUILD, user: user(30), status: "online", activities: [] });
    expect(names(state)).toContain("user30");
    state.apply("PRESENCE_UPDATE", { guild_id: GUILD, ...presence(31, "online") });
    expect(state.unknownMemberIds()).toContain(uid(31));
  });

  it("keeps known user fields when a presence carries only some", () => {
    const state = loaded();
    state.apply("PRESENCE_UPDATE", {
      guild_id: GUILD,
      user: { id: uid(2), avatar: HASH },
      status: "online",
      activities: [],
    });
    expect(names(state)).toContain("Mira");
    const mira = state.selection().people.find((person) => person.name === "Mira");
    expect(new URL(mira?.avatarUrl ?? "").pathname).toBe(`/avatars/${uid(2)}/${HASH}.png`);
    state.apply("PRESENCE_UPDATE", {
      guild_id: GUILD,
      user: { id: uid(2), username: "renamed", bot: true },
      status: "online",
    });
    expect(names(state)).not.toContain("Mira");
  });

  it("follows voice joins and leaves", () => {
    const state = loaded();
    expect(
      state.apply("VOICE_STATE_UPDATE", {
        guild_id: GUILD,
        user_id: uid(40),
        channel_id: VOICE,
        mute: true,
        self_deaf: true,
        member: { user: user(40), nick: "Guest" },
      }),
    ).toBe(true);
    const lounge = state.selection().voice.find((channel) => channel.name === "Lounge");
    expect(lounge?.members.find((member) => member.name === "Guest")).toMatchObject({
      muted: true,
      deafened: true,
    });
    state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(40), channel_id: null });
    state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(5), channel_id: null });
    expect(state.selection().voice).toEqual([]);
    expect(
      state.apply("VOICE_STATE_UPDATE", { guild_id: OTHER_GUILD, user_id: uid(5), channel_id: VOICE }),
    ).toBe(false);
    expect(state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, channel_id: VOICE })).toBe(false);
  });
});

// The message on the card.
const shown = (state: GuildState) => state.selection().channel?.message;

describe("GuildState newest message", () => {
  it("shows a message read through REST and clears it", () => {
    const state = loaded();
    expect(state.setLatestMessage(null)).toBe(false);
    expect(state.messageWanted).toBe(false);
    expect(state.setLatestMessage(wire(1))).toBe(true);
    expect(state.selection().channel?.message).toMatchObject({
      author: "Mira",
      text: "message 1",
      at: Date.parse("2026-12-09T12:00:00.000Z"),
    });
    expect(state.setLatestMessage(null)).toBe(true);
    expect(state.selection().channel?.message).toBeNull();
  });

  it("takes only newer messages of the picked channel", () => {
    const state = loaded();
    state.setLatestMessage(wire(5));
    expect(state.apply("MESSAGE_CREATE", message(4))).toBe(false);
    expect(state.apply("MESSAGE_CREATE", message(6, { channel_id: VOICE }))).toBe(false);
    expect(state.apply("MESSAGE_CREATE", message(6, { guild_id: OTHER_GUILD }))).toBe(false);
    expect(state.apply("MESSAGE_CREATE", message(6, { type: 7 }))).toBe(false);
    expect(state.apply("MESSAGE_CREATE", message(6, { timestamp: "never" }))).toBe(false);
    expect(state.apply("MESSAGE_CREATE", message(6, { timestamp: "1960-01-01T00:00:00Z" }))).toBe(false);
    expect(state.apply("MESSAGE_CREATE", { guild_id: GUILD, id: "x" })).toBe(false);
    expect(state.apply("MESSAGE_CREATE", message(6, { type: 19 }))).toBe(true);
    expect(state.selection().channel?.message?.text).toBe("message 6");
  });

  it("updates the shown message only", () => {
    const state = loaded();
    state.setLatestMessage(wire(5));
    expect(state.apply("MESSAGE_UPDATE", message(4, { content: "edit" }))).toBe(false);
    expect(state.apply("MESSAGE_UPDATE", message(5, { content: "edited" }))).toBe(true);
    expect(state.selection().channel?.message?.text).toBe("edited");
  });

  it("ignores messages without a picked channel", () => {
    expect(loaded(null).apply("MESSAGE_CREATE", message(1))).toBe(false);
  });

  it("names the author by nickname, display name or user name", () => {
    const state = loaded();
    state.setLatestMessage(wire(1, { member: { nick: "Event nick", avatar: HASH } }));
    expect(state.selection().channel?.message?.author).toBe("Event nick");
    expect(new URL(state.selection().channel?.message?.avatarUrl ?? "").pathname).toContain(
      `/guilds/${GUILD}/`,
    );
    state.setLatestMessage(wire(2, { author: user(1) }));
    expect(state.selection().channel?.message?.author).toBe("Luca");
    state.setLatestMessage(wire(3, { author: user(50) }));
    expect(state.selection().channel?.message?.author).toBe("user50");
    state.setLatestMessage(wire(4, { author: { id: uid(51) } }));
    expect(state.selection().channel?.message?.author).not.toBe("");
  });

  it("wants the newest message again after a new session, and shows the old one until then", () => {
    const state = loaded();
    state.setLatestMessage(wire(1));
    expect(state.messageWanted).toBe(false);
    state.apply("READY", { guilds: [{ id: GUILD }] });
    state.apply("GUILD_CREATE", guildCreate());
    expect(state.messageWanted).toBe(true);
    expect(state.selection().channel?.message).not.toBeNull();
    const without = loaded(null);
    without.apply("READY", { guilds: [{ id: GUILD }] });
    expect(without.messageWanted).toBe(false);
  });

  it("takes what was read after a new session, also when the shown message was deleted or edited", () => {
    const state = loaded();
    state.setLatestMessage(wire(5));
    state.apply("READY", { guilds: [{ id: GUILD }] });
    state.apply("GUILD_CREATE", guildCreate());
    expect(state.setLatestMessage(wire(3, { content: "older" }))).toBe(true);
    expect(shown(state)).toMatchObject({ text: "older" });
    state.apply("READY", { guilds: [{ id: GUILD }] });
    state.apply("GUILD_CREATE", guildCreate());
    expect(state.setLatestMessage(wire(3, { content: "edited" }))).toBe(true);
    expect(shown(state)).toMatchObject({ text: "edited" });
    // A message that arrived live meanwhile is newer than what was read.
    state.apply("READY", { guilds: [{ id: GUILD }] });
    state.apply("GUILD_CREATE", guildCreate());
    state.apply("MESSAGE_CREATE", { ...wire(9, { content: "live" }), channel_id: TEXT, guild_id: GUILD });
    expect(state.setLatestMessage(wire(3))).toBe(false);
    expect(shown(state)).toMatchObject({ text: "live" });
  });

  it("wants the next message when the shown one is deleted", () => {
    const state = loaded();
    expect(state.apply("MESSAGE_DELETE", { id: mid(1), channel_id: TEXT, guild_id: GUILD })).toBe(false);
    state.setLatestMessage(wire(5));
    expect(state.apply("MESSAGE_DELETE", { id: mid(4), channel_id: TEXT })).toBe(false);
    expect(state.apply("MESSAGE_DELETE", { id: mid(5), channel_id: VOICE })).toBe(false);
    expect(state.apply("MESSAGE_DELETE", { id: mid(5), channel_id: TEXT })).toBe(true);
    expect(state.messageWanted).toBe(true);
    expect(state.selection().channel?.message).toBeNull();
    state.setLatestMessage(wire(5));
    expect(state.apply("MESSAGE_DELETE_BULK", { ids: [mid(3)], channel_id: TEXT })).toBe(false);
    expect(state.apply("MESSAGE_DELETE_BULK", { ids: "x", channel_id: TEXT })).toBe(false);
    expect(state.apply("MESSAGE_DELETE_BULK", { ids: [mid(5)], channel_id: VOICE })).toBe(false);
    expect(state.apply("MESSAGE_DELETE_BULK", { ids: [mid(3), mid(5)], channel_id: TEXT })).toBe(true);
    expect(state.messageWanted).toBe(true);
  });
});

// The card text of a message with the given fields.
function textOf(extra: Record<string, unknown>): string {
  const state = loaded();
  state.setLatestMessage(wire(1, extra));
  return state.selection().channel?.message?.text ?? "";
}

describe("GuildState message text", () => {
  it("makes mentions, channels and custom emoji readable", () => {
    const text = textOf({
      content: `hi <@${uid(1)}> and <@!${uid(60)}>\n<@${uid(61)}> <@&123> in <#${TEXT}> <#${VOICE_UNKNOWN}> <:wave:123> <a:dance:456>`,
      mentions: [user(60, { global_name: "Sixty" })],
    });
    expect(text).toContain("@Luca");
    expect(text).toContain("@Sixty");
    expect(text).toContain("#general");
    expect(text).toContain(":wave:");
    expect(text).toContain(":dance:");
    expect(text).not.toMatch(/[<>\n]/);
  });

  it("describes a message without text", () => {
    const attachment = textOf({ content: "", attachments: [{}] });
    const sticker = textOf({ content: "", sticker_items: [{ name: "Wave" }] });
    const embed = textOf({ content: " ", embeds: [{}] });
    expect(sticker).toContain("Wave");
    expect(new Set([attachment, sticker, embed]).size).toBe(3);
    for (const text of [attachment, embed]) expect(text).not.toBe("");
    expect(textOf({ content: "", sticker_items: [{ name: "" }] })).toBe("");
  });
});

describe("pickActivity details and ties", () => {
  it("keeps the detail only for a stream and for music", () => {
    const playing = activity({ name: "Game", type: 0, details: "Ranked" });
    const watching = activity({ name: "Movie", type: 3, details: "Part 2" });
    expect(pickActivity([playing])?.detail).toBeNull();
    expect(pickActivity([watching])?.detail).toBeNull();
  });

  it("keeps the first of two activities of the same kind", () => {
    const first = activity({ name: "First", type: 0 });
    const second = activity({ name: "Second", type: 0 });
    expect(pickActivity([first, second])?.name).toBe("First");
    expect(pickActivity([second, first])?.name).toBe("Second");
  });
});

describe("GuildState before and after resets", () => {
  it("starts without a name or an icon", () => {
    const selection = new GuildState(GUILD, null).selection();
    expect(selection.name).toBe("");
    expect(selection.iconUrl).toBe("");
  });

  it("does not report missing when the server is one of several", () => {
    const state = new GuildState(GUILD, null);
    state.apply("READY", { guilds: [{ id: OTHER_GUILD }, { id: GUILD }] });
    expect(state.missing).toBe(false);
  });

  it("forgets channels, members, presences and voice states on READY", () => {
    const state = loaded();
    state.apply("READY", { guilds: [{ id: GUILD }] });
    expect(state.selection().online).toBe(0);
    expect(state.unknownMemberIds()).toEqual([]);
    expect(state.selection().channel?.name).toBe(new GuildState(GUILD, TEXT).selection().channel?.name);
    // The same member comes back with a partial presence only: nothing is known about them any more.
    state.apply("PRESENCE_UPDATE", { guild_id: GUILD, ...presence(1, "online") });
    expect(names(state)).toEqual([]);
    expect(state.unknownMemberIds()).toEqual([uid(1)]);
    // A channel that shows up again does not bring the old voice members back.
    state.apply("CHANNEL_CREATE", { guild_id: GUILD, id: VOICE, type: 2, name: "Lounge" });
    expect(state.selection().voice).toEqual([]);
  });

  it("replaces channels, members, presences and voice states on every GUILD_CREATE", () => {
    const channelsOnly = loaded();
    channelsOnly.apply(
      "GUILD_CREATE",
      guildCreate({
        channels: [{ id: TEXT, type: 0, name: "general", position: 0 }],
        voice_states: [{ user_id: uid(5), channel_id: VOICE }],
      }),
    );
    expect(channelsOnly.selection().voice).toEqual([]);

    const membersOnly = loaded();
    membersOnly.apply("GUILD_CREATE", guildCreate({ members: [], presences: [presence(1, "online")] }));
    expect(names(membersOnly)).toEqual([]);
    expect(membersOnly.unknownMemberIds()).toContain(uid(1));

    const presencesOnly = loaded();
    presencesOnly.apply("GUILD_CREATE", guildCreate({ presences: [], voice_states: [] }));
    expect(presencesOnly.selection().online).toBe(0);
    expect(names(presencesOnly)).toEqual([]);

    const voiceOnly = loaded();
    voiceOnly.apply("GUILD_CREATE", guildCreate({ voice_states: [] }));
    expect(voiceOnly.selection().voice).toEqual([]);
  });
});

describe("GuildState selection details", () => {
  it("uses the server avatar of a member in voice", () => {
    const state = loaded();
    const lounge = state.selection().voice.find((channel) => channel.name === "Lounge");
    const member = lounge?.members.find((entry) => entry.name === "user5");
    expect(new URL(member?.avatarUrl ?? "").pathname).toBe(
      `/guilds/${GUILD}/users/${uid(5)}/avatars/${HASH}.png`,
    );
  });

  it("shows at most the maximum number of voice channels, the first ones by position", () => {
    const state = loaded();
    state.apply("CHANNEL_CREATE", { guild_id: GUILD, id: VOICE_UNKNOWN, type: 2, name: "Zero", position: 0 });
    state.apply("CHANNEL_CREATE", {
      guild_id: GUILD,
      id: "100000000000000006",
      type: 2,
      name: "Five",
      position: 5,
    });
    // Three more channels, further down: one more than the card takes.
    const below = ["100000000000000010", "100000000000000011", "100000000000000012"];
    for (const [n, id] of below.entries()) {
      state.apply("CHANNEL_CREATE", { guild_id: GUILD, id, type: 2, name: `Below ${n}`, position: 6 + n });
      state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(20 + n), channel_id: id });
    }
    for (const [n, channel] of [
      [1, VOICE],
      [2, STAGE],
      [3, VOICE_LATE],
      [6, VOICE_UNKNOWN],
      [7, "100000000000000006"],
    ] as const) {
      state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(n), channel_id: channel });
    }
    state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(5), channel_id: null });
    const listed = state.selection().voice.map((channel) => channel.name);
    expect(listed).toHaveLength(DISCORD_MAX_VOICE_CHANNELS);
    expect(listed).toEqual(["Zero", "Stage", "Lounge", "Late", "Five", "Below 0"]);
  });

  it("does not show a voice state of a channel kind it does not store", () => {
    const state = loaded();
    state.apply("VOICE_STATE_UPDATE", {
      guild_id: GUILD,
      user_id: uid(1),
      channel_id: "100000000000000009",
    });
    expect(state.selection().voice.map((channel) => channel.name)).toEqual(["Lounge"]);
  });

  it("no longer marks a member as in voice after they left the channel", () => {
    const state = loaded();
    const voiceFlag = (name: string) =>
      state.selection().people.find((person) => person.name === name)?.voice;
    expect(voiceFlag("user5")).toBe(true);
    state.apply("VOICE_STATE_UPDATE", { guild_id: GUILD, user_id: uid(5), channel_id: null });
    expect(voiceFlag("user5")).toBe(false);
    expect(state.unknownMemberIds()).not.toContain(uid(5));
  });
});

describe("GuildState member events details", () => {
  it("does not count a member that an update announces as new", () => {
    const state = loaded();
    state.apply("GUILD_MEMBER_UPDATE", { guild_id: GUILD, user: user(20) });
    expect(state.selection().total).toBe(40);
  });

  it("forgets the presence and the name of a member that left", () => {
    const state = loaded();
    state.apply("GUILD_MEMBER_REMOVE", { guild_id: GUILD, user: user(1) });
    expect(state.selection().online).toBe(5);
    state.apply("PRESENCE_UPDATE", { guild_id: GUILD, ...presence(1, "online") });
    expect(names(state)).not.toContain("Luca");
    expect(state.unknownMemberIds()).toContain(uid(1));
  });
});

describe("GuildState message details", () => {
  it("does not take a message with the id of the shown one as newer", () => {
    const state = loaded();
    state.setLatestMessage(wire(5));
    expect(state.apply("MESSAGE_CREATE", message(5, { content: "again" }))).toBe(false);
    expect(state.selection().channel?.message?.text).toBe("message 5");
    expect(state.setLatestMessage(wire(5, { content: "again" }))).toBe(false);
  });

  it("accepts a message sent exactly at the epoch", () => {
    const state = loaded();
    expect(state.setLatestMessage(wire(1, { timestamp: "1970-01-01T00:00:00.000Z" }))).toBe(true);
    expect(state.selection().channel?.message?.at).toBe(0);
  });

  it("ignores an edit while no message is shown", () => {
    const state = loaded();
    expect(state.apply("MESSAGE_UPDATE", message(4, { content: "edit" }))).toBe(false);
    expect(state.selection().channel?.message).toBeNull();
  });
});

describe("GuildState message text details", () => {
  it("collapses runs of blanks and line breaks and trims the ends", () => {
    expect(textOf({ content: "a  \n\n b" })).toBe("a b");
    expect(textOf({ content: "  hi  " })).toBe("hi");
  });

  it("treats a message of blanks like an empty one", () => {
    expect(textOf({ content: " \n ", embeds: [{}] })).toBe(textOf({ content: "", embeds: [{}] }));
    expect(textOf({ content: " ", embeds: [{}] })).not.toBe(" ");
  });

  it("gives a word to a mention of an unknown user, a role and an unknown channel", () => {
    expect(textOf({ content: `<@${uid(61)}>` })).toMatch(/^@\S+$/);
    expect(textOf({ content: "<@&123>" })).not.toBe("");
    expect(textOf({ content: `<#${VOICE_UNKNOWN}>` })).toMatch(/^#\S+$/);
  });

  it("copes with an empty sticker list", () => {
    expect(textOf({ content: "", sticker_items: [], embeds: [{}] })).not.toBe("");
    expect(textOf({ content: "", sticker_items: [] })).toBe("");
  });
});
