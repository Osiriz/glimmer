import { describe, expect, it } from "vitest";
import { unreadBody } from "../../../testUtils";
import { SteamApi, SteamApiError } from "./api";
import type { FetchLike, FetchResponse } from "./api";

const KEY = "0123456789abcdef0123456789abcdef";

// Build a fake response; `body === undefined` simulates a non-JSON body.
function res(status: number, body?: unknown): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      Promise.resolve(
        new TextEncoder().encode(body === undefined ? "not json" : JSON.stringify(body)).buffer,
      ),
  };
}

// Fake network recording every requested URL.
function fakeFetch(handler: (url: URL) => FetchResponse | Error): { fetchFn: FetchLike; urls: URL[] } {
  const urls: URL[] = [];
  const fetchFn: FetchLike = (href, init) => {
    const url = new URL(href);
    urls.push(url);
    if (init.signal.aborted) return Promise.reject(new Error("aborted"));
    const result = handler(url);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { fetchFn, urls };
}

const api = (handler: (url: URL) => FetchResponse | Error, signal = new AbortController().signal) => {
  const { fetchFn, urls } = fakeFetch(handler);
  return { api: new SteamApi(fetchFn, KEY, signal), urls };
};

describe("SteamApi requests", () => {
  it("sends the key and JSON format to api.steampowered.com", async () => {
    const { api: client, urls } = api(() => res(200, { response: { players: [] } }));
    await client.players(["1"]);
    const url = urls[0]!;
    expect(url.origin).toBe("https://api.steampowered.com");
    expect(url.pathname).toBe("/ISteamUser/GetPlayerSummaries/v2/");
    expect(url.searchParams.get("key")).toBe(KEY);
    expect(url.searchParams.get("format")).toBe("json");
    expect(url.searchParams.get("steamids")).toBe("1");
  });

  it("batches summaries by 100 IDs and merges the results", async () => {
    const { api: client, urls } = api((url) => {
      const ids = url.searchParams.get("steamids")!.split(",");
      return res(200, { response: { players: ids.map((steamid) => ({ steamid })) } });
    });
    const ids = Array.from({ length: 150 }, (_, i) => String(i));
    const players = await client.players(ids);
    expect(urls).toHaveLength(2);
    expect(urls[0]!.searchParams.get("steamids")!.split(",")).toHaveLength(100);
    expect(urls[1]!.searchParams.get("steamids")!.split(",")).toHaveLength(50);
    expect(players).toHaveLength(150);
  });

  it("makes no request for an empty ID list", async () => {
    const { api: client, urls } = api(() => res(200, {}));
    expect(await client.players([])).toEqual([]);
    expect(urls).toHaveLength(0);
  });

  it("reads badges, owned games and recent games", async () => {
    const { api: client, urls } = api((url) => {
      if (url.pathname.includes("GetBadges")) {
        return res(200, { response: { player_level: 10, player_xp: 1061 } });
      }
      if (url.pathname.includes("GetOwnedGames")) {
        return res(200, { response: { games: [{ appid: 1, name: "A", playtime_forever: 5 }] } });
      }
      return res(200, { response: { games: [{ appid: 1, name: "A", playtime_2weeks: 7 }] } });
    });
    expect((await client.badges("7")).response.player_level).toBe(10);
    expect((await client.ownedGames("7"))[0]?.playtime_forever).toBe(5);
    expect((await client.recentGames("7"))[0]?.playtime_2weeks).toBe(7);
    const owned = urls.find((u) => u.pathname.includes("GetOwnedGames"))!;
    expect(owned.searchParams.get("include_appinfo")).toBe("1");
    expect(owned.searchParams.get("include_played_free_games")).toBe("1");
  });
});

describe("SteamApi friend list", () => {
  it("returns the friend IDs", async () => {
    const { api: client } = api(() => res(200, { friendslist: { friends: [{ steamid: "9" }] } }));
    expect(await client.friendIds("7")).toEqual(["9"]);
  });

  it("returns null when the list is not visible (401/403)", async () => {
    expect(await api(() => res(401, {})).api.friendIds("7")).toBeNull();
    expect(await api(() => res(403, undefined)).api.friendIds("7")).toBeNull();
  });

  it("fails on other statuses and unexpected bodies", async () => {
    await expect(api(() => res(404, {})).api.friendIds("7")).rejects.toMatchObject({ kind: "server" });
    await expect(api(() => res(200, { nope: 1 })).api.friendIds("7")).rejects.toMatchObject({
      kind: "shape",
    });
  });
});

// Run a failing badges call and return the error it throws.
async function kindOf(
  handler: (url: URL) => FetchResponse | Error,
  signal?: AbortSignal,
): Promise<SteamApiError> {
  try {
    await api(handler, signal).api.badges("7");
  } catch (error) {
    expect(error).toBeInstanceOf(SteamApiError);
    return error as SteamApiError;
  }
  throw new Error("expected a failure");
}

describe("SteamApi errors", () => {
  it("releases the body of a refused answer, and never cancels one it reads", async () => {
    for (const status of [429, 500]) {
      const refused = unreadBody(res(status, {}));
      await expect(api(() => refused.response).api.badges("76561198000000001")).rejects.toThrow();
      expect(refused.released(), String(status)).toBe(1);
    }
    const read = unreadBody(res(200, {}));
    await api(() => read.response)
      .api.badges("76561198000000001")
      .catch(() => undefined);
    expect(read.released()).toBe(0);
  });

  it("classifies 401/403 as auth (also for non-JSON bodies)", async () => {
    expect((await kindOf(() => res(403, undefined))).kind).toBe("auth");
    expect((await kindOf(() => res(401, {}))).kind).toBe("auth");
  });

  it("classifies 429 as rate and 5xx as server", async () => {
    expect((await kindOf(() => res(429, {}))).kind).toBe("rate");
    const server = await kindOf(() => res(503, {}));
    expect(server.kind).toBe("server");
    expect(server.status).toBe(503);
  });

  it("classifies other non-2xx statuses as server", async () => {
    expect((await kindOf(() => res(404, {}))).kind).toBe("server");
  });

  it("classifies a failed request as network", async () => {
    const error = await kindOf(() => new Error("ECONNRESET https://api.steampowered.com/?key=" + KEY));
    expect(error.kind).toBe("network");
    expect(error.status).toBe(0);
  });

  it("classifies an unexpected body as shape", async () => {
    expect((await kindOf(() => res(200, { response: "x" }))).kind).toBe("shape");
    expect((await kindOf(() => res(200, undefined))).kind).toBe("shape");
  });

  it("never leaks the key or the URL in the error message", async () => {
    const error = await kindOf(() => new Error(`failed for key=${KEY}`));
    expect(error.message).not.toContain(KEY);
    expect(error.message).not.toContain("api.steampowered.com");
    // The message names the failure category and status, nothing else.
    expect(error.message).toContain("network");
    const server = (await kindOf(() => res(500, {}))).message;
    expect(server).toContain("server");
    expect(server).toContain("500");
  });

  it("fails as network when the service signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    expect((await kindOf(() => res(200, {}), controller.signal)).kind).toBe("network");
  });
});

describe("SteamApi request details", () => {
  it("refuses redirects, because the key travels in the address", async () => {
    const inits: Parameters<FetchLike>[1][] = [];
    const fetchFn: FetchLike = (_href, init) => {
      inits.push(init);
      return Promise.resolve(res(200, { response: { players: [] } }));
    };
    await new SteamApi(fetchFn, KEY, new AbortController().signal).players(["1"]);
    expect(inits).toHaveLength(1);
    expect(inits[0]?.redirect).toBe("error");
  });

  it("names the user in every request that is about one user", async () => {
    const { api: client, urls } = api((url) => {
      if (url.pathname.includes("GetFriendList")) return res(200, { friendslist: { friends: [] } });
      if (url.pathname.includes("GetBadges")) return res(200, { response: {} });
      return res(200, { response: { games: [] } });
    });
    await client.badges("7");
    await client.ownedGames("7");
    await client.recentGames("7");
    await client.friendIds("7");
    expect(urls.length).toBe(4);
    for (const url of urls) expect(url.searchParams.get("steamid")).toBe("7");
    const friends = urls.find((url) => url.pathname.includes("GetFriendList"))!;
    expect(friends.searchParams.get("relationship")).toBe("friend");
  });
});

describe("SteamApi status boundaries", () => {
  const players = { response: { players: [{ steamid: "1" }] } };
  const friends = { friendslist: { friends: [{ steamid: "9" }] } };

  it.each([199, 300])("does not accept the answer of an HTTP %d", async (status) => {
    await expect(api(() => res(status, players)).api.players(["1"])).rejects.toMatchObject({
      kind: "server",
      status,
    });
    await expect(api(() => res(status, friends)).api.friendIds("7")).rejects.toMatchObject({
      kind: "server",
      status,
    });
  });

  it.each([200, 204, 299])("accepts the answer of an HTTP %d", async (status) => {
    expect((await api(() => res(status, players)).api.players(["1"])).length).toBe(1);
    expect(await api(() => res(status, friends)).api.friendIds("7")).toEqual(["9"]);
  });
});

describe("SteamApiError", () => {
  it("is named, and says only the kind and the status", () => {
    const withStatus = new SteamApiError("server", 503);
    const without = new SteamApiError("network", 0);
    expect(withStatus.name).toBe("SteamApiError");
    expect(without.name).toBe("SteamApiError");
    expect(withStatus.message).toMatch(/\(server 503\)$/);
    expect(without.message).toMatch(/\(network\)$/);
  });
});

describe("SteamApi causes", () => {
  it("reports an answer that breaks off while it is read as a network failure", async () => {
    const broken = {
      ...res(200, {}),
      arrayBuffer: () => Promise.reject(new DOMException("timed out", "TimeoutError")),
    };
    const failure = api(() => broken).api.players(["1"]);
    await expect(failure).rejects.toMatchObject({ kind: "network", status: 200, causeCode: "TIMEOUT" });
  });

  it("names the place where an answer has another format, without its content", async () => {
    const failure = api(() => res(200, { response: { players: "secret" } })).api.players(["1"]);
    await expect(failure).rejects.toMatchObject({
      kind: "shape",
      causeCode: "at response.players (invalid_type)",
    });
  });
});

describe("a server error with a real body stream", () => {
  it("stays a server error, although its body was thrown away unread", async () => {
    for (const status of [500, 503]) {
      expect((await kindOf(() => new Response("{}", { status }))).kind, String(status)).toBe("server");
    }
  });
});
