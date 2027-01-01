import { describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { PiholeApi, PiholeApiError, closePiholeSession } from "./api";

const PASSWORD = "p4ssw0rd-secret";
const SID = "vFA+EP4MQ5JJvJg+3Q2Jnw=";
const ORIGIN = "http://192.168.1.53";

const ANSWERS: Record<string, unknown> = {
  "/stats/summary": {
    queries: { total: 100, blocked: 25, percent_blocked: 25, unique_domains: 10, cached: 30, frequency: 1.5 },
    clients: { active: 3 },
    gravity: { domains_being_blocked: 1000, last_update: 1_700_000_000 },
  },
  "/history": { history: [{ timestamp: 1, total: 2, blocked: 1 }] },
  "/stats/top_domains?blocked=true&count=10": { domains: [{ domain: "ads.example", count: 5 }] },
  "/stats/top_domains?blocked=false&count=10": { domains: [{ domain: "ok.example", count: 9 }] },
  "/stats/top_clients?count=10": { clients: [{ ip: "192.168.1.110", name: "mac.lan", count: 7 }] },
  "/stats/upstreams": { upstreams: [{ port: 53, count: 4, statistics: { response: 0.01 } }] },
  "/dns/blocking": { blocking: "enabled", timer: null },
};
const LOGIN_OK = { session: { valid: true, sid: SID, validity: 1800 } };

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

/**
 * Give an answer a body that tells when it is thrown away unread.
 * @param answer the answer
 * @returns the answer and the call that ends its body
 */
function withBody(answer: FetchResponse) {
  const cancel = vi.fn(() => Promise.resolve());
  const getReader = () => ({ read: () => Promise.resolve({ done: true }), cancel });
  return { response: { ...answer, body: { getReader } } satisfies FetchResponse, cancel };
}

type Handler = (url: string, init: FetchInit) => FetchResponse | Error;

/**
 * A server that answers the login and every section; a handler may override single requests.
 * @param override answers a request itself, or returns undefined to use the default answer
 * @returns the default handler
 */
function server(
  override: (url: string, init: FetchInit) => FetchResponse | Error | undefined = () => undefined,
): Handler {
  return (url, init) => {
    const overridden = override(url, init);
    if (overridden !== undefined) return overridden;
    const path = url.slice(ORIGIN.length);
    if (path === "/api/auth") return res(200, LOGIN_OK);
    const answer = ANSWERS[path.replace(/^\/api/, "")];
    return answer === undefined ? res(404, {}) : res(200, answer);
  };
}

function setup(handler: Handler, sid: string | null = null, signal = new AbortController().signal) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    const result = handler(url, init);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { api: new PiholeApi(fetchFn, ORIGIN, PASSWORD, signal, sid), requests, fetchFn };
}

async function failureOf(promise: Promise<unknown>): Promise<PiholeApiError> {
  try {
    await promise;
  } catch (error) {
    return error as PiholeApiError;
  }
  throw new Error("expected a failure");
}

const kindOf = async (handler: Handler) => (await failureOf(setup(handler).api.status())).kind;
// A server whose summary is the given answer.
const summaryAnswers = (answer: FetchResponse): Handler =>
  server((url) => (url.endsWith("/stats/summary") ? answer : undefined));
// A network function that honours the abort signal.
const abortAware: FetchLike = (_url, init) =>
  init.signal.aborted ? Promise.reject(new Error("aborted")) : Promise.resolve(res(200, LOGIN_OK));
const isLogin = (url: string): boolean => url.endsWith("/api/auth");

describe("PiholeApi.status", () => {
  it("logs in once, then reads the seven sections with the session id", async () => {
    const { api, requests } = setup(server());
    const data = await api.status();
    expect(data.summary.queries.total).toBe(100);
    expect(data.topBlocked?.domains[0]?.domain).toBe("ads.example");
    expect(data.topPermitted?.domains[0]?.domain).toBe("ok.example");
    expect(data.topClients?.clients[0]?.name).toBe("mac.lan");
    expect(data.upstreams?.upstreams).toHaveLength(1);
    expect(data.blocking?.blocking).toBe("enabled");
    expect(data.history?.history).toHaveLength(1);
    expect(api.sid).toBe(SID);

    expect(requests).toHaveLength(8);
    const login = requests[0]!;
    expect(login.url).toBe(`${ORIGIN}/api/auth`);
    expect(login.init.method).toBe("POST");
    expect(JSON.parse(login.init.body ?? "")).toEqual({ password: PASSWORD });
    expect(login.init.headers?.["X-FTL-SID"]).toBeUndefined();
    for (const { url, init } of requests.slice(1)) {
      expect(url.startsWith(`${ORIGIN}/api/`)).toBe(true);
      expect(init.method).toBeUndefined();
      expect(init.headers?.["X-FTL-SID"]).toBe(SID);
      expect(init.body).toBeUndefined();
      expect(init.headers?.["Authorization"]).toBeUndefined();
    }
    for (const { init } of requests) expect(init.redirect).toBe("error");
  });

  it("asks for the top lists with a count and the right blocked flag", async () => {
    const { api, requests } = setup(server());
    await api.status();
    const urls = requests.map((request) => request.url.slice(ORIGIN.length)).toSorted();
    expect(urls).toEqual(
      [
        "/api/auth",
        "/api/dns/blocking",
        "/api/history",
        "/api/stats/summary",
        "/api/stats/top_clients?count=10",
        "/api/stats/top_domains?blocked=false&count=10",
        "/api/stats/top_domains?blocked=true&count=10",
        "/api/stats/upstreams",
      ].toSorted(),
    );
  });

  it("reuses a given session without logging in", async () => {
    const { api, requests } = setup(server(), SID);
    await api.status();
    expect(requests.some((request) => isLogin(request.url))).toBe(false);
    expect(requests).toHaveLength(7);
    expect(api.sid).toBe(SID);
  });

  it("logs in again once when the session was dropped", async () => {
    let rejected = 0;
    const handler = server((url, init) => {
      if (!isLogin(url) && init.headers?.["X-FTL-SID"] === "old-session") {
        rejected++;
        return res(401, { error: { key: "unauthorized" } });
      }
      return undefined;
    });
    const { api, requests } = setup(handler, "old-session");
    const data = await api.status();
    expect(data.summary.queries.total).toBe(100);
    expect(rejected).toBeGreaterThan(0);
    expect(requests.filter((request) => isLogin(request.url))).toHaveLength(1);
    expect(api.sid).toBe(SID);
  });

  it("does not log in a second time when a fresh session is refused", async () => {
    const handler = server((url) => (isLogin(url) ? undefined : res(401, {})));
    const { api, requests } = setup(handler);
    expect((await failureOf(api.status())).kind).toBe("auth");
    expect(requests.filter((request) => isLogin(request.url))).toHaveLength(1);
  });

  it("passes on a failure that is not about the session while reusing one", async () => {
    const handler = server((url) => (url.endsWith("/stats/summary") ? res(500, {}) : undefined));
    const { api, requests } = setup(handler, SID);
    expect((await failureOf(api.status())).kind).toBe("server");
    expect(requests.some((request) => isLogin(request.url))).toBe(false);
  });

  it("turns a section that fails into null but keeps the others", async () => {
    const handler = server((url) => {
      if (url.endsWith("/history")) return res(500, {});
      if (url.endsWith("/stats/upstreams")) return new Error("reset");
      if (url.endsWith("/dns/blocking")) return res(200, { nope: true }, { raw: "not json" });
      if (url.includes("blocked=true")) return res(200, { domains: "wrong" });
      return undefined;
    });
    const data = await setup(handler).api.status();
    expect(data.history).toBeNull();
    expect(data.upstreams).toBeNull();
    expect(data.blocking).toBeNull();
    expect(data.topBlocked).toBeNull();
    expect(data.summary.queries.total).toBe(100);
    expect(data.topPermitted).not.toBeNull();
  });

  it("fails when the session is refused on an optional section too", async () => {
    const handler = server((url) => (url.endsWith("/history") ? res(403, {}) : undefined));
    expect(await kindOf(handler)).toBe("auth");
  });

  describe("failures of the login", () => {
    it.each([
      [401, { session: { valid: false, sid: null, message: "password incorrect" } }, "auth"],
      [200, { session: { valid: true, sid: null } }, "auth"],
      [200, { session: { valid: false, sid: SID } }, "auth"],
      [400, { error: { key: "bad_request", message: "No 2FA token" } }, "auth"],
      [429, { error: { key: "too_many_requests" } }, "rate"],
      [500, {}, "server"],
      [404, {}, "server"],
      [200, { something: "else" }, "shape"],
      [401, { error: { key: "unauthorized" } }, "shape"],
    ] as const)("%s %j is %s", async (status, body, kind) => {
      const handler = server((url) => (isLogin(url) ? res(status, body) : undefined));
      expect(await kindOf(handler)).toBe(kind);
    });

    it("is a network failure when the request throws or the body breaks", async () => {
      expect(await kindOf(server((url) => (isLogin(url) ? new Error("ECONNREFUSED") : undefined)))).toBe(
        "network",
      );
      expect(
        await kindOf(
          server((url) => (isLogin(url) ? res(200, undefined, { readError: new Error("x") }) : undefined)),
        ),
      ).toBe("network");
    });

    it("is a shape failure for a body that is not JSON or too big", async () => {
      expect(
        await kindOf(server((url) => (isLogin(url) ? res(200, undefined, { raw: "<html>" }) : undefined))),
      ).toBe("shape");
      const big = { "content-length": String(2 * 1024 * 1024) };
      expect(
        await kindOf(server((url) => (isLogin(url) ? res(200, LOGIN_OK, { headers: big }) : undefined))),
      ).toBe("shape");
    });

    it("keeps no session after a failed login", async () => {
      const { api } = setup(
        server((url) => (isLogin(url) ? res(401, { session: { valid: false } }) : undefined)),
      );
      await failureOf(api.status());
      expect(api.sid).toBeNull();
    });
  });

  describe("failures of the summary", () => {
    it.each([
      [401, "auth"],
      [403, "auth"],
      [429, "rate"],
      [500, "server"],
      [503, "server"],
    ] as const)("HTTP %s is %s", async (status, kind) => {
      expect(
        await kindOf(server((url) => (url.endsWith("/stats/summary") ? res(status, {}) : undefined))),
      ).toBe(kind);
    });

    it("is a network failure when the request throws", async () => {
      expect(
        await kindOf(server((url) => (url.endsWith("/stats/summary") ? new Error("down") : undefined))),
      ).toBe("network");
    });

    it("is a shape failure for a wrong, broken or oversized answer", async () => {
      const summary = summaryAnswers;
      expect(await kindOf(summary(res(200, { queries: {} })))).toBe("shape");
      expect(await kindOf(summary(res(200, undefined, { raw: "nope" })))).toBe("shape");
      expect(
        await kindOf(
          summary(res(200, ANSWERS["/stats/summary"], { headers: { "content-length": "9999999" } })),
        ),
      ).toBe("shape");
    });
  });

  it("never puts the password or the session id into an error", async () => {
    const error = await failureOf(
      setup(
        server((url) => (isLogin(url) ? res(401, { session: { valid: false } }) : undefined)),
      ).api.status(),
    );
    expect(error).toBeInstanceOf(PiholeApiError);
    expect(error.message).not.toContain(PASSWORD);
    expect(error.message).not.toContain(SID);
    expect(error.message).not.toContain("192.168");
  });

  it("passes the stop signal on to the requests, so a stop ends them", async () => {
    const controller = new AbortController();
    controller.abort();
    const api = new PiholeApi(abortAware, ORIGIN, PASSWORD, controller.signal, null);
    expect((await failureOf(api.status())).kind).toBe("network");
    const reusing = new PiholeApi(abortAware, ORIGIN, PASSWORD, controller.signal, SID);
    expect((await failureOf(reusing.status())).kind).toBe("network");
  });
});

describe("the answer to a login", () => {
  it.each([
    [400, true],
    [503, true],
    // Its text says what was wrong.
    [401, false],
  ])("with HTTP %i is thrown away unread: %s", async (status, isUnread) => {
    const { response, cancel } = withBody(res(status, { session: { valid: false, sid: null } }));
    await failureOf(setup(() => response).api.status());
    expect(cancel).toHaveBeenCalledTimes(isUnread ? 1 : 0);
  });
});

describe("closePiholeSession", () => {
  it("sends a DELETE with the session id", async () => {
    const { requests, fetchFn } = setup(() => res(204));
    await closePiholeSession(fetchFn, ORIGIN, SID);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(`${ORIGIN}/api/auth`);
    expect(requests[0]!.init.method).toBe("DELETE");
    expect(requests[0]!.init.headers?.["X-FTL-SID"]).toBe(SID);
    expect(requests[0]!.init.redirect).toBe("error");
  });

  it("releases the connection when the answer has a body", async () => {
    const { response, cancel } = withBody(res(204));
    await closePiholeSession(() => Promise.resolve(response), ORIGIN, SID);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("never throws", async () => {
    await expect(
      closePiholeSession(() => Promise.reject(new Error("down")), ORIGIN, SID),
    ).resolves.toBeUndefined();
  });
});

describe("survivors of the mutation run", () => {
  it("names itself and the kind and status of a failure in the error", () => {
    const withStatus = new PiholeApiError("server", 503);
    expect(withStatus.name).toBe("PiholeApiError");
    expect(withStatus.message).toContain("server");
    expect(withStatus.message).toContain("503");
    const withoutStatus = new PiholeApiError("network", 0);
    expect(withoutStatus.message).toContain("(network)");
    expect(withoutStatus.message).toContain("network");
    expect(withoutStatus.message.length).toBeGreaterThan(0);
  });

  it("asks for JSON in every request it sends and says so when it posts the password", async () => {
    const { api, requests } = setup(server());
    await api.status();
    for (const { init } of requests) {
      expect(init.headers?.["Accept"]).toBe("application/json");
      expect(init.headers?.["User-Agent"]).toBeTruthy();
    }
    expect(requests[0]!.init.headers?.["Content-Type"]).toBe("application/json");
    const close = setup(() => res(204));
    await closePiholeSession(close.fetchFn, ORIGIN, SID);
    expect(close.requests[0]!.init.headers?.["Accept"]).toBe("application/json");
  });

  it("reports a successful answer that is not JSON with the status it came with", async () => {
    const handler = summaryAnswers(res(204, undefined, { raw: "" }));
    const error = await failureOf(setup(handler).api.status());
    expect(error.kind).toBe("shape");
    expect(error.status).toBe(204);
  });

  it.each([100, 199, 300, 301])("treats HTTP %s as a failure, not as an answer", async (status) => {
    const handler = summaryAnswers(res(status, ANSWERS["/stats/summary"]));
    const error = await failureOf(setup(handler).api.status());
    expect(error.kind).toBe("server");
    expect(error.status).toBe(status);
  });

  it("accepts the whole 2xx range as an answer", async () => {
    for (const status of [200, 299]) {
      const handler = summaryAnswers(res(status, ANSWERS["/stats/summary"]));
      expect((await setup(handler).api.status()).summary.queries.total).toBe(100);
    }
  });
});

describe("PiholeApi.missing", () => {
  it("names the sections that failed in a fixed order, and none after a complete answer", async () => {
    let broken = true;
    const { api } = setup(
      server((url) => {
        if (!broken) return undefined;
        if (url.endsWith("/stats/upstreams")) return res(200, []);
        return url.endsWith("/history") ? res(500, {}) : undefined;
      }),
    );
    await api.status();
    expect(api.missing).toEqual([
      { name: "history", kind: "server", report: "server 500" },
      { name: "upstreams", kind: "shape", report: "shape 200 at top (invalid_type)" },
    ]);
    broken = false;
    await api.status();
    expect(api.missing).toEqual([]);
  });

  it("names each section by itself, in the same order whichever answer comes first", async () => {
    const slow = res(200, []);
    const read = slow.arrayBuffer;
    slow.arrayBuffer = () => new Promise((resolve) => setImmediate(() => resolve(read())));
    const { api } = setup(
      server((url) => {
        if (url.endsWith("/dns/blocking")) return slow;
        return url.includes("/stats/top_") ? res(500, {}) : undefined;
      }),
    );
    await api.status();
    expect(api.missing.map((section) => section.name)).toEqual([
      "blocking",
      "topBlocked",
      "topClients",
      "topPermitted",
    ]);
  });

  it("passes a bug on instead of leaving a gap", async () => {
    const broken = res(200, {});
    Object.defineProperty(broken, "status", {
      get: () => {
        throw new TypeError("bug");
      },
    });
    const { api } = setup(server((url) => (url.endsWith("/history") ? broken : undefined)));
    await expect(api.status()).rejects.toThrow(TypeError);
  });
});

describe("a login answer with a real body stream", () => {
  it("is read, not thrown away, when it succeeds", async () => {
    const handler = server((url) =>
      url.endsWith("/api/auth") ? new Response(JSON.stringify(LOGIN_OK), { status: 200 }) : undefined,
    );
    await expect(setup(handler).api.status()).resolves.toBeDefined();
  });
});
