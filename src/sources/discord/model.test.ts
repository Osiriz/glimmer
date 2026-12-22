import { describe, expect, it } from "vitest";
import {
  buildDiscordCard,
  clip,
  DISCORD_ID_PATTERN,
  DISCORD_MAX_ACTIVITY_LENGTH,
  DISCORD_MAX_LIST,
  DISCORD_MAX_MESSAGE_LENGTH,
  DISCORD_MAX_NAME_LENGTH,
  DISCORD_MAX_PEOPLE,
  DISCORD_MAX_VOICE_CHANNELS,
  DISCORD_MAX_VOICE_MEMBERS,
  DISCORD_TOKEN_PATTERN,
  DiscordActivityKindSchema,
  DiscordActivitySchema,
  DiscordCardSchema,
  DiscordListSchema,
  DiscordMessageSchema,
  DiscordOptionSchema,
  DiscordPersonSchema,
  DiscordServerCardSchema,
  DiscordStatusSchema,
  DiscordStatusValueSchema,
  DiscordVoiceChannelSchema,
  DiscordVoiceMemberSchema,
  discordIntents,
  selectionImageUrls,
} from "./model";
import { messageCard } from "../../sourcekit/messageCard";
import type { DiscordPersonInput, DiscordSelection, DiscordVoiceMemberInput } from "./model";

const ICON = "https://cdn.discordapp.com/icons/1/icon.png";
const avatar = (n: number) => `https://cdn.discordapp.com/avatars/${n}/a.png`;

// A voice member with the given avatar number.
function voiceMember(n: number): DiscordVoiceMemberInput {
  return {
    name: `voice ${n}`,
    avatarUrl: avatar(n),
    muted: false,
    deafened: false,
    live: false,
    video: false,
  };
}

// An online member with the given avatar number.
function person(n: number, overrides: Partial<DiscordPersonInput> = {}): DiscordPersonInput {
  return {
    name: `person ${n}`,
    avatarUrl: avatar(n),
    status: "online",
    activity: null,
    voice: false,
    ...overrides,
  };
}

// A small selection with one voice channel, a channel message and two people.
function selection(overrides: Partial<DiscordSelection> = {}): DiscordSelection {
  return {
    name: "Server",
    iconUrl: ICON,
    online: 14,
    total: 40,
    voice: [{ name: "Lounge", count: 2, members: [voiceMember(1), voiceMember(2)] }],
    channel: {
      name: "general",
      message: { author: "author", avatarUrl: avatar(1), text: "hello", at: 1000 },
    },
    people: [
      person(1, { activity: { kind: "playing", name: "Game", detail: null, since: 500 } }),
      person(3, { status: "dnd" }),
    ],
    ...overrides,
  };
}

describe("input patterns", () => {
  it("accept a token of three base64url parts and decimal IDs", () => {
    expect(DISCORD_TOKEN_PATTERN.test(`${"M".repeat(26)}.${"G".repeat(6)}.${"x_-".repeat(13)}`)).toBe(true);
    expect(DISCORD_TOKEN_PATTERN.test("a.b.c")).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(`${"M".repeat(26)}.${"G".repeat(6)}`)).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(`Bot ${"M".repeat(26)}.${"G".repeat(6)}.${"x".repeat(38)}`)).toBe(
      false,
    );
    expect(DISCORD_ID_PATTERN.test("123456789012345678")).toBe(true);
    expect(DISCORD_ID_PATTERN.test("12345")).toBe(false);
    expect(DISCORD_ID_PATTERN.test("../123456789012345678")).toBe(false);
  });
});

describe("clip", () => {
  it("keeps short text and cuts long text without trailing blanks", () => {
    expect(clip("abc", 3)).toBe("abc");
    expect(clip("ab cd", 3)).toBe("ab");
    expect(clip("abcdef", 4)).toHaveLength(4);
  });
});

describe("selectionImageUrls", () => {
  it("lists every image once and skips missing ones", () => {
    const urls = selectionImageUrls(
      selection({ people: [person(1), person(4), person(5, { avatarUrl: "" })] }),
    );
    expect(urls).toEqual([ICON, avatar(1), avatar(2), avatar(4)]);
  });

  it("works without a channel or a message", () => {
    expect(selectionImageUrls(selection({ iconUrl: "", channel: null, voice: [], people: [] }))).toEqual([]);
    expect(
      selectionImageUrls(selection({ channel: { name: "x", message: null }, voice: [], people: [] })),
    ).toEqual([ICON]);
  });
});

describe("buildDiscordCard", () => {
  it("puts the downloaded images in and keeps the data", () => {
    const images = new Map([
      [ICON, "data:image/png;base64,icon"],
      [avatar(1), "data:image/png;base64,one"],
    ]);
    const card = buildDiscordCard(selection(), images, false);
    expect(DiscordServerCardSchema.parse(card)).toEqual(card);
    expect(card.icon).toBe("data:image/png;base64,icon");
    expect(card.online).toBe(14);
    expect(card.total).toBe(40);
    expect(card.voice[0]?.members.map((member) => member.avatar)).toEqual(["data:image/png;base64,one", ""]);
    expect(card.channel?.message).toEqual({
      author: "author",
      avatar: "data:image/png;base64,one",
      text: "hello",
      at: 1000,
    });
    expect(card.people[0]?.activity).toEqual({ kind: "playing", name: "Game", detail: null, since: 500 });
    expect(card.people[1]).toMatchObject({ status: "dnd", activity: null, avatar: "" });
    expect(card.stale).toBe(false);
  });

  it("marks a stale card and copes without a channel or message", () => {
    expect(buildDiscordCard(selection({ channel: null }), new Map(), true)).toMatchObject({
      channel: null,
      stale: true,
    });
    expect(
      buildDiscordCard(selection({ channel: { name: "x", message: null } }), new Map(), false).channel,
    ).toEqual({
      name: "x",
      message: null,
    });
  });

  it("caps the lists and long third-party text", () => {
    const long = "x".repeat(1000);
    const card = buildDiscordCard(
      selection({
        name: long,
        voice: Array.from({ length: DISCORD_MAX_VOICE_CHANNELS + 2 }, () => ({
          name: long,
          count: 20,
          members: Array.from({ length: DISCORD_MAX_VOICE_MEMBERS + 3 }, (_, i) => voiceMember(i)),
        })),
        channel: { name: long, message: { author: long, avatarUrl: "", text: long, at: 0 } },
        people: Array.from({ length: DISCORD_MAX_PEOPLE + 5 }, (_, i) =>
          person(i, { name: long, activity: { kind: "listening", name: long, detail: long, since: null } }),
        ),
      }),
      new Map(),
      false,
    );
    expect(DiscordCardSchema.parse(card)).toEqual(card);
    expect(card.name).toHaveLength(DISCORD_MAX_NAME_LENGTH);
    expect(card.voice).toHaveLength(DISCORD_MAX_VOICE_CHANNELS);
    expect(card.voice[0]?.members).toHaveLength(DISCORD_MAX_VOICE_MEMBERS);
    expect(card.voice[0]?.count).toBe(20);
    expect(card.channel?.message?.text).toHaveLength(DISCORD_MAX_MESSAGE_LENGTH);
    expect(card.people).toHaveLength(DISCORD_MAX_PEOPLE);
    expect(card.people[0]?.activity?.name).toHaveLength(DISCORD_MAX_ACTIVITY_LENGTH);
    expect(card.people[0]?.activity?.detail).toHaveLength(DISCORD_MAX_ACTIVITY_LENGTH);
  });
});

describe("DiscordCardSchema", () => {
  it("accepts message cards and refuses unknown kinds", () => {
    const message = messageCard("no-credential", "title", "detail");
    expect(DiscordCardSchema.parse(message)).toEqual(message);
    expect(DiscordCardSchema.safeParse({ kind: "friends" }).success).toBe(false);
  });

  it("refuses an image that is not a data URL", () => {
    const card = buildDiscordCard(selection(), new Map([[ICON, "https://example.com/x.png"]]), false);
    expect(DiscordCardSchema.safeParse(card).success).toBe(false);
  });
});

describe("DiscordListSchema", () => {
  it("accepts items or a reason code", () => {
    expect(DiscordListSchema.parse({ ok: true, items: [{ id: "123456789012345678", name: "a" }] }).ok).toBe(
      true,
    );
    expect(DiscordListSchema.parse({ ok: false, reason: "no-token" })).toEqual({
      ok: false,
      reason: "no-token",
    });
    expect(DiscordListSchema.safeParse({ ok: false, reason: "teapot" }).success).toBe(false);
    expect(DiscordListSchema.safeParse({ ok: true, items: [{ id: "abc", name: "a" }] }).success).toBe(false);
    const items = Array.from({ length: DISCORD_MAX_LIST + 1 }, () => ({
      id: "123456789012345678",
      name: "a",
    }));
    expect(DiscordListSchema.safeParse({ ok: true, items }).success).toBe(false);
  });
});

describe("discordIntents", () => {
  it("asks for message intents only when a channel is shown", () => {
    expect(discordIntents(false)).toBe(1 | 2 | 128 | 256);
    expect(discordIntents(true)).toBe(1 | 2 | 128 | 256 | 512 | 32768);
  });
});

const SNOWFLAKE = "123456789012345678";

/**
 * A base64url run of the given length.
 * @param length how many characters
 * @returns the text
 */
function run(length: number): string {
  return "a".repeat(length);
}

/**
 * A token-shaped text with parts of the given lengths.
 * @param first the length of the first part
 * @param second the length of the second part
 * @param third the length of the third part
 * @returns the text
 */
function tokenOf(first: number, second: number, third: number): string {
  return `${run(first)}.${run(second)}.${run(third)}`;
}

describe("input pattern boundaries", () => {
  it("accept each part at its shortest and longest length and refuse one more or less", () => {
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(16, 4, 16))).toBe(true);
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(64, 16, 128))).toBe(true);
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(15, 4, 16))).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(65, 4, 16))).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(16, 3, 16))).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(16, 17, 16))).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(16, 4, 15))).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(tokenOf(16, 4, 129))).toBe(false);
  });

  it("refuse anything before or after the token and characters outside base64url", () => {
    expect(DISCORD_TOKEN_PATTERN.test(`${tokenOf(26, 6, 38)}!`)).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(`${tokenOf(26, 6, 38)} x`)).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(`!${tokenOf(26, 6, 38)}`)).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(`${run(26)}.${run(6)}.${"a".repeat(37)}!`)).toBe(false);
    expect(DISCORD_TOKEN_PATTERN.test(`${run(26)}.${run(6)}.${"a".repeat(37)}+`)).toBe(false);
  });

  it("accept an ID of 15 to 20 digits and nothing else", () => {
    expect(DISCORD_ID_PATTERN.test("1".repeat(15))).toBe(true);
    expect(DISCORD_ID_PATTERN.test("1".repeat(20))).toBe(true);
    expect(DISCORD_ID_PATTERN.test("1".repeat(14))).toBe(false);
    expect(DISCORD_ID_PATTERN.test("1".repeat(21))).toBe(false);
    expect(DISCORD_ID_PATTERN.test(`${SNOWFLAKE}x`)).toBe(false);
    expect(DISCORD_ID_PATTERN.test(`x${SNOWFLAKE}`)).toBe(false);
    expect(DISCORD_ID_PATTERN.test("a".repeat(15))).toBe(false);
  });
});

describe("clip keeps text that fits untouched", () => {
  it("does not trim the end of text that is not longer than the limit", () => {
    expect(clip("ab ", 3)).toBe("ab ");
    expect(clip("ab ", 5)).toBe("ab ");
    expect(clip("ab  cd", 4)).toBe("ab");
  });
});

describe("schemas of the card parts", () => {
  it("DiscordStatusSchema keeps both flags and needs both", () => {
    expect(DiscordStatusSchema.parse({ hasKey: true, encryptionAvailable: false })).toEqual({
      hasKey: true,
      encryptionAvailable: false,
    });
    expect(DiscordStatusSchema.safeParse({ hasKey: true }).success).toBe(false);
    expect(DiscordStatusSchema.safeParse({ encryptionAvailable: true }).success).toBe(false);
  });

  it("DiscordOptionSchema keeps id and name, with a name of up to the maximum length", () => {
    const option = { id: SNOWFLAKE, name: "x" };
    expect(DiscordOptionSchema.parse(option)).toEqual(option);
    expect(DiscordOptionSchema.safeParse({ id: SNOWFLAKE, name: "" }).success).toBe(true);
    expect(
      DiscordOptionSchema.safeParse({ id: SNOWFLAKE, name: "x".repeat(DISCORD_MAX_NAME_LENGTH) }).success,
    ).toBe(true);
    expect(
      DiscordOptionSchema.safeParse({ id: SNOWFLAKE, name: "x".repeat(DISCORD_MAX_NAME_LENGTH + 1) }).success,
    ).toBe(false);
    expect(DiscordOptionSchema.safeParse({ name: "x" }).success).toBe(false);
    expect(DiscordOptionSchema.safeParse({ id: SNOWFLAKE }).success).toBe(false);
  });

  it("DiscordListSchema keeps both answer shapes intact", () => {
    const ok = { ok: true, items: [{ id: SNOWFLAKE, name: "a" }] };
    expect(DiscordListSchema.parse(ok)).toEqual(ok);
    expect(DiscordListSchema.safeParse({ ok: true, items: [] }).success).toBe(true);
    expect(DiscordListSchema.safeParse({ ok: true, reason: "error" }).success).toBe(false);
    expect(DiscordListSchema.safeParse({ ok: false, items: [] }).success).toBe(false);
    const items = Array.from({ length: DISCORD_MAX_LIST }, () => ({ id: SNOWFLAKE, name: "a" }));
    expect(DiscordListSchema.safeParse({ ok: true, items }).success).toBe(true);
  });

  it("DiscordStatusValueSchema knows exactly the three online states", () => {
    for (const status of ["online", "idle", "dnd"]) {
      expect(DiscordStatusValueSchema.safeParse(status).success).toBe(true);
    }
    for (const status of ["", "offline", "invisible"]) {
      expect(DiscordStatusValueSchema.safeParse(status).success).toBe(false);
    }
  });

  it("DiscordActivityKindSchema knows exactly the six kinds", () => {
    for (const kind of ["playing", "streaming", "listening", "watching", "competing", "custom"]) {
      expect(DiscordActivityKindSchema.parse(kind)).toBe(kind);
    }
    for (const kind of ["", "unknown", "Playing"]) {
      expect(DiscordActivityKindSchema.safeParse(kind).success).toBe(false);
    }
  });

  it("DiscordActivitySchema keeps its fields and limits name and detail", () => {
    const activity = { kind: "listening", name: "Spotify", detail: "Song", since: null };
    expect(DiscordActivitySchema.parse(activity)).toEqual(activity);
    const longest = "x".repeat(DISCORD_MAX_ACTIVITY_LENGTH);
    expect(DiscordActivitySchema.safeParse({ ...activity, name: longest, detail: longest }).success).toBe(
      true,
    );
    expect(DiscordActivitySchema.safeParse({ ...activity, name: `${longest}x` }).success).toBe(false);
    expect(DiscordActivitySchema.safeParse({ ...activity, detail: `${longest}x` }).success).toBe(false);
    expect(DiscordActivitySchema.safeParse({ ...activity, detail: null }).success).toBe(true);
    expect(DiscordActivitySchema.safeParse({ ...activity, since: -1 }).success).toBe(false);
  });

  it("DiscordPersonSchema keeps its fields and limits the name", () => {
    const row = { name: "n", avatar: "", status: "idle", activity: null, voice: true };
    expect(DiscordPersonSchema.parse(row)).toEqual(row);
    expect(DiscordPersonSchema.safeParse({ ...row, name: "x".repeat(DISCORD_MAX_NAME_LENGTH) }).success).toBe(
      true,
    );
    expect(
      DiscordPersonSchema.safeParse({ ...row, name: "x".repeat(DISCORD_MAX_NAME_LENGTH + 1) }).success,
    ).toBe(false);
  });

  it("DiscordVoiceMemberSchema keeps its fields and limits the name", () => {
    const member = { name: "n", avatar: "", muted: true, deafened: false, live: true, video: false };
    expect(DiscordVoiceMemberSchema.parse(member)).toEqual(member);
    expect(
      DiscordVoiceMemberSchema.safeParse({ ...member, name: "x".repeat(DISCORD_MAX_NAME_LENGTH) }).success,
    ).toBe(true);
    expect(
      DiscordVoiceMemberSchema.safeParse({ ...member, name: "x".repeat(DISCORD_MAX_NAME_LENGTH + 1) })
        .success,
    ).toBe(false);
  });

  it("DiscordVoiceChannelSchema keeps its fields and limits name and member count", () => {
    const member = { name: "n", avatar: "", muted: false, deafened: false, live: false, video: false };
    const channel = { name: "c", count: 9, members: [member] };
    expect(DiscordVoiceChannelSchema.parse(channel)).toEqual(channel);
    expect(
      DiscordVoiceChannelSchema.safeParse({ ...channel, name: "x".repeat(DISCORD_MAX_NAME_LENGTH) }).success,
    ).toBe(true);
    expect(
      DiscordVoiceChannelSchema.safeParse({ ...channel, name: "x".repeat(DISCORD_MAX_NAME_LENGTH + 1) })
        .success,
    ).toBe(false);
    const members = (count: number) => Array.from({ length: count }, () => member);
    expect(
      DiscordVoiceChannelSchema.safeParse({ ...channel, members: members(DISCORD_MAX_VOICE_MEMBERS) })
        .success,
    ).toBe(true);
    expect(
      DiscordVoiceChannelSchema.safeParse({ ...channel, members: members(DISCORD_MAX_VOICE_MEMBERS + 1) })
        .success,
    ).toBe(false);
  });

  it("DiscordMessageSchema keeps its fields and limits author and text", () => {
    const message = { author: "a", avatar: "", text: "t", at: 5 };
    expect(DiscordMessageSchema.parse(message)).toEqual(message);
    expect(
      DiscordMessageSchema.safeParse({
        ...message,
        author: "x".repeat(DISCORD_MAX_NAME_LENGTH),
        text: "x".repeat(DISCORD_MAX_MESSAGE_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      DiscordMessageSchema.safeParse({ ...message, author: "x".repeat(DISCORD_MAX_NAME_LENGTH + 1) }).success,
    ).toBe(false);
    expect(
      DiscordMessageSchema.safeParse({ ...message, text: "x".repeat(DISCORD_MAX_MESSAGE_LENGTH + 1) })
        .success,
    ).toBe(false);
  });

  it("DiscordServerCardSchema keeps a small card intact and limits names and lists", () => {
    const voiceChannel = { name: "v", count: 1, members: [] };
    const row = { name: "n", avatar: "", status: "online", activity: null, voice: false };
    const card = {
      kind: "server",
      name: "s",
      icon: "",
      online: 1,
      total: 2,
      voice: [voiceChannel],
      channel: { name: "general", message: null },
      people: [row],
      stale: false,
    };
    expect(DiscordServerCardSchema.parse(card)).toEqual(card);
    expect(DiscordServerCardSchema.safeParse({ ...card, kind: "" }).success).toBe(false);
    expect(DiscordServerCardSchema.safeParse({ ...card, channel: null }).success).toBe(true);
    expect(
      DiscordServerCardSchema.safeParse({ ...card, name: "x".repeat(DISCORD_MAX_NAME_LENGTH) }).success,
    ).toBe(true);
    expect(
      DiscordServerCardSchema.safeParse({ ...card, name: "x".repeat(DISCORD_MAX_NAME_LENGTH + 1) }).success,
    ).toBe(false);
    expect(
      DiscordServerCardSchema.safeParse({
        ...card,
        channel: { name: "x".repeat(DISCORD_MAX_NAME_LENGTH), message: null },
      }).success,
    ).toBe(true);
    expect(
      DiscordServerCardSchema.safeParse({
        ...card,
        channel: { name: "x".repeat(DISCORD_MAX_NAME_LENGTH + 1), message: null },
      }).success,
    ).toBe(false);
    const voice = (count: number) => Array.from({ length: count }, () => voiceChannel);
    const people = (count: number) => Array.from({ length: count }, () => row);
    expect(
      DiscordServerCardSchema.safeParse({ ...card, voice: voice(DISCORD_MAX_VOICE_CHANNELS) }).success,
    ).toBe(true);
    expect(
      DiscordServerCardSchema.safeParse({ ...card, voice: voice(DISCORD_MAX_VOICE_CHANNELS + 1) }).success,
    ).toBe(false);
    expect(DiscordServerCardSchema.safeParse({ ...card, people: people(DISCORD_MAX_PEOPLE) }).success).toBe(
      true,
    );
    expect(
      DiscordServerCardSchema.safeParse({ ...card, people: people(DISCORD_MAX_PEOPLE + 1) }).success,
    ).toBe(false);
  });
});
