import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import { ROUND_TRACK, ringPieces } from "../../sourcekit/roundShapes";
import { formatHours } from "./format";
import type { FriendEntry, ProfileCard } from "./model";
import { buildProfileCard } from "./model";
import { buildSteamRoundView } from "./view";

const IMG = "data:image/png;base64,AAAA";

const friend = (name: string, state: number, game: string | null, avatar = ""): FriendEntry => ({
  name,
  state,
  game,
  avatar,
});

// buildProfileCard takes the raw friends of the fetch ({ player, avatar }); this turns a FriendEntry back into that shape.
const card = (over: Partial<ProfileCard> = {}): ProfileCard => {
  const { friends, ...rest } = over;
  return buildProfileCard({
    self: { steamid: "1", personaname: "Me", personastate: 1, avatarmedium: "", avatarfull: "" },
    badges: {
      response: {
        player_level: 10,
        player_xp: 1061,
        player_xp_needed_current_level: 1000,
        player_xp_needed_to_level_up: 139,
      },
    },
    owned: [],
    recent: [],
    friendsTotal: 32,
    friendsOnline: 2,
    avatar: IMG,
    cover: "",
    ...rest,
    friends:
      friends === undefined
        ? []
        : friends.map((f, i) => ({
            player: {
              steamid: String(i + 4),
              personaname: f.name,
              personastate: f.state,
              avatarmedium: "",
              avatarfull: "",
              ...(f.game === null ? {} : { gameextrainfo: f.game }),
            },
            avatar: f.avatar,
          })),
  });
};

describe("buildSteamRoundView", () => {
  it("builds the same view twice (no clock in it)", () => {
    const view = buildSteamRoundView(
      card({
        friendsOnline: 3,
        friends: [friend("Ada", 1, "Example Quest", IMG), friend("Linus", 3, null), friend("Grace", 1, null)],
      }),
    );
    expect(view).toEqual(
      buildSteamRoundView(
        card({
          friendsOnline: 3,
          friends: [
            friend("Ada", 1, "Example Quest", IMG),
            friend("Linus", 3, null),
            friend("Grace", 1, null),
          ],
        }),
      ),
    );
  });

  it("shows the three most interesting friends, playing ones first, with their game or state", () => {
    const view = buildSteamRoundView(
      card({
        friendsOnline: 4,
        friends: [
          friend("Zed", 3, null),
          friend("Cara", 2, null),
          friend("Ada", 1, "Example Quest", IMG),
          friend("Bea", 5, null),
        ],
      }),
    );
    expect(view.friends.map((f) => f.name)).toEqual(["Ada", "Bea", "Cara"]);
    expect(view.friends[0]).toMatchObject({ avatar: IMG, playing: true, text: "Example Quest" });
    expect(view.friends[1]?.playing).toBe(false);
    expect(view.friends[1]?.text).not.toBe("");
    expect(view.friends.every((f) => f.text !== "")).toBe(true);
  });

  it("counts the friends beyond the three rows, not beyond the 30-name list", () => {
    const view = buildSteamRoundView(
      card({
        friendsOnline: 5,
        friends: [friend("Ada", 1, null), friend("Bea", 1, "Game"), friend("Cara", 1, null)],
      }),
    );
    expect(view.moreText).toMatch(/^\+/);
    expect(digitGroups(view.moreText)).toEqual(["2"]);
  });

  it("omits the more line when every friend online has a row", () => {
    const view = buildSteamRoundView(
      card({ friendsOnline: 2, friends: [friend("Ada", 1, null), friend("Bea", 1, null)] }),
    );
    expect(view.moreText).toBe("");
    expect(view.countText).toBe("2");
  });

  it("gives every friend online a ring piece, playing ones first in the brighter colour", () => {
    const view = buildSteamRoundView(
      card({
        friendsOnline: 3,
        friends: [friend("Ada", 1, "Example Quest"), friend("Linus", 3, null), friend("Grace", 1, null)],
      }),
    );
    expect(view.strokes.map((s) => s.color)).toEqual([
      "var(--round-ingame)",
      "var(--online)",
      "var(--online)",
    ]);
    expect(view.strokes.every((s) => s.width === 16)).toBe(true);
    expect(view.strokes.every((s) => s.d.startsWith("M"))).toBe(true);
  });

  it("counts friends beyond the 30-name list as plain online pieces", () => {
    const view = buildSteamRoundView(
      card({
        friendsOnline: 12,
        friends: [friend("Ada", 1, "Example Quest"), friend("Bea", 1, null)],
      }),
    );
    expect(view.strokes.map((s) => s.color)).toEqual([
      "var(--round-ingame)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
      "var(--online)",
    ]);
  });

  it("collapses a large list to one arc per state", () => {
    const view = buildSteamRoundView(
      card({
        friendsOnline: 80,
        friends: Array.from({ length: 30 }, (_, i) => friend(`F${i}`, 1, i < 4 ? "Example Quest" : null)),
      }),
    );
    expect(view.strokes).toHaveLength(2);
    expect(view.strokes.map((s) => s.color)).toEqual(["var(--round-ingame)", "var(--online)"]);
    expect(view.strokes[0]?.d.split("A")).toHaveLength(3);
  });

  it("collapses a large list without playing friends to one full circle", () => {
    const view = buildSteamRoundView(
      card({ friendsOnline: 80, friends: Array.from({ length: 30 }, (_, i) => friend(`F${i}`, 1, null)) }),
    );
    expect(view.strokes).toHaveLength(1);
    expect(view.strokes[0]).toMatchObject({ color: "var(--online)", width: 16 });
    expect(view.strokes[0]?.d.split("A")).toHaveLength(3);
  });

  it("shows only the dim track when nobody is online and notes the empty list", () => {
    const view = buildSteamRoundView(card({ friendsTotal: 32, friendsOnline: 0, friends: [] }));
    expect(view.strokes).toHaveLength(1);
    expect(view.strokes[0]).toMatchObject({ color: ROUND_TRACK, width: 16 });
    expect(view.strokes[0]?.d.split("A")).toHaveLength(3);
    expect(view.note).not.toBe("");
    expect(view.friends).toEqual([]);
    expect(view.moreText).toBe("");
    expect(view.countText).toBe("0");
  });

  it("notes a private list differently from an empty friends list", () => {
    const empty = buildSteamRoundView(card({ friendsTotal: 32, friendsOnline: 0, friends: [] }));
    const privateList = buildSteamRoundView(card({ friendsTotal: 0, friendsOnline: 0, friends: [] }));
    expect(privateList.note).not.toBe("");
    expect(privateList.note).not.toBe(empty.note);
  });

  it("counts a friend beyond an empty list as one plain piece", () => {
    const view = buildSteamRoundView(card({ friendsOnline: 1, friends: [] }));
    expect(view.strokes).toHaveLength(1);
    expect(view.strokes[0]?.color).toBe("var(--online)");
    expect(view.strokes[0]?.d.split("A")).toHaveLength(3);
    expect(view.note).toBe("");
  });
});

/**
 * The names of the round view, in their order.
 * @param friends the friends that are online
 * @returns their names
 */
const names = (friends: FriendEntry[]): string[] =>
  buildSteamRoundView(card({ friendsOnline: friends.length, friends })).friends.map((f) => f.name);

describe("the order and the ring of the round friends", () => {
  it("sorts by playing, online, busy, away, and by name inside a group, without the offline ones", () => {
    expect(names([friend("Aaron", 2, null), friend("Zoe", 1, null), friend("Yuri", 3, "Game")])).toEqual([
      "Yuri",
      "Zoe",
      "Aaron",
    ]);
    expect(names([friend("Aaron", 3, null), friend("Mia", 5, null), friend("Ben", 1, null)])).toEqual([
      "Ben",
      "Mia",
      "Aaron",
    ]);
    expect(names([friend("Aaron", 0, null), friend("Ben", 1, null)])).toEqual(["Ben"]);
  });

  it("still draws one piece per friend at the largest number of pieces", () => {
    const view = buildSteamRoundView(card({ friendsOnline: 24, friends: [] }));
    expect(view.strokes).toHaveLength(24);
    expect(view.kind).toBe("round");
  });

  it("sizes the two arcs of a large list by the playing friends and the others", () => {
    const friends = Array.from({ length: 30 }, (_, i) => friend(`F${i}`, 1, i < 10 ? "Example Quest" : null));
    const view = buildSteamRoundView(card({ friendsOnline: 40, friends }));
    expect(view.strokes).toEqual(ringPieces(["var(--round-ingame)", "var(--online)"], 224, 16, [10, 30]));
  });
});

describe("formatHours", () => {
  it("drops the decimal from 100 hours on", () => {
    expect(digitGroups(formatHours(5994))).toEqual(["99", "9"]);
    expect(digitGroups(formatHours(6000))).toEqual(["100"]);
  });
});
