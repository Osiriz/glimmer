import { describe, expect, it } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { basicAuthHeader } from "../../../sourcekit/host/basicAuth";
import { unreadBody } from "../../../testUtils";
import { AdguardhomeApi, AdguardhomeApiError } from "./api";

const LOGIN = "admin:s3cr3t-pässword";
const ORIGIN = "http://192.0.2.1:3000";
const STATS_URL = `${ORIGIN}/control/stats?recent=86400000`;
const STATS = {
  time_units: "hours",
  num_dns_queries: 100,
  num_blocked_filtering: 25,
  dns_queries: [40, 60],
  top_clients: [{ "192.0.2.17": 90 }, { phone: 10 }],
};
const PROTECTION = { protection_enabled: true, protection_disabled_duration: 0, running: true };
const CONFIG = { enabled: true, interval: 86_400_000 };
const CLIENTS = [{ "192.0.2.17": { name: "Laptop" } }, { phone: { name: "" } }];

interface ResOptions {
  /** Raw body text instead of the JSON of `body`. */
  raw?: string;
  headers?: Record<string, string>;
  readError?: Error;
}

// Build a fake response. The body is served through arrayBuffer() only (json() must never be used).
function res(status: number, body?: unknown, options: ResOptions = {}): FetchResponse {
  const headers = options.headers ?? {};
  const bytes = new TextEncoder().encode(options.raw ?? JSON.stringify(body)).buffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      options.readError ? Promise.reject(options.readError) : Promise.resolve(bytes as ArrayBuffer),
  };
}

const isStats = (path: string): boolean => /^\/stats(\?|$)/.test(path);

type Override = (path: string, init: FetchInit) => FetchResponse | Error | undefined;

/**
 * A client whose server answers every section.
 * @param override answers a request itself, or returns undefined for the default answer
 * @param signal the stop signal
 * @returns the client and the requests it made
 */
function setup(override: Override = () => undefined, signal = new AbortController().signal) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    if (init.signal.aborted) return Promise.reject(new Error("aborted"));
    const path = url.slice(`${ORIGIN}/control`.length);
    const answer =
      override(path, init) ??
      (isStats(path)
        ? res(200, STATS)
        : path === "/stats/config"
          ? res(200, CONFIG)
          : path === "/status"
            ? res(200, PROTECTION)
            : path === "/clients/search"
              ? res(200, CLIENTS)
              : res(404, {}));
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { api: new AdguardhomeApi(fetchFn, { origin: ORIGIN, signal, now: () => 1234 }), requests };
}

async function failureOf(override: Override, login: string | null = LOGIN): Promise<AdguardhomeApiError> {
  try {
    await setup(override).api.status(login);
  } catch (error) {
    return error as AdguardhomeApiError;
  }
  throw new Error("expected a failure");
}

describe("AdguardhomeApi.status", () => {
  it("asks for the last 24 hours, the protection and the names of the clients", async () => {
    const { api, requests } = setup();
    const data = await api.status(LOGIN);
    expect(data.readAt).toBe(1234);
    expect(data.stats.num_dns_queries).toBe(100);
    expect(data.config).toEqual({ enabled: true });
    expect(data.protection).toEqual(PROTECTION);
    expect(data.clients).toEqual(CLIENTS);
    expect(api.missing).toEqual([]);

    expect(requests.map(({ url, init }) => [init.method, url])).toEqual([
      ["GET", STATS_URL],
      ["GET", `${ORIGIN}/control/stats/config`],
      ["GET", `${ORIGIN}/control/status`],
      ["POST", `${ORIGIN}/control/clients/search`],
    ]);
    expect(JSON.parse(requests[3]?.init.body ?? "")).toEqual({
      clients: [{ id: "192.0.2.17" }, { id: "phone" }],
    });
    expect(requests[3]?.init.headers?.["Content-Type"]).toBe("application/json");
    expect(requests[0]?.init.body).toBeUndefined();
    expect(requests[0]?.init.headers?.["Content-Type"]).toBeUndefined();
    for (const { init } of requests) {
      expect(init.redirect).toBe("error");
      expect(init.headers?.["Authorization"]).toBe(basicAuthHeader(LOGIN));
      expect(init.headers?.["User-Agent"]).toBe("Glimmer");
    }
  });

  it("sends no login when there is none, also after one was sent", async () => {
    const { api, requests } = setup();
    await api.status(LOGIN);
    requests.length = 0;
    await api.status(null);
    expect(requests).toHaveLength(4);
    for (const { init } of requests) expect(init.headers).not.toHaveProperty("Authorization");
  });

  it("tries a refused login once only: AdGuard Home blocks the address after five attempts", async () => {
    const { api, requests } = setup(() => res(401));
    await expect(api.status(LOGIN)).rejects.toMatchObject({ kind: "auth", status: 401 });
    expect(requests).toHaveLength(1);
  });

  it("asks for no names when there are no clients", async () => {
    const { api, requests } = setup((path) =>
      isStats(path) ? res(200, { ...STATS, top_clients: [] }) : undefined,
    );
    expect((await api.status(LOGIN)).clients).toEqual([]);
    expect(requests).toHaveLength(3);
    expect(api.missing).toEqual([]);
  });

  it("takes all the server keeps when that is less than 24 hours, and remembers it", async () => {
    const { api, requests } = setup((path) => (path.includes("recent") ? res(400, {}) : undefined));
    expect((await api.status(LOGIN)).stats.num_dns_queries).toBe(100);
    await api.status(LOGIN);
    const paths = requests
      .map(({ url }) => url)
      .filter((url) => isStats(url.slice(`${ORIGIN}/control`.length)));
    expect(paths).toEqual([STATS_URL, `${ORIGIN}/control/stats`, `${ORIGIN}/control/stats`]);
  });

  it("fails when the server refuses the statistics without a period too", async () => {
    expect(await failureOf((path) => (isStats(path) ? res(400, {}) : undefined))).toMatchObject({
      kind: "server",
      status: 400,
    });
  });

  it("keeps the card when another section fails, and names what is missing in a fixed order", async () => {
    const { api } = setup((path) => {
      if (path === "/status") return res(500, {});
      if (path === "/stats/config") return res(200, {});
      if (path === "/clients/search") return res(404, {});
      return undefined;
    });
    const data = await api.status(LOGIN);
    expect(data.config).toBeNull();
    expect(data.protection).toBeNull();
    expect(data.clients).toBeNull();
    expect(api.missing.map(({ name, kind }) => [name, kind])).toEqual([
      ["clients", "server"],
      ["protection", "server"],
      ["settings", "shape"],
    ]);
  });

  it("forgets what was missing once the answer is complete", async () => {
    let broken = true;
    const { api } = setup((path) => (path === "/status" && broken ? new Error("down") : undefined));
    await api.status(LOGIN);
    expect(api.missing).toHaveLength(1);
    broken = false;
    await api.status(LOGIN);
    expect(api.missing).toEqual([]);
  });

  it("fails when the login is refused for another section, and passes a bug on", async () => {
    expect((await failureOf((path) => (path === "/status" ? res(403) : undefined))).kind).toBe("auth");
    const bug = await failureOf((path) => {
      if (path !== "/status") return undefined;
      const response = res(200, PROTECTION);
      return Object.defineProperty(response, "status", {
        get: () => {
          throw new TypeError("a bug");
        },
      });
    });
    expect(bug).toBeInstanceOf(TypeError);
  });
});

describe("failures of the statistics", () => {
  it.each([
    [401, "auth"],
    [403, "auth"],
    [404, "server"],
    [500, "server"],
    [302, "server"],
  ] as const)("HTTP %s is %s", async (status, kind) => {
    expect(await failureOf(() => res(status, {}))).toMatchObject({ kind, status });
  });

  it("are network failures when the request throws or the body breaks", async () => {
    expect(await failureOf(() => new Error("ECONNREFUSED"))).toMatchObject({ kind: "network", status: 0 });
    expect((await failureOf(() => res(200, null, { readError: new Error("x") }))).kind).toBe("network");
  });

  it("are shape failures for a wrong, broken or oversized answer", async () => {
    expect((await failureOf(() => res(200, { hello: "world" }))).kind).toBe("shape");
    expect((await failureOf(() => res(200, null, { raw: "<html>" }))).kind).toBe("shape");
    const headers = { "content-length": String(1024 * 1024 + 1) };
    expect((await failureOf(() => res(200, STATS, { headers }))).kind).toBe("shape");
    const allowed = { "content-length": String(1024 * 1024) };
    const { api } = setup((path) => (isStats(path) ? res(200, STATS, { headers: allowed }) : undefined));
    await expect(api.status(LOGIN)).resolves.toBeDefined();
  });

  it("never carry the login or the address", async () => {
    for (const answer of [res(401, {}), new Error(`${ORIGIN} ${LOGIN}`), res(200, { a: LOGIN })]) {
      const error = await failureOf(() => answer);
      expect(error).toBeInstanceOf(AdguardhomeApiError);
      expect(error.name).toBe("AdguardhomeApiError");
      expect(`${error.message} ${error.causeCode}`).not.toMatch(/s3cr3t|192\.0\.2/);
    }
  });

  it("name no client when the answer about the clients is broken", async () => {
    const odd = "x".repeat(2000);
    for (const [answer, clients] of [
      [
        [{ "192.0.2.17": null }, { [odd]: { name: 5 } }],
        [{ "192.0.2.17": { name: "" } }, { [odd]: { name: "" } }],
      ],
      [["192.0.2.17"], null],
      [{ "192.0.2.17": {} }, null],
    ] as const) {
      const { api } = setup((path) => (path === "/clients/search" ? res(200, answer) : undefined));
      expect((await api.status(LOGIN)).clients).toEqual(clients);
      expect(JSON.stringify(api.missing)).not.toContain("192.0.2.17");
    }
  });

  it("release the connection of a refused answer", async () => {
    const refused = unreadBody(res(500, {}));
    await failureOf(() => refused.response);
    expect(refused.released()).toBe(1);
  });

  it("end with the stop of the service", async () => {
    const controller = new AbortController();
    controller.abort();
    const { api } = setup(undefined, controller.signal);
    await expect(api.status(LOGIN)).rejects.toMatchObject({ kind: "network" });
  });
});

describe("AdguardhomeApi status codes", () => {
  it.each([199, 300])("fails on HTTP %i and releases the unread body", async (status) => {
    const answer = unreadBody(res(status, STATS));
    expect(await failureOf(() => answer.response)).toMatchObject({ kind: "server", status });
    expect(answer.released()).toBe(1);
  });

  it("asks for JSON and lacks no section before the first answer", async () => {
    const { api, requests } = setup();
    expect(api.missing).toEqual([]);
    await api.status(null);
    for (const { init } of requests) expect(init.headers?.["Accept"]).toBe("application/json");
  });
});
