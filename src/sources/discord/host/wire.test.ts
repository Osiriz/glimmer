import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
  guildIconUrl,
  isDiscordImageUrl,
  lenientArray,
  memberAvatarUrl,
  userAvatarUrl,
  WireActivitySchema,
  WireChannelSchema,
  WireGuildSchema,
  WireMemberSchema,
  WireMessageSchema,
  WirePresenceSchema,
  WireUserSchema,
  WireVoiceStateSchema,
} from "./wire";

const USER = "80351110224678912";
const GUILD = "123456789012345678";
const HASH = "8342729096ea3675442027381ff50dfe";

describe("lenientArray", () => {
  it("drops broken entries and treats a non-array as empty", () => {
    const schema = lenientArray(z.number());
    expect(schema.parse([1, "x", 2])).toEqual([1, 2]);
    expect(schema.parse("not a list")).toEqual([]);
  });

  it("gives an empty list, not a placeholder entry, for a non-array", () => {
    expect(lenientArray(z.string()).parse(42)).toEqual([]);
    expect(lenientArray(z.string()).parse(["a", 1, "b"])).toEqual(["a", "b"]);
  });
});

describe("WireUserSchema", () => {
  it.each([`${HASH}/../x`, `x/${HASH}`, `b_${HASH}`, HASH.slice(1)])(
    "drops %s, which is no hash",
    (avatar) => {
      expect(WireUserSchema.parse({ id: USER, avatar }).avatar).toBeNull();
    },
  );

  it("fills missing fields with neutral values and drops odd hashes", () => {
    expect(WireUserSchema.parse({ id: USER })).toEqual({
      id: USER,
      username: null,
      global_name: null,
      avatar: null,
      bot: false,
    });
    expect(WireUserSchema.parse({ id: USER, avatar: "../evil", username: 5, bot: "yes" })).toMatchObject({
      avatar: null,
      username: null,
      bot: false,
    });
    expect(WireUserSchema.parse({ id: USER, avatar: `a_${HASH}`, bot: true })).toMatchObject({
      avatar: `a_${HASH}`,
      bot: true,
    });
    expect(WireUserSchema.safeParse({ id: "abc" }).success).toBe(false);
  });
});

describe("other wire schemas", () => {
  it("read members, channels and activities leniently", () => {
    expect(WireMemberSchema.parse({ user: "broken", nick: "Nick" })).toEqual({
      user: undefined,
      nick: "Nick",
      avatar: null,
    });
    expect(WireChannelSchema.parse({ id: GUILD, type: 0, position: "x" })).toEqual({
      id: GUILD,
      type: 0,
      name: null,
      position: 0,
    });
    expect(WireChannelSchema.parse({ id: GUILD, type: 0 }).position).toBe(0);
    expect(
      WireActivitySchema.parse({ name: 1, type: "x", created_at: -1, timestamps: "x", emoji: "x" }),
    ).toEqual({
      name: "",
      type: 0,
      created_at: undefined,
      timestamps: undefined,
      details: null,
      state: null,
      emoji: null,
    });
    expect(
      WireActivitySchema.parse({ name: "a", type: 4, timestamps: { start: -5 }, emoji: { name: "x" } }),
    ).toMatchObject({
      timestamps: { start: undefined },
      emoji: { name: "x", id: null },
    });
  });

  it("read presences, voice states and messages", () => {
    expect(
      WirePresenceSchema.parse({ user: { id: USER }, status: 5, activities: [{ name: "a", type: 0 }, 1] }),
    ).toMatchObject({
      status: "offline",
      activities: [{ name: "a", type: 0 }],
    });
    const voice = WireVoiceStateSchema.parse({
      user_id: USER,
      channel_id: "x",
      self_mute: true,
      member: "x",
    });
    expect(voice).toMatchObject({ channel_id: null, self_mute: true, mute: false });
    expect(voice.member).toBeUndefined();
    const message = WireMessageSchema.parse({
      id: GUILD,
      channel_id: GUILD,
      author: { id: USER },
      timestamp: "2026-12-09T12:00:00.000Z",
      content: 5,
      type: "x",
      attachments: "x",
      embeds: "x",
      mentions: "x",
    });
    expect(message).toMatchObject({ content: "", type: 0, attachments: [], embeds: [], mentions: [] });
    expect(message.sticker_items).toBeUndefined();
    expect(
      WireMessageSchema.parse({ ...message, sticker_items: [{ name: "wave" }, { name: 1 }] }).sticker_items,
    ).toEqual([{ name: "wave" }, { name: "" }]);
  });

  it("read a guild with broken parts", () => {
    const guild = WireGuildSchema.parse({
      id: GUILD,
      name: 5,
      member_count: -1,
      members: [{ user: { id: USER } }],
      presences: [{ user: { id: "bad" } }],
      voice_states: "x",
      channels: [{ id: GUILD, type: 2, name: "Lounge" }],
    });
    expect(guild).toMatchObject({
      name: "",
      icon: null,
      member_count: 0,
      unavailable: false,
      presences: [],
      voice_states: [],
    });
    expect(guild.members).toHaveLength(1);
    expect(guild.channels).toHaveLength(1);
  });
});

describe("image addresses", () => {
  it("point at the CDN with the user's, the member's or the default picture", () => {
    const own = new URL(userAvatarUrl({ id: USER, avatar: HASH }));
    expect(own.hostname).toBe("cdn.discordapp.com");
    expect(own.pathname).toBe(`/avatars/${USER}/${HASH}.png`);
    expect(own.searchParams.get("size")).toBe("64");
    const fallback = new URL(userAvatarUrl({ id: USER, avatar: null }));
    expect(fallback.pathname).toBe(`/embed/avatars/${Number((BigInt(USER) >> 22n) % 6n)}.png`);
    const member = new URL(memberAvatarUrl(GUILD, { id: USER, avatar: null }, HASH));
    expect(member.pathname).toBe(`/guilds/${GUILD}/users/${USER}/avatars/${HASH}.png`);
    expect(memberAvatarUrl(GUILD, { id: USER, avatar: HASH }, null)).toBe(
      userAvatarUrl({ id: USER, avatar: HASH }),
    );
    expect(new URL(guildIconUrl(GUILD, HASH)).pathname).toBe(`/icons/${GUILD}/${HASH}.png`);
    expect(guildIconUrl(GUILD, null)).toBe("");
  });

  it("are only fetched from the CDN over https", () => {
    expect(isDiscordImageUrl(userAvatarUrl({ id: USER, avatar: HASH }))).toBe(true);
    expect(isDiscordImageUrl("http://cdn.discordapp.com/x.png")).toBe(false);
    expect(isDiscordImageUrl("https://cdn.discordapp.com.evil.test/x.png")).toBe(false);
    expect(isDiscordImageUrl("file:///C:/x.png")).toBe(false);
    expect(isDiscordImageUrl("not a url")).toBe(false);
  });
});
