import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SteamCardSchema } from "../model";
import type { SteamCard } from "../model";
import type { FetchLike, FetchResponse } from "./api";
import { FAST_INTERVAL_MS, SLOW_INTERVAL_MS, SteamService } from "./service";

const ME = "76561198000000001";
const FRIEND = "76561198000000002";
const OTHER = "76561198000000003";
const AVATAR = "https://avatars.steamstatic.com/a_full.jpg";
const FRIEND_AVATAR = "https://avatars.steamstatic.com/f_medium.jpg";

function json(status: number, body: unknown): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(body)).buffer),
  };
}
function image(): FetchResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: () => "image/jpeg" },
    json: () => Promise.resolve(null),
    arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
  };
}

/** Mutable fake of the Steam backend. */
interface World {
  friendState: number;
  failWith: (() => FetchResponse | Error) | null;
  privateFriends: boolean;
  noSelf: boolean;
  /** While set, the slow-data requests (badges, games, friend list) wait for it. */
  gate: Promise<void> | null;
  /** While set, the persona-summaries request waits for it. */
  summariesGate: Promise<void> | null;
  /** While set, image downloads wait for it. */
  imageGate: Promise<void> | null;
  /** While set, reading the stored key waits for it. */
  keyGate: Promise<void> | null;
  /** The account owns no games. */
  noGames: boolean;
  /** The stored API key (null when none). */
  key: string | null;
}

// A promise that can be settled from outside (keeps a cycle "in flight").
function deferred(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function setup(options: { key?: string | null } = {}) {
  const world: World = {
    friendState: 1,
    failWith: null,
    privateFriends: false,
    noSelf: false,
    gate: null,
    summariesGate: null,
    imageGate: null,
    keyGate: null,
    noGames: false,
    key: options.key === undefined ? "0123456789abcdef0123456789abcdef" : options.key,
  };
  const calls: string[] = [];
  const cards: SteamCard[] = [];
  const warnings: string[] = [];
  const urls: string[] = [];
  const signals: AbortSignal[] = [];
  let keyLoads = 0;

  const fetchFn: FetchLike = async (href, init) => {
    const url = new URL(href);
    urls.push(href);
    signals.push(init.signal);
    if (url.hostname.endsWith("steamstatic.com")) {
      calls.push(`image:${url.pathname}`);
      if (world.imageGate) await world.imageGate;
      return image();
    }
    calls.push(url.pathname.split("/")[1]!);
    if (url.pathname.includes("GetPlayerSummaries")) {
      if (world.summariesGate) await world.summariesGate;
    } else if (world.gate) {
      await world.gate;
    }
    if (world.failWith) {
      const failure = world.failWith();
      return failure instanceof Error ? Promise.reject(failure) : Promise.resolve(failure);
    }
    const name = url.pathname;
    if (name.includes("GetPlayerSummaries")) {
      const ids = url.searchParams.get("steamids")!.split(",");
      const players = ids
        .filter((id) => !(world.noSelf && id === ME))
        .map((steamid) =>
          steamid === ME
            ? { steamid, personaname: "Me", personastate: 1, avatarfull: AVATAR }
            : steamid === FRIEND
              ? {
                  steamid,
                  personaname: "Friend",
                  personastate: world.friendState,
                  avatarmedium: FRIEND_AVATAR,
                }
              : { steamid, personaname: "Other", personastate: 0 },
        );
      return Promise.resolve(json(200, { response: { players } }));
    }
    if (name.includes("GetBadges")) {
      return Promise.resolve(
        json(200, {
          response: {
            player_level: 10,
            player_xp: 1061,
            player_xp_needed_current_level: 1000,
            player_xp_needed_to_level_up: 139,
          },
        }),
      );
    }
    if (name.includes("GetOwnedGames")) {
      return Promise.resolve(
        json(200, {
          response: { games: world.noGames ? [] : [{ appid: 730, name: "CS", playtime_forever: 600 }] },
        }),
      );
    }
    if (name.includes("GetRecentlyPlayedGames")) {
      return Promise.resolve(
        json(200, { response: { games: [{ appid: 730, name: "CS", playtime_2weeks: 90 }] } }),
      );
    }
    if (name.includes("GetFriendList")) {
      return Promise.resolve(
        world.privateFriends
          ? json(401, {})
          : json(200, { friendslist: { friends: [{ steamid: FRIEND }, { steamid: OTHER }] } }),
      );
    }
    return Promise.resolve(json(404, {}));
  };

  const service = new SteamService({
    loadKey: async () => {
      keyLoads += 1;
      if (world.keyGate) await world.keyGate;
      return world.key;
    },
    fetchFn,
    onCard: (card) => cards.push(SteamCardSchema.parse(card)),
    log: { info: () => {}, notice: () => undefined, warn: (m) => warnings.push(m) },
  });
  return { service, world, calls, cards, warnings, urls, signals, keyLoads: () => keyLoads };
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const apiCalls = (calls: string[], method: string) => calls.filter((c) => c === method).length;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("SteamService happy path", () => {
  it("publishes the profile card with data and images", async () => {
    const { service, cards } = setup();
    service.start(ME);
    await advance(0);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      kind: "profile",
      name: "Me",
      level: 10,
      xpInto: 61,
      xpSpan: 200,
      gamesOwned: 1,
      minutesLast2Weeks: 90,
      friendsTotal: 2,
      friendsOnline: 1,
      favorite: { name: "CS", minutes: 600 },
    });
    const card = cards[0]!;
    if (card.kind !== "profile") throw new Error("profile expected");
    expect(card.avatar).toMatch(/^data:image\/jpeg;base64,/);
    expect(card.favorite?.cover).toMatch(/^data:image\/jpeg;base64,/);
    expect(card.friends).toEqual([
      { name: "Friend", state: 1, game: null, avatar: expect.stringMatching(/^data:image\/jpeg/) },
    ]);
    service.stop();
  });

  it("polls cheaply: one summaries request per fast cycle, nothing else", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    expect(apiCalls(calls, "IPlayerService")).toBe(3); // badges, owned, recent
    expect(apiCalls(calls, "ISteamUser")).toBe(2); // friend list + summaries
    const before = calls.length;
    await advance(FAST_INTERVAL_MS);
    expect(calls.slice(before)).toEqual(["ISteamUser"]);
    service.stop();
  });

  it("does not republish an unchanged card and downloads images only once", async () => {
    const { service, cards, calls } = setup();
    service.start(ME);
    await advance(0);
    const imageCalls = calls.filter((c) => c.startsWith("image:")).length;
    await advance(FAST_INTERVAL_MS * 3);
    expect(cards).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith("image:"))).toHaveLength(imageCalls);
    service.stop();
  });

  it("publishes again when a friend's state changes", async () => {
    const { service, world, cards } = setup();
    service.start(ME);
    await advance(0);
    world.friendState = 3;
    await advance(FAST_INTERVAL_MS);
    expect(cards).toHaveLength(2);
    expect(cards[1]).toMatchObject({ friends: [{ state: 3 }] });
    service.stop();
  });

  it("refreshes the slow data every 10 minutes", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    await advance(SLOW_INTERVAL_MS);
    expect(apiCalls(calls, "IPlayerService")).toBe(6);
    service.stop();
  });

  it("shows no friends and a zero total when the friend list is private", async () => {
    const { service, world, cards } = setup();
    world.privateFriends = true;
    service.start(ME);
    await advance(0);
    expect(cards[0]).toMatchObject({ friendsTotal: 0, friendsOnline: 0, friends: [] });
    service.stop();
  });

  it("restarting replaces the previous run and republishes", async () => {
    const { service, cards } = setup();
    service.start(ME);
    await advance(0);
    service.start(ME);
    await advance(0);
    expect(cards).toHaveLength(2);
    service.stop();
  });
});

describe("SteamService failures", () => {
  it("asks for a key when none is stored and keeps re-checking slowly without network calls", async () => {
    const { service, cards, calls } = setup({ key: null });
    service.start(ME);
    await advance(0);
    expect(cards).toEqual([expect.objectContaining({ kind: "message", reason: "no-credential" })]);
    await advance(FAST_INTERVAL_MS * 2);
    expect(calls).toHaveLength(0);
    expect(cards).toHaveLength(1); // unchanged message is not republished
    service.stop();
  });

  it("picks up a key that appears later", async () => {
    const { service, world, cards } = setup({ key: null });
    service.start(ME);
    await advance(0);
    expect(cards[0]).toMatchObject({ reason: "no-credential" });
    world.key = "0123456789abcdef0123456789abcdef";
    await advance(30_000);
    expect(cards[1]).toMatchObject({ kind: "profile" });
    service.stop();
  });

  it("reports an invalid key and re-checks only at the slowest rate", async () => {
    const { service, world, cards, calls, warnings } = setup();
    world.failWith = () => json(403, {});
    service.start(ME);
    await advance(0);
    expect(cards).toEqual([expect.objectContaining({ kind: "message", reason: "unauthorized" })]);
    const count = calls.length;
    await advance(599_000);
    expect(calls).toHaveLength(count); // no hammering
    world.failWith = null; // e.g. the 403 was transient
    await advance(1_000);
    expect(calls.length).toBeGreaterThan(count);
    expect(cards[1]).toMatchObject({ kind: "profile" });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("auth 403");
    service.stop();
  });

  it("reports an unknown SteamID and recovers when Steam returns the profile again", async () => {
    const { service, world, cards } = setup();
    world.noSelf = true;
    service.start(ME);
    await advance(0);
    expect(cards).toEqual([expect.objectContaining({ reason: "not-found" })]);
    world.noSelf = false; // the empty list was transient
    await advance(FAST_INTERVAL_MS);
    expect(cards).toHaveLength(2);
    expect(cards[1]).toMatchObject({ kind: "profile", name: "Me" });
    service.stop();
  });

  it("shows a message at once on the first failure and recovers with backoff", async () => {
    const { service, world, cards, warnings } = setup();
    world.failWith = () => new Error("offline");
    service.start(ME);
    await advance(0);
    expect(cards).toEqual([expect.objectContaining({ reason: "offline" })]);
    await advance(29_000);
    expect(cards).toHaveLength(1);
    world.failWith = null;
    await advance(1_000); // first retry after 30 s
    expect(cards).toHaveLength(2);
    expect(cards[1]!.kind).toBe("profile");
    expect(warnings).toHaveLength(1);
    service.stop();
  });

  it("reports the same failure again after a success in between", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ME);
    await advance(0);
    expect(s.warnings).toHaveLength(1);
    s.world.failWith = null;
    await advance(30_000);
    s.world.failWith = () => new Error("offline");
    await advance(FAST_INTERVAL_MS);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("keeps the last card through brief outages, shows a message after three failures", async () => {
    const { service, world, cards, warnings } = setup();
    service.start(ME);
    await advance(0);
    world.failWith = () => json(500, {});
    await advance(FAST_INTERVAL_MS); // failure 1 → retry in 30 s
    await advance(30_000); // failure 2 → retry in 60 s
    expect(cards).toHaveLength(1);
    await advance(60_000); // failure 3
    expect(cards).toHaveLength(2);
    expect(cards[1]).toMatchObject({ kind: "message", reason: "unresponsive" });
    expect(warnings).toHaveLength(1); // logged once per kind, no flood
    service.stop();
  });

  it("counts the failures and their waits from the start again after a success", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ME);
    await advance(0);
    await advance(30_000);
    s.world.failWith = null;
    await advance(60_000);
    expect(s.cards.at(-1)?.kind).toBe("profile");
    s.world.failWith = () => new Error("offline");
    await advance(FAST_INTERVAL_MS);
    // The first failure of a new outage: the profile stays, and the retry comes after the shortest wait.
    expect(s.cards.at(-1)?.kind).toBe("profile");
    const requests = apiCalls(s.calls, "ISteamUser");
    await advance(30_000);
    expect(apiCalls(s.calls, "ISteamUser")).toBeGreaterThan(requests);
    s.service.stop();
  });

  it("caps the backoff at 10 minutes", async () => {
    const { service, world, calls } = setup();
    world.failWith = () => new Error("offline");
    service.start(ME);
    await advance(0);
    for (const wait of [30_000, 60_000, 120_000, 240_000, 480_000]) await advance(wait);
    const before = calls.length;
    await advance(599_000);
    expect(calls.length).toBe(before);
    await advance(1_000);
    expect(calls.length).toBeGreaterThan(before);
    service.stop();
  });

  it("waits at least 5 minutes after rate limiting", async () => {
    const { service, world, calls } = setup();
    world.failWith = () => json(429, {});
    service.start(ME);
    await advance(0);
    const before = calls.length;
    await advance(299_000);
    expect(calls.length).toBe(before);
    world.failWith = null;
    await advance(1_000);
    expect(calls.length).toBeGreaterThan(before);
    service.stop();
  });

  it("names an unexpected error without its text", async () => {
    const warnings: string[] = [];
    const cards: SteamCard[] = [];
    const service = new SteamService({
      loadKey: () => Promise.reject(new Error("disk")),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: (card) => cards.push(SteamCardSchema.parse(card)),
      log: { info: () => {}, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ME);
    await advance(0);
    expect(warnings).toEqual(["Steam: request failed (internal: Error)."]);
    expect(cards[0]).toMatchObject({ reason: "unresponsive" });
    service.stop();
  });
});

describe("SteamService lifecycle", () => {
  it("stop() ends polling and aborts what is in flight", async () => {
    const { service, calls, cards } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    const count = calls.length;
    await advance(SLOW_INTERVAL_MS * 2);
    expect(calls).toHaveLength(count);
    expect(cards).toHaveLength(1);
  });

  it.each(["keyGate", "gate", "summariesGate", "imageGate"] as const)(
    "drops a cycle that was in flight (%s) when the service stopped",
    async (gateName) => {
      const { service, world, cards } = setup();
      const hold = deferred();
      world[gateName] = hold.promise;
      service.start(ME);
      await advance(0); // cycle started, blocked at the gate
      service.stop();
      hold.release();
      await advance(SLOW_INTERVAL_MS);
      expect(cards).toHaveLength(0);
      service.stop(); // idempotent
    },
  );

  it("ignores a failure of a cycle that was in flight when the service stopped", async () => {
    const { service, world, cards, warnings } = setup();
    const hold = deferred();
    world.gate = hold.promise;
    service.start(ME);
    await advance(0);
    service.stop();
    world.failWith = () => new Error("aborted");
    hold.release();
    await advance(SLOW_INTERVAL_MS);
    expect(cards).toHaveLength(0);
    expect(warnings).toHaveLength(0);
  });

  it("shows no favorite game and no cover when the account owns no games", async () => {
    const { service, world, cards } = setup();
    world.noGames = true;
    service.start(ME);
    await advance(0);
    expect(cards[0]).toMatchObject({ kind: "profile", gamesOwned: 0, favorite: null });
    service.stop();
  });

  it("refreshSoon() polls again shortly, but only while running and idle", async () => {
    const { service, calls } = setup();
    service.refreshSoon(); // not running: no-op
    await advance(10_000);
    expect(calls).toHaveLength(0);

    service.start(ME);
    await advance(0);
    const before = calls.length;
    service.refreshSoon();
    await advance(4_000);
    expect(calls).toHaveLength(before);
    await advance(1_000);
    expect(calls.length).toBeGreaterThan(before);
    service.stop();
  });

  it("refreshSoon() does not cut a rate-limit backoff short", async () => {
    const { service, world, calls } = setup();
    world.failWith = () => json(429, {});
    service.start(ME);
    await advance(0); // first request answered with 429: the retry is planned 5 minutes ahead
    const afterFailure = calls.length;
    service.refreshSoon(); // a wake-up from sleep
    await advance(10_000);
    expect(calls).toHaveLength(afterFailure);
    world.failWith = null;
    await advance(300_000);
    expect(calls.length).toBeGreaterThan(afterFailure);
    service.stop();
  });

  it("refreshSoon() leaves a running cycle alone", async () => {
    const { service, world, calls } = setup();
    const hold = deferred();
    world.gate = hold.promise;
    service.start(ME);
    await advance(0); // blocked in the first request
    service.refreshSoon(); // busy: no-op
    world.gate = null;
    hold.release();
    await advance(0);
    const afterFirstCycle = calls.length;
    await advance(10_000); // a (wrongly) scheduled refresh would fire after 5 s
    expect(calls).toHaveLength(afterFirstCycle);
    service.stop();
  });
});

describe("SteamService restart (Content Source Switcher)", () => {
  it("shows the last card at once and sends no request while it is fresh", async () => {
    const { service, calls, cards } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    await advance(60_000);
    const before = calls.length;
    service.start(ME);
    await advance(0);
    expect(calls).toHaveLength(before);
    expect(cards).toHaveLength(2);
    expect(cards[1]).toEqual(cards[0]);

    // The next cheap request stays due at the original time.
    await advance(FAST_INTERVAL_MS - 60_000 - 1);
    expect(calls).toHaveLength(before);
    await advance(1);
    expect(calls.slice(before)).toEqual(["ISteamUser"]);
    service.stop();
  });

  it("repeats only the cheap request once the fast interval has passed, while the slow data is still valid", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    await advance(FAST_INTERVAL_MS);
    const before = calls.length;
    service.start(ME);
    await advance(0);
    expect(calls.slice(before)).toEqual(["ISteamUser"]);
    service.stop();
  });

  it("loads the slow data again once it is older than ten minutes", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    await advance(SLOW_INTERVAL_MS);
    const before = calls.length;
    service.start(ME);
    await advance(0);
    expect(apiCalls(calls.slice(before), "IPlayerService")).toBe(3);
    service.stop();
  });

  it("does not reuse the card of another user", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    const before = calls.length;
    service.start(OTHER);
    await advance(0);
    expect(apiCalls(calls.slice(before), "IPlayerService")).toBe(3);
    service.stop();
  });

  it("forget() makes the next start ask for everything again", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    service.forget();
    const before = calls.length;
    service.start(ME);
    await advance(0);
    expect(apiCalls(calls.slice(before), "IPlayerService")).toBe(3);
    service.stop();
  });

  it("does not remember a run that ended in a failure", async () => {
    const { service, world, calls } = setup();
    service.start(ME);
    await advance(0);
    world.failWith = () => new Error("network down");
    await advance(FAST_INTERVAL_MS);
    service.stop();
    world.failWith = null;
    const before = calls.length;
    service.start(ME);
    await advance(0);
    expect(apiCalls(calls.slice(before), "IPlayerService")).toBe(3);
    service.stop();
  });

  it("does not show a card that was replaced by a message before the mode was left", async () => {
    const { service, world, cards } = setup();
    service.start(ME);
    await advance(0);
    world.noSelf = true;
    await advance(FAST_INTERVAL_MS);
    expect(cards.at(-1)?.kind).toBe("message");
    service.stop();
    world.noSelf = false;
    const shown = cards.length;
    service.start(ME);
    await advance(0);
    // The restart asks Steam again instead of re-publishing the old profile.
    expect(cards.length).toBe(shown + 1);
    expect(cards.at(-1)?.kind).toBe("profile");
    service.stop();
  });

  it("does not remember a key that was rejected", async () => {
    const { service, world, calls } = setup();
    service.start(ME);
    await advance(0);
    world.failWith = () => json(403, {});
    await advance(FAST_INTERVAL_MS);
    service.stop();
    world.failWith = null;
    const before = calls.length;
    service.start(ME);
    await advance(0);
    expect(apiCalls(calls.slice(before), "ISteamUser")).toBeGreaterThan(0);
    service.stop();
  });
});

/**
 * Run a service until its first card and return that status card.
 * @param prepare changes the fake Steam before the service starts
 * @param options the options of the fake setup
 * @param options.key the stored API key (null: none)
 * @returns the first card, which must be a status card
 */
async function firstMessage(
  prepare: (world: World) => void,
  options: { key?: string | null } = {},
): Promise<Extract<SteamCard, { kind: "message" }>> {
  const { service, world, cards } = setup(options);
  prepare(world);
  service.start(ME);
  await advance(0);
  service.stop();
  const card = cards[0];
  if (card?.kind !== "message") throw new Error("a status card was expected");
  return card;
}

const imageCalls = (calls: string[]) => calls.filter((c) => c.startsWith("image:")).length;

describe("SteamService status cards", () => {
  it("gives every kind of status card a headline and a detail, and tells the failures apart", async () => {
    const cards = [
      await firstMessage(() => {}, { key: null }),
      await firstMessage((world) => {
        world.failWith = () => json(403, {});
      }),
      await firstMessage((world) => {
        world.noSelf = true;
      }),
      await firstMessage((world) => {
        world.failWith = () => new Error("offline");
      }),
      await firstMessage((world) => {
        world.failWith = () => json(500, {});
      }),
    ];
    expect(cards.map((card) => card.reason)).toEqual([
      "no-credential",
      "unauthorized",
      "not-found",
      "offline",
      "unresponsive",
    ]);
    for (const card of cards) {
      expect(card.title).not.toBe("");
      expect(card.detail).not.toBe("");
    }
    expect(new Set(cards.map((card) => card.title)).size).toBe(cards.length);
  });

  it("logs the kind of a failure without a status and the status when there is one", async () => {
    const offline = setup();
    offline.world.failWith = () => new Error("offline");
    offline.service.start(ME);
    await advance(0);
    offline.service.stop();
    expect(offline.warnings[0]).toMatch(/\(network Error\)/);

    const server = setup();
    server.world.failWith = () => json(502, {});
    server.service.start(ME);
    await advance(0);
    server.service.stop();
    expect(server.warnings[0]).toMatch(/\(server 502\)/);
  });
});

describe("SteamService stop and restart details", () => {
  it("aborts every request that is in flight when it stops", async () => {
    const { service, signals } = setup();
    service.start(ME);
    await advance(0);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.some((signal) => signal.aborted)).toBe(false);
    service.stop();
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it("start() ends the previous run first, so its card is remembered for the new one", async () => {
    const { service, calls, signals } = setup();
    service.start(ME);
    await advance(0);
    const before = calls.length;
    service.start(ME);
    await advance(0);
    expect(calls.length).toBe(before);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    service.stop();
  });

  it("does not leave the old timer behind when it stops", async () => {
    const { service, keyLoads } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    const loads = keyLoads();
    await advance(FAST_INTERVAL_MS * 2);
    expect(keyLoads()).toBe(loads);
  });

  it.each([0, 1000])(
    "treats a remembered card as old once its next request is due (%d ms past the due time)",
    async (late) => {
      const { service, calls, cards } = setup();
      service.start(ME);
      await advance(0);
      service.stop();
      await advance(FAST_INTERVAL_MS + late);
      const shown = cards.length;
      const before = calls.length;
      service.start(ME);
      expect(cards.length).toBe(shown); // not shown again before Steam was asked
      await advance(0);
      expect(calls.slice(before)).toEqual(["ISteamUser"]);
      expect(cards.length).toBe(shown + 1);
      service.stop();
    },
  );

  it("can refresh a remembered card early after a wake-up", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    const before = calls.length;
    service.start(ME); // the card is fresh: no request is due for a long time
    await advance(0);
    expect(calls.length).toBe(before);
    service.refreshSoon();
    await advance(4_999);
    expect(calls.length).toBe(before);
    await advance(1);
    expect(calls.slice(before)).toEqual(["ISteamUser"]);
    service.stop();
  });

  it("keeps only one timer: a refresh after a wake-up replaces the planned poll", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    service.refreshSoon();
    await advance(5_000);
    const before = calls.length;
    await advance(FAST_INTERVAL_MS - 1);
    expect(calls.length).toBe(before); // the poll planned before the wake-up is gone
    await advance(1);
    expect(calls.length).toBeGreaterThan(before);
    service.stop();
  });

  it("does not start a second cycle while one is waiting for Steam", async () => {
    const { service, world, calls } = setup();
    const hold = deferred();
    world.gate = hold.promise;
    service.start(ME);
    await advance(0);
    const inFlight = calls.length;
    service.refreshSoon();
    await advance(10_000);
    expect(calls.length).toBe(inFlight);
    hold.release();
    await advance(0);
    service.stop();
  });

  it.each(["keyGate", "gate", "summariesGate", "imageGate"] as const)(
    "sends no further request when it stopped while a cycle waited at %s",
    async (gateName) => {
      const { service, world, calls } = setup();
      const hold = deferred();
      world[gateName] = hold.promise;
      service.start(ME);
      await advance(0);
      service.stop();
      const sent = calls.length;
      hold.release();
      await advance(SLOW_INTERVAL_MS);
      expect(calls.length).toBe(sent);
    },
  );

  it("downloads the images again after a run that ended in a failure", async () => {
    const { service, world, calls } = setup();
    service.start(ME);
    await advance(0);
    const first = imageCalls(calls);
    expect(first).toBeGreaterThan(0);
    world.failWith = () => new Error("network down");
    await advance(FAST_INTERVAL_MS);
    service.stop();
    world.failWith = null;
    service.start(ME);
    await advance(0);
    expect(imageCalls(calls)).toBe(first * 2);
    service.stop();
  });

  it("downloads the images again after forget()", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    const first = imageCalls(calls);
    service.stop();
    service.forget();
    service.start(ME);
    await advance(0);
    expect(imageCalls(calls)).toBe(first * 2);
    service.stop();
  });

  it("keeps the images while the remembered card is still used", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    const first = imageCalls(calls);
    service.stop();
    await advance(FAST_INTERVAL_MS);
    service.start(ME);
    await advance(0);
    expect(imageCalls(calls)).toBe(first);
    service.stop();
  });
});

describe("SteamService requests", () => {
  it("asks only for the own profile when the friend list is private", async () => {
    const { service, world, urls } = setup();
    world.privateFriends = true;
    service.start(ME);
    await advance(0);
    const summaries = urls.filter((href) => href.includes("GetPlayerSummaries"));
    expect(summaries.length).toBe(1);
    expect(new URL(summaries[0]!).searchParams.get("steamids")).toBe(ME);
    service.stop();
  });

  it("asks for the own profile and every friend otherwise", async () => {
    const { service, urls } = setup();
    service.start(ME);
    await advance(0);
    const summaries = urls.find((href) => href.includes("GetPlayerSummaries"));
    expect(new URL(summaries!).searchParams.get("steamids")).toBe(`${ME},${FRIEND},${OTHER}`);
    service.stop();
  });

  it("does not cut the pause after a rejected key short when the system wakes up", async () => {
    const { service, world, calls } = setup();
    world.failWith = () => json(403, {});
    service.start(ME);
    await advance(0);
    const afterFailure = calls.length;
    service.refreshSoon();
    await advance(10_000);
    expect(calls.length).toBe(afterFailure);
    world.failWith = null;
    await advance(600_000);
    expect(calls.length).toBeGreaterThan(afterFailure);
    service.stop();
  });
});

describe("SteamService after the system clock was set back", () => {
  const HOUR = 60 * 60_000;

  it("keeps a rate-limit backoff at its planned length after a resume", async () => {
    const { service, world, calls } = setup();
    world.failWith = () => json(429, {});
    service.start(ME);
    await advance(0); // the retry is planned 5 minutes ahead
    world.failWith = null;
    const afterFailure = calls.length;
    vi.setSystemTime(Date.now() - HOUR);
    service.refreshSoon();
    await advance(300_000 - 1);
    expect(calls).toHaveLength(afterFailure);
    await advance(1);
    expect(calls.length).toBeGreaterThan(afterFailure);
    service.stop();
  });

  it("asks again after a restart no later than the poll that was planned", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    service.stop();
    vi.setSystemTime(Date.now() - HOUR);
    const before = calls.length;
    service.start(ME);
    await advance(FAST_INTERVAL_MS - 1);
    expect(calls).toHaveLength(before);
    await advance(1);
    expect(calls.length).toBeGreaterThan(before);
    service.stop();
  });

  it("loads the slow data again when its age is unknown", async () => {
    const { service, calls } = setup();
    service.start(ME);
    await advance(0);
    expect(apiCalls(calls, "IPlayerService")).toBe(3);
    vi.setSystemTime(Date.now() - HOUR);
    await advance(FAST_INTERVAL_MS);
    expect(apiCalls(calls, "IPlayerService")).toBe(6);
    service.stop();
  });
});

describe("SteamService: what the log tells", () => {
  it("reports a user that Steam does not know once, and that the profile is back", async () => {
    const s = setup();
    s.world.noSelf = true;
    s.service.start(ME);
    await advance(0);
    await advance(FAST_INTERVAL_MS * 3);
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("not-found");
    expect(s.warnings[0]).not.toContain(ME);
    s.world.noSelf = false;
    await advance(FAST_INTERVAL_MS);
    expect(s.cards.at(-1)?.kind).toBe("profile");
    s.world.noSelf = true;
    await advance(FAST_INTERVAL_MS);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("reports an outage once over several starts, and anew for another user or key", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    const start = async (steamId: string): Promise<void> => {
      s.service.start(steamId);
      await advance(0);
    };
    await start(ME);
    await start(ME);
    expect(s.warnings).toHaveLength(1);
    await start(OTHER);
    expect(s.warnings).toHaveLength(2);
    s.service.secretChanged();
    await start(OTHER);
    expect(s.warnings).toHaveLength(3);
    s.service.stop();
  });
});
