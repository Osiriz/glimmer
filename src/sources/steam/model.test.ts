import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import {
  BadgesResponseSchema,
  buildProfileCard,
  FriendListResponseSchema,
  formatHours,
  GamesResponseSchema,
  isOnline,
  MAX_FRIENDS_SHOWN,
  MAX_GAME_LENGTH,
  MAX_NAME_LENGTH,
  PlayersResponseSchema,
  personaStateLabel,
  pickFavorite,
  ProfileCardSchema,
  selectFriends,
  STEAM_ID_PATTERN,
  STEAM_KEY_PATTERN,
  SteamCardSchema,
  SteamStatusSchema,
  sumRecentMinutes,
  xpProgress,
} from "./model";
import { MAX_IMAGE_DATA_LENGTH } from "../../sourcekit/cardImage";
import { messageCard } from "../../sourcekit/messageCard";
import type { BadgesResponse, Game, PlayerSummary } from "./model";

const player = (over: Partial<PlayerSummary> & { steamid: string }): PlayerSummary => ({
  personaname: "",
  personastate: 0,
  avatarmedium: "",
  avatarfull: "",
  ...over,
});

const game = (appid: number, name: string, forever: number, twoWeeks = 0): Game => ({
  appid,
  name,
  playtime_forever: forever,
  playtime_2weeks: twoWeeks,
});

const badges = (over: Partial<BadgesResponse["response"]> = {}): BadgesResponse => ({
  response: {
    player_level: 10,
    player_xp: 1061,
    player_xp_needed_current_level: 1000,
    player_xp_needed_to_level_up: 139,
    ...over,
  },
});

describe("patterns", () => {
  it("accepts a SteamID64 and a 32-hex API key only", () => {
    expect(STEAM_ID_PATTERN.test("76561198000000000")).toBe(true);
    expect(STEAM_ID_PATTERN.test("7656119800000000")).toBe(false);
    expect(STEAM_ID_PATTERN.test("7656119800000000a")).toBe(false);
    expect(STEAM_KEY_PATTERN.test("0123456789abcdefABCDEF0123456789")).toBe(true);
    expect(STEAM_KEY_PATTERN.test("0123456789abcdefABCDEF012345678")).toBe(false);
    expect(STEAM_KEY_PATTERN.test("g123456789abcdefABCDEF0123456789")).toBe(false);
  });
});

describe("API response schemas", () => {
  it("parses a player summary and ignores unknown fields", () => {
    const parsed = PlayersResponseSchema.parse({
      response: {
        players: [
          { steamid: "1", personaname: "A", personastate: 3, avatarfull: "u", realname: "secret", extra: 1 },
        ],
      },
    });
    expect(parsed.response.players[0]).toEqual({
      steamid: "1",
      personaname: "A",
      personastate: 3,
      avatarmedium: "",
      avatarfull: "u",
    });
  });

  it("falls back per field", () => {
    const parsed = PlayersResponseSchema.parse({
      response: { players: [{ steamid: "1", personastate: "x", personaname: 5 }] },
    });
    expect(parsed.response.players[0]?.personaname).toBe("");
    expect(parsed.response.players[0]?.personastate).toBe(0);
    // A changed format must not look like a user that Steam does not know.
    expect(PlayersResponseSchema.safeParse({ response: { players: "nope" } }).success).toBe(false);
  });

  it("rejects a response without the wrapper object", () => {
    expect(PlayersResponseSchema.safeParse({}).success).toBe(false);
    expect(BadgesResponseSchema.safeParse(null).success).toBe(false);
  });

  it("parses badges with defaults for missing XP values", () => {
    expect(BadgesResponseSchema.parse({ response: { player_level: 4 } }).response).toEqual({
      player_level: 4,
      player_xp: 0,
      player_xp_needed_current_level: 0,
      player_xp_needed_to_level_up: 0,
    });
  });

  it("parses games; a private profile (no games key) yields an empty list", () => {
    expect(GamesResponseSchema.parse({ response: {} }).response.games).toEqual([]);
    const parsed = GamesResponseSchema.parse({
      response: { games: [{ appid: 7, name: "Doom", playtime_forever: 60, img_icon_url: "x" }] },
    });
    expect(parsed.response.games).toEqual([
      { appid: 7, name: "Doom", playtime_forever: 60, playtime_2weeks: 0 },
    ]);
    const lenient = GamesResponseSchema.parse({ response: { games: [{ appid: 7, name: 1 }] } });
    expect(lenient.response.games[0]).toEqual({
      appid: 7,
      name: "",
      playtime_forever: 0,
      playtime_2weeks: 0,
    });
  });

  it("parses a friend list and tolerates a missing array", () => {
    expect(
      FriendListResponseSchema.parse({ friendslist: { friends: [{ steamid: "9", relationship: "friend" }] } })
        .friendslist.friends,
    ).toEqual([{ steamid: "9" }]);
    expect(FriendListResponseSchema.parse({ friendslist: {} }).friendslist.friends).toEqual([]);
  });

  it("validates the key store status", () => {
    expect(SteamStatusSchema.safeParse({ hasKey: true, encryptionAvailable: false }).success).toBe(true);
    expect(SteamStatusSchema.safeParse({ hasKey: "yes" }).success).toBe(false);
  });
});

describe("persona state", () => {
  it("treats everything but 0 as online", () => {
    expect(isOnline(0)).toBe(false);
    expect(isOnline(1)).toBe(true);
    expect(isOnline(4)).toBe(true);
  });

  it("labels every known state distinctly and falls back for unknown ones", () => {
    const known = [0, 1, 2, 3, 4, 5, 6].map((state) => personaStateLabel(state));
    expect(known.every((label) => label !== "")).toBe(true);
    expect(new Set(known).size).toBe(known.length);
    const fallback = personaStateLabel(99);
    expect(fallback).not.toBe("");
    expect(known).not.toContain(fallback);
    expect(personaStateLabel(-1)).toBe(fallback);
  });
});

describe("formatting", () => {
  it("formats hours with one decimal below 100 h and whole hours above", () => {
    expect(digitGroups(formatHours(2134))).toEqual(["35", "6"]);
    expect(digitGroups(formatHours(60))).toEqual(["1"]);
    expect(digitGroups(formatHours(0))).toEqual(["0"]);
    expect(digitGroups(formatHours(164_880))).toEqual(["2", "748"]);
    expect(digitGroups(formatHours(6000))).toEqual(["100"]);
  });
});

describe("xpProgress", () => {
  it("computes the XP inside the level and the level's span", () => {
    expect(xpProgress(badges())).toEqual({ into: 61, span: 200 });
  });

  it("never goes negative", () => {
    expect(xpProgress(badges({ player_xp: 10, player_xp_needed_current_level: 50 })).into).toBe(0);
  });
});

describe("pickFavorite / sumRecentMinutes", () => {
  it("picks the game with the most playtime", () => {
    const favorite = pickFavorite([game(1, "A", 10), game(2, "B", 500), game(3, "C", 20)]);
    expect(favorite?.name).toBe("B");
  });

  it("keeps the first game on ties and ignores unplayed games", () => {
    expect(pickFavorite([game(1, "A", 30), game(2, "B", 30)])?.name).toBe("A");
    expect(pickFavorite([game(1, "A", 0)])).toBeNull();
    expect(pickFavorite([])).toBeNull();
  });

  it("sums the two-week playtime", () => {
    expect(sumRecentMinutes([game(1, "A", 0, 100), game(2, "B", 0, 34)])).toBe(134);
    expect(sumRecentMinutes([])).toBe(0);
  });
});

describe("selectFriends", () => {
  const friends = [
    player({ steamid: "1", personaname: "Zoe", personastate: 1 }),
    player({ steamid: "2", personaname: "Anna", personastate: 3 }),
    player({ steamid: "3", personaname: "Bob", personastate: 0 }),
    player({ steamid: "4", personaname: "Cara", personastate: 1, gameextrainfo: "Doom" }),
    player({ steamid: "5", personaname: "Dan", personastate: 2 }),
    player({ steamid: "6", personaname: "Eli", personastate: 4 }),
    player({ steamid: "7", personaname: "Abe", personastate: 6 }),
  ];

  it("counts and shows online friends only, playing first, then by state and name", () => {
    const { online, shown } = selectFriends(friends, 10);
    expect(online).toBe(6);
    expect(shown.map((p) => p.personaname)).toEqual(["Cara", "Abe", "Zoe", "Dan", "Anna", "Eli"]);
  });

  it("limits the number of rows but not the online count", () => {
    const { online, shown } = selectFriends(friends, 2);
    expect(online).toBe(6);
    expect(shown).toHaveLength(2);
  });

  it("handles an empty list", () => {
    expect(selectFriends([], 4)).toEqual({ online: 0, shown: [] });
  });
});

describe("buildProfileCard", () => {
  const self = player({ steamid: "1", personaname: "Me", personastate: 1 });
  // Minimal valid image data URLs (the card schema accepts raster data URLs only).
  const IMG_A = "data:image/png;base64,AAAA";
  const IMG_ME = "data:image/jpeg;base64,BBBB";
  const IMG_COVER = "data:image/webp;base64,CCCC";

  it("assembles a valid card from the fetched data", () => {
    const card = buildProfileCard({
      self,
      badges: badges(),
      owned: [game(1, "Small", 10), game(2, "Big", 600)],
      recent: [game(1, "Small", 10, 60), game(2, "Big", 600, 74)],
      friendsTotal: 32,
      friendsOnline: 2,
      friends: [
        {
          player: player({ steamid: "4", personaname: "Cara", personastate: 1, gameextrainfo: "Doom" }),
          avatar: IMG_A,
        },
        { player: player({ steamid: "5", personaname: "Dan", personastate: 2 }), avatar: "" },
      ],
      avatar: IMG_ME,
      cover: IMG_COVER,
    });
    expect(ProfileCardSchema.safeParse(card).success).toBe(true);
    expect(SteamCardSchema.safeParse(card).success).toBe(true);
    expect(card).toMatchObject({
      kind: "profile",
      name: "Me",
      state: 1,
      currentGame: null,
      avatar: IMG_ME,
      level: 10,
      xpInto: 61,
      xpSpan: 200,
      gamesOwned: 2,
      minutesLast2Weeks: 134,
      favorite: { name: "Big", minutes: 600, cover: IMG_COVER },
      friendsTotal: 32,
      friendsOnline: 2,
    });
    expect(card.friends).toEqual([
      { name: "Cara", state: 1, game: "Doom", avatar: IMG_A },
      { name: "Dan", state: 2, game: null, avatar: "" },
    ]);
  });

  it("copes with no games, an own running game and an empty game name", () => {
    const card = buildProfileCard({
      self: player({ steamid: "1", personaname: "Me", personastate: 1, gameextrainfo: "Elden Ring" }),
      badges: badges(),
      owned: [],
      recent: [],
      friendsTotal: 0,
      friendsOnline: 0,
      friends: [{ player: player({ steamid: "4", personastate: 1, gameextrainfo: "" }), avatar: "" }],
      avatar: "",
      cover: "",
    });
    expect(card.currentGame).toBe("Elden Ring");
    expect(card.favorite).toBeNull();
    expect(card.gamesOwned).toBe(0);
    expect(card.friends[0]?.game).toBeNull();
  });
});

describe("card limits (third-party text and images)", () => {
  const base = {
    self: player({ steamid: "1", personaname: "Me", personastate: 1 }),
    badges: badges(),
    owned: [],
    recent: [],
    friendsTotal: 0,
    friendsOnline: 0,
    friends: [],
    avatar: "",
    cover: "",
  };

  it("cuts over-long names and game titles to what the card accepts", () => {
    const card = buildProfileCard({
      ...base,
      self: player({
        steamid: "1",
        personaname: "n".repeat(500),
        personastate: 1,
        gameextrainfo: "g".repeat(500),
      }),
      owned: [game(1, "f".repeat(500), 600)],
      friends: [
        {
          player: player({
            steamid: "4",
            personaname: "x".repeat(500),
            personastate: 1,
            gameextrainfo: "y".repeat(500),
          }),
          avatar: "",
        },
      ],
    });
    expect(card.name).toHaveLength(MAX_NAME_LENGTH);
    expect(card.currentGame).toHaveLength(MAX_GAME_LENGTH);
    expect(card.favorite?.name).toHaveLength(MAX_GAME_LENGTH);
    expect(card.friends[0]?.name).toHaveLength(MAX_NAME_LENGTH);
    expect(card.friends[0]?.game).toHaveLength(MAX_GAME_LENGTH);
    expect(ProfileCardSchema.safeParse(card).success).toBe(true);
  });

  it("leaves short text untouched", () => {
    expect(buildProfileCard(base).name).toBe("Me");
  });

  const valid = () => buildProfileCard(base);
  const avatarOk = (avatar: string) => ProfileCardSchema.safeParse({ ...valid(), avatar }).success;

  it("rejects text above the limits", () => {
    expect(ProfileCardSchema.safeParse({ ...valid(), name: "n".repeat(MAX_NAME_LENGTH + 1) }).success).toBe(
      false,
    );
    expect(
      ProfileCardSchema.safeParse({ ...valid(), currentGame: "g".repeat(MAX_GAME_LENGTH + 1) }).success,
    ).toBe(false);
  });

  it("accepts an empty image and raster data URLs, rejects every other image source", () => {
    expect(avatarOk("")).toBe(true);
    for (const type of ["jpeg", "png", "gif", "webp"])
      expect(avatarOk(`data:image/${type};base64,AAAA==`)).toBe(true);
    expect(avatarOk("data:image/svg+xml;base64,AAAA")).toBe(false);
    expect(avatarOk("data:text/html;base64,AAAA")).toBe(false);
    expect(avatarOk("https://example.com/a.png")).toBe(false);
    expect(avatarOk("javascript:alert(1)")).toBe(false);
    expect(avatarOk("data:image/png;base64,AA AA")).toBe(false);
    expect(avatarOk('data:image/png;base64,AAAA"onerror="x')).toBe(false);
  });

  it("rejects an oversized image and checks a maximum-size image quickly", () => {
    const body = "A".repeat(MAX_IMAGE_DATA_LENGTH - "data:image/png;base64,".length);
    const started = performance.now();
    expect(ProfileCardSchema.safeParse({ ...valid(), avatar: `data:image/png;base64,${body}` }).success).toBe(
      true,
    );
    expect(performance.now() - started).toBeLessThan(1000);
    expect(
      ProfileCardSchema.safeParse({ ...valid(), avatar: `data:image/png;base64,${body}A` }).success,
    ).toBe(false);
  });

  it("rejects more friends than the card shows", () => {
    const friend = { name: "F", state: 1, game: null, avatar: "" };
    const friends = (count: number) => Array.from({ length: count }, () => friend);
    expect(ProfileCardSchema.safeParse({ ...valid(), friends: friends(MAX_FRIENDS_SHOWN) }).success).toBe(
      true,
    );
    expect(ProfileCardSchema.safeParse({ ...valid(), friends: friends(MAX_FRIENDS_SHOWN + 1) }).success).toBe(
      false,
    );
  });
});

describe("messageCard", () => {
  it("builds a valid message card", () => {
    const card = messageCard("offline", "Title", "Detail");
    expect(card).toEqual({ kind: "message", reason: "offline", title: "Title", detail: "Detail" });
    expect(SteamCardSchema.safeParse(card).success).toBe(true);
  });

  it("rejects a message card with an unknown reason", () => {
    const card = { kind: "message", reason: "bogus", title: "T", detail: "D" };
    expect(SteamCardSchema.safeParse(card).success).toBe(false);
  });

  it("rejects an unknown card kind", () => {
    expect(SteamCardSchema.safeParse({ kind: "other" }).success).toBe(false);
  });
});

describe("pattern boundaries", () => {
  it("anchors the SteamID64 pattern on both sides and counts exactly 17 digits", () => {
    expect(STEAM_ID_PATTERN.test("a76561198000000000")).toBe(false);
    expect(STEAM_ID_PATTERN.test("765611980000000000")).toBe(false);
    expect(STEAM_ID_PATTERN.test("76561198000000000\n")).toBe(false);
  });

  it("anchors the API key pattern on both sides and counts exactly 32 characters", () => {
    const valid = "0123456789abcdefABCDEF0123456789";
    expect(STEAM_KEY_PATTERN.test(`g${valid.slice(1)}`)).toBe(false);
    expect(STEAM_KEY_PATTERN.test(`x${valid}`)).toBe(false);
    expect(STEAM_KEY_PATTERN.test(`${valid}0`)).toBe(false);
    expect(STEAM_KEY_PATTERN.test(`${valid}\n`)).toBe(false);
  });
});

describe("player summary fallbacks", () => {
  it("falls back to an empty big avatar address and keeps the small one empty too", () => {
    const parsed = PlayersResponseSchema.parse({ response: { players: [{ steamid: "1", avatarfull: 7 }] } });
    expect(parsed.response.players[0]?.avatarfull).toBe("");
    expect(parsed.response.players[0]?.avatarmedium).toBe("");
    expect(parsed.response.players[0]?.personaname).toBe("");
    expect(parsed.response.players[0]?.personastate).toBe(0);
  });
});

describe("friend ranking", () => {
  it("ranks a friend who is looking to trade (state 5) like an online one, above busy and away", () => {
    const { shown } = selectFriends(
      [
        player({ steamid: "1", personaname: "Zed", personastate: 5 }),
        player({ steamid: "2", personaname: "Dan", personastate: 2 }),
        player({ steamid: "3", personaname: "Anna", personastate: 3 }),
      ],
      10,
    );
    expect(shown.map((p) => p.personaname)).toEqual(["Zed", "Dan", "Anna"]);
  });
});

/**
 * The name a profile card shows for a persona name.
 * @param personaname the persona name Steam reports
 * @returns the name on the card
 */
function withName(personaname: string): string {
  return buildProfileCard({
    self: player({ steamid: "1", personaname, personastate: 1 }),
    badges: badges(),
    owned: [],
    recent: [],
    friendsTotal: 0,
    friendsOnline: 0,
    friends: [],
    avatar: "",
    cover: "",
  }).name;
}

describe("text clipping", () => {
  it("leaves a text of exactly the limit untouched, even with trailing blanks", () => {
    const exact = `${"n".repeat(MAX_NAME_LENGTH - 1)} `;
    expect(withName(exact)).toBe(exact);
    expect(withName("Me ")).toBe("Me ");
  });

  it("removes the blanks that end up at the end of a cut text, not at its start", () => {
    const cut = withName(`${"n".repeat(MAX_NAME_LENGTH - 1)} ${"m".repeat(10)}`);
    expect(cut).toBe("n".repeat(MAX_NAME_LENGTH - 1));
    expect(withName(` ${"n".repeat(MAX_NAME_LENGTH + 5)}`)).toBe(` ${"n".repeat(MAX_NAME_LENGTH - 1)}`);
  });
});

describe("playtime rounding around 100 hours", () => {
  it("keeps one decimal just below 100 h and rounds to whole hours from there", () => {
    expect(digitGroups(formatHours(5970))).toEqual(["99", "5"]);
    expect(digitGroups(formatHours(6030))).toEqual(["101"]);
    expect(digitGroups(formatHours(6270))).toEqual(["105"]);
  });
});
