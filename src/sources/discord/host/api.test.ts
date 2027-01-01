import { describe, expect, it, vi } from "vitest";
import { DISCORD_MAX_LIST } from "../model";
import { digitGroups, unreadBody } from "../../../testUtils";
import {
  DISCORD_GATEWAY_URL_PATTERN,
  DiscordApi,
  DiscordApiError,
  errorKind,
  listReason,
  readList,
} from "./api";
import type { FetchLike, FetchResponse } from "./api";

const TOKEN = `${"M".repeat(26)}.${"G".repeat(6)}.${"x".repeat(38)}`;
const GUILD = "123456789012345678";
const CHANNEL = "223456789012345678";
const USER = "80351110224678912";

// A fake response; `body === undefined` simulates a non-JSON body.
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

interface Call {
  readonly url: URL;
  readonly init: Parameters<FetchLike>[1];
}

// A client on a fake network recording every request.
function client(handler: (url: URL) => FetchResponse | Error, signal = new AbortController().signal) {
  const calls: Call[] = [];
  const fetchFn: FetchLike = (href, init) => {
    const url = new URL(href);
    calls.push({ url, init });
    if (init.signal.aborted) return Promise.reject(new Error("aborted"));
    const result = handler(url);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { api: new DiscordApi(fetchFn, TOKEN, signal), calls };
}

// The error a request against the given answer fails with.
async function failure(answer: FetchResponse | Error, signal?: AbortSignal): Promise<DiscordApiError> {
  try {
    await client(() => answer, signal).api.guilds();
  } catch (error) {
    if (error instanceof DiscordApiError) return error;
    throw error;
  }
  throw new Error("Expected the request to fail.");
}

describe("DiscordApi requests", () => {
  it("sends the bot token to the v10 API and forbids redirects", async () => {
    const { api, calls } = client(() => res(200, []));
    await api.guilds();
    const call = calls[0];
    expect(call?.url.origin).toBe("https://discord.com");
    expect(call?.url.pathname).toBe("/api/v10/users/@me/guilds");
    expect(call?.url.searchParams.get("limit")).toBe("200");
    expect(call?.init.headers?.Authorization).toBe(`Bot ${TOKEN}`);
    expect(call?.init.headers?.["User-Agent"]).toMatch(/^DiscordBot \(/);
    expect(call?.init.redirect).toBe("error");
    expect(call?.init.headers?.Accept).toBe("application/json");
  });

  it("reads the gateway address and the identify budget", async () => {
    const { api, calls } = client(() =>
      res(200, {
        url: "wss://gateway.discord.gg/",
        session_start_limit: { remaining: 999, reset_after: 5000 },
      }),
    );
    expect(await api.gateway()).toEqual({
      url: "wss://gateway.discord.gg",
      remaining: 999,
      resetAfterMs: 5000,
    });
    expect(calls[0]?.url.pathname).toBe("/api/v10/gateway/bot");
  });

  it("refuses a gateway address that is not wss", async () => {
    const { api } = client(() =>
      res(200, { url: "https://evil.test/x", session_start_limit: { remaining: 1, reset_after: 0 } }),
    );
    await expect(api.gateway()).rejects.toMatchObject({ kind: "shape" });
  });

  it("refuses a wss gateway address outside discord.gg (the token would go there)", async () => {
    for (const url of ["wss://evil.test", "wss://evildiscord.gg", "wss://discord.gg.evil.test"]) {
      const { api } = client(() => res(200, { url, session_start_limit: { remaining: 1, reset_after: 0 } }));
      await expect(api.gateway(), url).rejects.toMatchObject({ kind: "shape" });
    }
  });

  it("sorts the servers by name and drops broken entries", async () => {
    const { api } = client(() =>
      res(200, [
        { id: GUILD, name: "Zeta" },
        { id: "bad", name: "Bad" },
        { id: CHANNEL, name: 5 },
        { id: USER, name: "Alpha" },
      ]),
    );
    expect(await api.guilds()).toEqual([
      { id: CHANNEL, name: "" },
      { id: USER, name: "Alpha" },
      { id: GUILD, name: "Zeta" },
    ]);
  });

  it("lists only text and announcement channels in the server's order", async () => {
    const { api, calls } = client(() =>
      res(200, [
        { id: GUILD, type: 0, name: "second", position: 2 },
        { id: CHANNEL, type: 2, name: "voice", position: 0 },
        { id: USER, type: 5, name: "first", position: 1 },
        { id: "80351110224678913", type: 0, name: null, position: 3 },
      ]),
    );
    expect(await api.channels(GUILD)).toEqual([
      { id: USER, name: "first" },
      { id: GUILD, name: "second" },
      { id: "80351110224678913", name: "" },
    ]);
    expect(calls[0]?.url.pathname).toBe(`/api/v10/guilds/${GUILD}/channels`);
  });

  it("reads the newest message or none", async () => {
    const message = {
      id: CHANNEL,
      channel_id: CHANNEL,
      author: { id: USER },
      content: "hello",
      timestamp: "2026-12-09T12:00:00.000Z",
    };
    const { api, calls } = client(() => res(200, [message]));
    expect((await api.latestMessage(CHANNEL))?.content).toBe("hello");
    expect(calls[0]?.url.pathname).toBe(`/api/v10/channels/${CHANNEL}/messages`);
    expect(calls[0]?.url.searchParams.get("limit")).toBe("1");
    expect(await client(() => res(200, [])).api.latestMessage(CHANNEL)).toBeNull();
  });
});

describe("DiscordApi failures", () => {
  it("release the body of a refused answer, and never cancel one that is read", async () => {
    for (const status of [199, 300, 401, 500]) {
      const refused = unreadBody(res(status, []));
      await failure(refused.response);
      expect(refused.released(), String(status)).toBe(1);
    }
    for (const status of [200, 299]) {
      const read = unreadBody(res(status, []));
      await client(() => read.response)
        .api.guilds()
        .catch(() => undefined);
      expect(read.released(), String(status)).toBe(0);
    }
  });

  it("map the HTTP status to a kind", async () => {
    expect((await failure(res(401, {}))).kind).toBe("auth");
    expect((await failure(res(403, {}))).kind).toBe("forbidden");
    expect((await failure(res(404, {}))).kind).toBe("not-found");
    expect((await failure(res(429, {}))).kind).toBe("rate");
    const server = await failure(res(502, {}));
    expect(server).toMatchObject({ kind: "server", status: 502 });
    expect((await failure(res(302, {}))).kind).toBe("server");
  });

  it("report unreadable bodies as shape and missing answers as network", async () => {
    expect((await failure(res(200, undefined))).kind).toBe("shape");
    await expect(client(() => res(200, { not: "a gateway" })).api.gateway()).rejects.toMatchObject({
      kind: "shape",
    });
    expect(await client(() => res(200, { not: "a list" })).api.guilds()).toEqual([]);
    const network = await failure(new Error(`ECONNRESET Bot ${TOKEN}`));
    expect(network).toMatchObject({ kind: "network", status: 0 });
    expect(network.message).not.toContain(TOKEN);
  });

  it("report an oversized body as shape and a body that breaks off as network", async () => {
    const oversized: FetchResponse = { ...res(200, []), headers: { get: () => "99999999" } };
    expect((await failure(oversized)).kind).toBe("shape");
    const broken: FetchResponse = {
      ...res(200, []),
      arrayBuffer: () => Promise.reject(new Error("terminated")),
    };
    expect((await failure(broken)).kind).toBe("network");
  });

  it("fail as network when the service already stopped", async () => {
    const controller = new AbortController();
    controller.abort();
    expect((await failure(res(200, []), controller.signal)).kind).toBe("network");
  });

  it("never carry the token", async () => {
    for (const status of [401, 403, 404, 429, 500]) {
      expect((await failure(res(status, { token: TOKEN }))).message).not.toContain(TOKEN);
    }
  });
});

describe("errorKind", () => {
  it("keeps the kind of a Discord error and calls anything else internal", () => {
    expect(errorKind(new DiscordApiError("rate", 429))).toBe("rate");
    expect(errorKind(new Error("boom"))).toBe("internal");
    expect(errorKind("boom")).toBe("internal");
  });
});

describe("listReason and readList", () => {
  it("turn every failure into a reason code", () => {
    expect(listReason(new DiscordApiError("auth", 401))).toBe("unauthorized");
    expect(listReason(new DiscordApiError("forbidden", 403))).toBe("not-found");
    expect(listReason(new DiscordApiError("not-found", 404))).toBe("not-found");
    expect(listReason(new DiscordApiError("rate", 429))).toBe("rate-limited");
    expect(listReason(new DiscordApiError("network", 0))).toBe("unreachable");
    expect(listReason(new DiscordApiError("server", 500))).toBe("error");
    expect(listReason(new DiscordApiError("shape", 200))).toBe("error");
    expect(listReason(new Error("boom"))).toBe("error");
  });

  it("answers with the items or the reason", async () => {
    const onFailure = vi.fn();
    expect(await readList(() => Promise.resolve([{ id: GUILD, name: "a" }]), onFailure)).toEqual({
      ok: true,
      items: [{ id: GUILD, name: "a" }],
    });
    expect(onFailure).not.toHaveBeenCalled();
    expect(await readList(() => Promise.reject(new DiscordApiError("rate", 429)), onFailure)).toEqual({
      ok: false,
      reason: "rate-limited",
    });
    expect(onFailure.mock.calls).toEqual([["rate 429"]]);
  });
});

describe("DiscordApi limits and codes", () => {
  it("treats every status outside 200 to 299 as a server failure, boundaries included", async () => {
    for (const status of [100, 199, 300, 399]) {
      expect((await failure(res(status, []))).kind).toBe("server");
    }
    expect(await client(() => res(299, [])).api.guilds()).toEqual([]);
  });

  it("keeps at most the maximum number of channels, dropping the last ones in the server's order", async () => {
    const count = DISCORD_MAX_LIST + 5;
    const channels = Array.from({ length: count }, (_unused, index) => ({
      id: String(100000000000000000n + BigInt(index)),
      type: 0,
      name: `c${count - index}`,
      position: count - index,
    }));
    const { api } = client(() => res(200, channels));
    const result = await api.channels(GUILD);
    expect(result.length).toBe(DISCORD_MAX_LIST);
    expect(result[0]?.name).toBe("c1");
    expect(result.some((entry) => entry.name === `c${count}`)).toBe(false);
  });
});

describe("DiscordApiError", () => {
  it("is named, carries kind and status and mentions the status only when there is one", () => {
    const withStatus = new DiscordApiError("server", 502);
    expect(withStatus.name).toBe("DiscordApiError");
    expect(withStatus).toMatchObject({ kind: "server", status: 502 });
    expect(withStatus.message).toContain("server");
    expect(digitGroups(withStatus.message)).toEqual(["502"]);
    const without = new DiscordApiError("server", 0);
    expect(without.message).toContain("server");
    expect(digitGroups(without.message)).toEqual([]);
    expect(withStatus.message.length - without.message.length).toBe(" 502".length);
  });
});

describe("DISCORD_GATEWAY_URL_PATTERN", () => {
  it("accepts discord.gg itself and its subdomains, nothing that only ends like it", () => {
    expect(DISCORD_GATEWAY_URL_PATTERN.test("wss://discord.gg")).toBe(true);
    expect(DISCORD_GATEWAY_URL_PATTERN.test("wss://gateway.discord.gg/")).toBe(true);
    expect(DISCORD_GATEWAY_URL_PATTERN.test("wss://evildiscord.gg")).toBe(false);
  });
});
