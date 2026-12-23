import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PiholeCardSchema } from "../model";
import type { PiholeCard, StatusCard } from "../model";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import {
  POLL_INTERVAL_MS,
  PiholeService,
  RATE_RETRY_BASE_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
} from "./service";

const PASSWORD = "p4ssw0rd-secret";
const ORIGIN = "http://192.168.1.53";

function json(status: number, body?: unknown): FetchResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body ?? {})).buffer as ArrayBuffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(bytes),
  };
}

const summary = (total: number) => ({
  queries: { total, blocked: 1, percent_blocked: 1, unique_domains: 1, cached: 0, frequency: 0 },
});

interface World {
  total: number;
  /** Fails every request (login included). */
  failWith: (() => FetchResponse | Error) | null;
  /** Fails only the summary request. */
  failSummary: (() => FetchResponse | Error) | null;
  /** The server refuses every request, whatever the session. */
  forgetSessions: boolean;
  /** The server accepts the password. */
  passwordOk: boolean;
  hold: Promise<void> | null;
}

function asResult(result: FetchResponse | Error): Promise<FetchResponse> {
  return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function setup(options: { password?: string | null; passwordGate?: Promise<void> } = {}) {
  const world: World = {
    total: 40,
    failWith: null,
    failSummary: null,
    forgetSessions: false,
    passwordOk: true,
    hold: null,
  };
  const cards: PiholeCard[] = [];
  const warnings: string[] = [];
  const requests: { url: string; init: FetchInit }[] = [];
  let stored = options.password === undefined ? PASSWORD : options.password;
  let clock = 1_000_000;
  let sessions = 0;
  let current = "";

  const fetchFn: FetchLike = async (url, init) => {
    requests.push({ url, init });
    const target = new URL(url);
    const path = target.pathname + target.search;
    const isLogin = path === "/api/auth" && init.method === "POST";
    // A held request still honours the abort signal, like the real network stack.
    if (world.hold && !isLogin) {
      await world.hold;
      if (init.signal.aborted) throw new Error("aborted");
    }
    if (world.failWith) return asResult(world.failWith());
    if (path === "/api/auth") {
      if (init.method === "DELETE") return json(204);
      if (!world.passwordOk) return json(401, { session: { valid: false, sid: null } });
      sessions += 1;
      current = `sid-${sessions}`;
      return json(200, { session: { valid: true, sid: current } });
    }
    if (world.forgetSessions || init.headers?.["X-FTL-SID"] !== current) return json(401, {});
    if (path === "/api/stats/summary") {
      if (world.failSummary) return asResult(world.failSummary());
      return json(200, summary(world.total));
    }
    // The optional sections are not needed for these tests: they fail and become null.
    return json(500, {});
  };
  const service = new PiholeService({
    loadPassword: async () => {
      if (options.passwordGate) await options.passwordGate;
      return stored;
    },
    fetchFn,
    onCard: (card) => cards.push(PiholeCardSchema.parse(card)),
    log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    now: () => clock,
  });
  return {
    service,
    world,
    cards,
    warnings,
    requests,
    summaries: () => requests.filter((request) => request.url.endsWith("/stats/summary")).length,
    logins: () => requests.filter((r) => r.url.endsWith("/api/auth") && r.init.method === "POST").length,
    logouts: () => requests.filter((r) => r.init.method === "DELETE"),
    // The server forgets the session it handed out; the next login gets a new one.
    expireSession: () => {
      current = "";
    },
    setPassword: (password: string | null) => {
      stored = password;
    },
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

const status = (card: PiholeCard | undefined): StatusCard => {
  if (card?.kind !== "status") throw new Error(`expected a status card, got ${JSON.stringify(card)}`);
  return card;
};

// Let queued promise continuations run (several awaits deep).
const settleAll = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("PiholeService polling", () => {
  it("publishes the first card right away and polls every thirty seconds", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.summaries()).toBe(1);
    expect(status(s.cards[0]).total).toBe(40);
    expect(status(s.cards[0]).stale).toBe(false);

    s.world.total = 55;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.summaries()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.summaries()).toBe(2);
    expect(status(s.cards[1]).total).toBe(55);
    s.service.stop();
  });

  it("logs in once and sends the same session on every later refresh", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.summaries()).toBe(3);
    expect(s.logins()).toBe(1);
    const sent = s.requests
      .filter((r) => r.url.endsWith("/stats/summary"))
      .map((r) => r.init.headers?.["X-FTL-SID"]);
    expect(sent).toEqual(["sid-1", "sid-1", "sid-1"]);
    s.service.stop();
  });

  it("does not publish an unchanged card again", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.summaries()).toBe(4);
    expect(s.cards).toHaveLength(1);
    s.service.stop();
  });

  it("logs in again without a message when the server dropped the session", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    s.expireSession();
    s.world.total = 41;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.logins()).toBe(2);
    expect(s.cards).toHaveLength(2);
    expect(status(s.cards[1])).toMatchObject({ total: 41, stale: false });
    const last = s.requests.findLast((r) => r.url.endsWith("/stats/summary"));
    expect(last?.init.headers?.["X-FTL-SID"]).toBe("sid-2");
    s.service.stop();
  });

  it("closes its session when it is stopped, and only then", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.logouts()).toHaveLength(0);
    s.service.stop();
    await settleAll();
    expect(s.logouts()).toHaveLength(1);
    expect(s.logouts()[0]!.url).toBe(`${ORIGIN}/api/auth`);
    expect(s.logouts()[0]!.init.headers?.["X-FTL-SID"]).toBe("sid-1");
    s.service.stop();
    expect(s.logouts()).toHaveLength(1);
  });

  it("resolves its stop only once the logout went out (the app waits for it before quitting)", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    await s.service.stop();
    expect(s.logouts()).toHaveLength(1);
  });

  it("opens a new session for a new run", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    s.service.stop();
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.logins()).toBe(2);
    expect(s.summaries()).toBe(2);
    s.service.stop();
  });

  it("closes a session that was opened while stop() ran", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settleAll();
    // The login is held; stop() cannot know a session yet.
    s.service.stop();
    expect(s.logouts()).toHaveLength(0);
    s.world.hold = null;
    gate.release();
    await settleAll();
    expect(s.cards).toHaveLength(0);
    expect(s.logouts()).toHaveLength(1);
    expect(s.logouts()[0]!.init.headers?.["X-FTL-SID"]).toBe("sid-1");
  });

  it("stop() cancels the timer and ignores a response still in flight", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settleAll();
    s.service.stop();
    gate.release();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.cards).toHaveLength(0);
    // The request that was in flight is the only one: nothing was scheduled after it.
    expect(s.summaries()).toBe(1);
  });

  it("drops an answer that arrives after stop() although the network function ignored the abort", async () => {
    const gate = deferred();
    const cards: PiholeCard[] = [];
    const service = new PiholeService({
      loadPassword: () => Promise.resolve(PASSWORD),
      fetchFn: async (url, init) => {
        if (url.endsWith("/api/auth") && init.method === "POST") {
          return json(200, { session: { valid: true, sid: "late" } });
        }
        await gate.promise;
        return url.endsWith("/stats/summary") ? json(200, summary(7)) : json(500);
      },
      onCard: (card) => cards.push(PiholeCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settleAll();
    service.stop();
    gate.release();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(cards).toHaveLength(0);
  });

  it("aborts the in-flight request on stop()", async () => {
    let signal: AbortSignal | undefined;
    const gate = deferred();
    const service = new PiholeService({
      loadPassword: () => Promise.resolve(PASSWORD),
      fetchFn: async (_url, init) => {
        signal ??= init.signal;
        await gate.promise;
        return json(200, { session: { valid: true, sid: "x" } });
      },
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settleAll();
    expect(signal?.aborted).toBe(false);
    service.stop();
    expect(signal?.aborted).toBe(true);
    gate.release();
    await settleAll();
  });

  it("stop() without a run and a restart are harmless, and the origin of the latest start is used", async () => {
    const s = setup();
    s.service.stop();
    s.service.start("http://one");
    s.service.start("http://two");
    await settleAll();
    expect(s.requests.length).toBeGreaterThan(0);
    expect(s.requests.every((request) => request.url.startsWith("http://two/"))).toBe(true);
    expect(s.logins()).toBe(1);
    s.service.stop();
  });

  it("works with the real clock when none is injected", async () => {
    const cards: PiholeCard[] = [];
    const service = new PiholeService({
      loadPassword: () => Promise.resolve(PASSWORD),
      fetchFn: (url) =>
        Promise.resolve(
          url.endsWith("/api/auth")
            ? json(200, { session: { valid: true, sid: "x" } })
            : url.endsWith("/stats/summary")
              ? json(200, summary(1))
              : json(500),
        ),
      onCard: (card) => cards.push(PiholeCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settleAll();
    expect(cards).toHaveLength(1);
    service.stop();
  });

  it("drops the result when stopped while the password is loading", async () => {
    const gate = deferred();
    const s = setup({ passwordGate: gate.promise });
    s.service.start(ORIGIN);
    await settleAll();
    s.service.stop();
    gate.release();
    await settleAll();
    expect(s.requests).toHaveLength(0);
    expect(s.cards).toHaveLength(0);
  });
});

describe("PiholeService without a usable password", () => {
  it("asks for a password and does not hit the network", async () => {
    const s = setup({ password: null });
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.requests).toHaveLength(0);
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "no-credential" });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(s.requests).toHaveLength(0);
    s.service.stop();
  });

  it("treats an empty password like no password and picks up a saved one on the next refresh", async () => {
    const s = setup({ password: "" });
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.cards[0]).toMatchObject({ reason: "no-credential" });
    s.setPassword(PASSWORD);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("stops polling after a rejected password until start() is called again", async () => {
    const s = setup();
    s.world.passwordOk = false;
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "unauthorized" });
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 5);
    expect(s.logins()).toBe(1);
    // A resume must not restart it either.
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS * 2);
    expect(s.logins()).toBe(1);
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("auth 401");

    s.world.passwordOk = true;
    s.service.start(ORIGIN);
    await settleAll();
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("replaces the numbers by the password message when the password is changed later", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    // The password was changed on the Pi-hole: the session ends and the login is refused.
    s.world.forgetSessions = true;
    s.world.passwordOk = false;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]).toMatchObject({ kind: "message", reason: "unauthorized" });
    const before = s.requests.length;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);
    expect(s.requests.length).toBe(before);
  });
});

describe("PiholeService failures", () => {
  it("shows a message when the very first request fails, then retries with doubling backoff up to the cap", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "offline" });
    const logins = () => s.requests.length;

    // 10 s, 20 s, 40 s, 80 s, 160 s, then 300 s (cap).
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(logins()).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2 - 1);
    expect(logins()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(logins()).toBe(3);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * (4 + 8 + 16));
    expect(logins()).toBe(6);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS - 1);
    expect(logins()).toBe(6);
    await vi.advanceTimersByTimeAsync(1);
    expect(logins()).toBe(7);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(logins()).toBe(8);
    // The same failure kind is logged once, not on every retry; the unchanged card is not republished.
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("network");
    expect(s.cards).toHaveLength(1);

    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("keeps the session that a refresh opened even when the refresh failed afterwards", async () => {
    const s = setup();
    s.world.failSummary = () => json(500);
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.logins()).toBe(1);
    s.world.failSummary = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.logins()).toBe(1);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("keeps the last numbers silently and marks them outdated after the configured number of failures", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    s.world.failSummary = () => json(500);
    let waited = POLL_INTERVAL_MS;
    await vi.advanceTimersByTimeAsync(waited);
    for (let failure = 1; failure < STALE_AFTER_FAILURES - 1; failure++) {
      waited = RETRY_BASE_MS * 2 ** (failure - 1);
      await vi.advanceTimersByTimeAsync(waited);
    }
    expect(s.cards).toHaveLength(1);
    expect(status(s.cards[0]).stale).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2 ** (STALE_AFTER_FAILURES - 2));
    expect(s.cards).toHaveLength(2);
    expect(status(s.cards[1])).toMatchObject({ stale: true, total: 40 });

    // Further failures do not republish the same stale card.
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 3);
    expect(s.cards).toHaveLength(2);

    s.world.failSummary = null;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("maps server, shape and rate failures to their message reasons", async () => {
    const server = setup();
    server.world.failWith = () => json(503);
    server.service.start(ORIGIN);
    await settleAll();
    expect(server.cards[0]).toMatchObject({ kind: "message", reason: "unresponsive" });
    expect(server.warnings[0]).toContain("server 503");
    server.service.stop();

    const shape = setup();
    shape.world.failWith = () => json(200, { hello: "world" });
    shape.service.start(ORIGIN);
    await settleAll();
    expect(shape.cards[0]).toMatchObject({ kind: "message", reason: "internal" });
    expect(shape.warnings[0]).toContain("shape 200");
    shape.service.stop();

    const rate = setup();
    rate.world.failWith = () => json(429, { error: { key: "too_many_requests" } });
    rate.service.start(ORIGIN);
    await settleAll();
    expect(rate.cards[0]).toMatchObject({ kind: "message", reason: "rate-limited" });
    expect(rate.warnings[0]).toContain("rate 429");
    rate.service.stop();
  });

  it("waits longer before it asks again when Pi-hole limits the logins", async () => {
    const s = setup();
    s.world.failWith = () => json(429);
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(RATE_RETRY_BASE_MS - 1);
    expect(s.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(RATE_RETRY_BASE_MS * 2);
    expect(s.requests).toHaveLength(3);
    s.service.stop();
  });

  it("logs an unexpected (non-API) error as an internal failure, distinct from a bad response", async () => {
    const cards: PiholeCard[] = [];
    const warnings: string[] = [];
    const service = new PiholeService({
      loadPassword: () => Promise.reject(new Error("disk")),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: (card) => cards.push(PiholeCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ORIGIN);
    await settleAll();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("internal");
    expect(warnings[0]).toContain("disk");
    expect(cards[0]).toMatchObject({ kind: "message", reason: "internal" });
    service.stop();
  });

  it("reports only the type of a non-Error rejection (nothing that could carry secrets)", async () => {
    const warnings: string[] = [];
    const service = new PiholeService({
      loadPassword: () => Promise.reject("secret-looking text"),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ORIGIN);
    await settleAll();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("string");
    expect(warnings[0]).not.toContain("secret-looking text");
    service.stop();
  });

  it("truncates a very long internal error message in the log", async () => {
    const warnings: string[] = [];
    const service = new PiholeService({
      loadPassword: () => Promise.reject(new Error("x".repeat(5000))),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ORIGIN);
    await settleAll();
    expect(warnings[0]!.length).toBeLessThan(400);
    service.stop();
  });

  it("reports the same failure again after a success in between", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.warnings).toHaveLength(1);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    // The answer in between lacked its optional sections, which is a line of its own.
    expect(s.warnings.filter((line) => line.includes("request failed"))).toHaveLength(2);
    s.service.stop();
  });

  it("starts the waits and the count of failures over after a success", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    const before = s.summaries();
    // One failure alone does not make the numbers old, and the next try comes after the first wait again.
    expect(status(s.cards.at(-1)).stale).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(s.summaries()).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.summaries()).toBe(before + 1);
    s.service.stop();
  });

  it("restarts the backoff small when the failure kind changes", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS + RETRY_BASE_MS * 2 + RETRY_BASE_MS * 4);
    expect(s.requests).toHaveLength(4);
    s.world.failWith = () => json(500);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 8);
    expect(s.requests).toHaveLength(5);
    // The first server failure waits the base delay again.
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.requests).toHaveLength(6);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("ignores a failure that arrives after stop()", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.world.failSummary = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    s.service.stop();
    gate.release();
    await settleAll();
    expect(s.cards).toHaveLength(0);
    expect(s.warnings).toHaveLength(0);
  });

  it("never puts the password, the session id or the address into cards or logs", async () => {
    const s = setup();
    s.world.failWith = () => new Error(`${PASSWORD} ${ORIGIN} sid-1`);
    s.service.start(ORIGIN);
    await settleAll();
    s.service.stop();
    const texts = JSON.stringify([s.cards, s.warnings]);
    expect(texts).not.toContain(PASSWORD);
    expect(texts).not.toContain("192.168");
    expect(texts).not.toContain("sid-1");
  });
});

describe("PiholeService.refreshSoon", () => {
  it("does nothing without a run or while a request is in flight", async () => {
    const s = setup();
    s.service.refreshSoon();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settleAll();
    s.service.refreshSoon();
    s.world.hold = null;
    gate.release();
    await settleAll();
    expect(s.summaries()).toBe(1);
    s.service.stop();
  });

  it("refreshes after five seconds, ahead of the normal poll", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS - 1);
    expect(s.summaries()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.summaries()).toBe(2);
    s.service.stop();
  });

  it("does not cut a running failure backoff short", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    // Two failures in: the next retry is due 20 s after the second request.
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.requests).toHaveLength(2);
    // Ten seconds of that backoff have passed when the system resumes: ten remain.
    s.advanceClock(RETRY_BASE_MS);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(s.requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests).toHaveLength(3);
    s.service.stop();
  });

  it("refreshes soon once the backoff has expired", async () => {
    const s = setup();
    s.world.failWith = () => json(500);
    s.service.start(ORIGIN);
    await settleAll();
    s.advanceClock(10 * 60_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests).toHaveLength(2);
    s.service.stop();
  });

  it("keeps a backoff at its planned length when the system clock was set back before the resume", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.requests).toHaveLength(1);
    s.advanceClock(-60 * 60_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(s.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests).toHaveLength(2);
    s.service.stop();
  });
});

describe("survivors of the mutation run", () => {
  it("closes the session of the earlier run and aborts its request when it is started again", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.logouts()).toHaveLength(0);
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.logouts()).toHaveLength(1);
    expect(s.logouts()[0]!.init.headers?.["X-FTL-SID"]).toBe("sid-1");
    s.service.stop();
  });

  it("stop() removes the pending poll, so nothing runs for the stopped run any more", async () => {
    const loadPassword = vi.fn(() => Promise.resolve(PASSWORD));
    const service = new PiholeService({
      loadPassword,
      fetchFn: (url) =>
        Promise.resolve(
          url.endsWith("/api/auth")
            ? json(200, { session: { valid: true, sid: "x" } })
            : url.endsWith("/stats/summary")
              ? json(200, summary(1))
              : json(500),
        ),
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settleAll();
    expect(loadPassword).toHaveBeenCalledTimes(1);
    service.stop();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(loadPassword).toHaveBeenCalledTimes(1);
  });

  it("replaces the pending poll when it refreshes soon, so the old one cannot run as well", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.summaries()).toBe(2);
    // The old poll would be due POLL_INTERVAL_MS after the start; the new one is that long after the refresh.
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - RESUME_DELAY_MS);
    expect(s.summaries()).toBe(2);
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.summaries()).toBe(3);
    s.service.stop();
  });

  it("does not start a second cycle for a resume while a request is in flight", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.summaries()).toBe(1);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS * 2);
    expect(s.summaries()).toBe(1);
    s.world.hold = null;
    gate.release();
    await settleAll();
    s.service.stop();
  });

  it("does not close the same session twice when stop() ran during a refresh that reused it", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    const gate = deferred();
    s.world.hold = gate.promise;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    s.service.stop();
    expect(s.logouts()).toHaveLength(1);
    s.world.hold = null;
    gate.release();
    await settleAll();
    expect(s.logouts()).toHaveLength(1);
  });

  it("sends no logout when stop() ran during a login that then failed", async () => {
    const gate = deferred();
    const methods: (string | undefined)[] = [];
    const service = new PiholeService({
      loadPassword: () => Promise.resolve(PASSWORD),
      fetchFn: async (_url, init) => {
        methods.push(init.method);
        await gate.promise;
        return json(500);
      },
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settleAll();
    service.stop();
    gate.release();
    await settleAll();
    expect(methods).toEqual(["POST"]);
  });

  it("logs the kind and the cause of a failure of the Pi-hole API", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.warnings[0]).toContain("(network Error)");
    s.service.stop();
  });

  it("gives every message card a title and a text", async () => {
    const cards: PiholeCard[] = [];
    const worlds: ((s: ReturnType<typeof setup>) => void)[] = [
      (s) => s.setPassword(null),
      (s) => {
        s.world.passwordOk = false;
      },
      (s) => {
        s.world.failWith = () => new Error("offline");
      },
      (s) => {
        s.world.failWith = () => json(429);
      },
      (s) => {
        s.world.failWith = () => json(200, { hello: "world" });
      },
      (s) => {
        s.world.failWith = () => json(503);
      },
    ];
    for (const prepare of worlds) {
      const s = setup();
      prepare(s);
      s.service.start(ORIGIN);
      await settleAll();
      s.service.stop();
      cards.push(...s.cards);
    }
    expect(new Set(cards.map((card) => (card.kind === "message" ? card.reason : ""))).size).toBe(6);
    for (const card of cards) {
      if (card.kind !== "message") throw new Error("expected a message card");
      expect(card.title.trim()).not.toBe("");
      expect(card.detail.trim()).not.toBe("");
    }
  });
});

describe("PiholeService: what the log tells over several runs", () => {
  it("reports an outage once over several starts, and anew for another server or secret", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    const start = async (origin: string): Promise<void> => {
      s.service.start(origin);
      await settleAll();
    };
    await start(ORIGIN);
    await start(ORIGIN);
    expect(s.warnings).toHaveLength(1);
    await start("http://other.local");
    expect(s.warnings).toHaveLength(2);
    s.service.secretChanged();
    await start("http://other.local");
    expect(s.warnings).toHaveLength(3);
    void s.service.stop();
  });

  it("reports the missing parts of the answer once over several starts, and anew for another secret", async () => {
    const s = setup();
    const start = async (): Promise<void> => {
      s.service.start(ORIGIN);
      await settleAll();
    };
    await start();
    await start();
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("history");
    s.service.secretChanged();
    await start();
    expect(s.warnings).toHaveLength(2);
    void s.service.stop();
  });

  it("tells a certificate that is not trusted from a server that is off", async () => {
    const s = setup();
    s.world.failWith = () => new Error("net::ERR_CERT_AUTHORITY_INVALID");
    s.service.start(ORIGIN);
    await settleAll();
    s.world.failWith = () => new Error("net::ERR_CONNECTION_REFUSED");
    s.service.start("http://other.local");
    await settleAll();
    void s.service.stop();
    expect(s.cards).toHaveLength(2);
    expect(s.cards).toEqual([
      expect.objectContaining({ kind: "message", reason: "offline" }),
      expect.objectContaining({ kind: "message", reason: "offline" }),
    ]);
    expect(s.cards[0]).not.toEqual(s.cards[1]);
    expect(s.warnings[0]).toContain("(network ERR_CERT_AUTHORITY_INVALID)");
    expect(s.warnings[1]).toContain("(network ERR_CONNECTION_REFUSED)");
  });
});
