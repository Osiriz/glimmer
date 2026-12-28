import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdguardhomeCardSchema } from "../model";
import type { AdguardhomeCard, StatusCard } from "../model";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import {
  AdguardhomeService,
  POLL_INTERVAL_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
} from "./service";

const LOGIN = "admin:s3cr3t";
const ORIGIN = "http://192.0.2.1";

function json(status: number, body: unknown = {}): FetchResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(bytes),
  };
}

const stats = (total: number) => ({
  time_units: "hours",
  num_dns_queries: total,
  num_blocked_filtering: 1,
  dns_queries: [1, 2],
});

function deferred(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function setup(options: { login?: string | null; loginGate?: Promise<void>; realClock?: boolean } = {}) {
  const world = {
    total: 40,
    /** Answers the statistics itself. */
    statsAnswer: null as (() => FetchResponse | Error) | null,
    protectionStatus: 200,
    counting: true,
    /** Holds every answer back; the abort is ignored on purpose. */
    hold: null as Promise<void> | null,
  };
  const cards: AdguardhomeCard[] = [];
  const warnings: string[] = [];
  const notices: string[] = [];
  const requests: { url: string; init: FetchInit }[] = [];
  let login = options.login === undefined ? LOGIN : options.login;
  let clock = 1_000_000;
  const fetchFn: FetchLike = async (url, init) => {
    requests.push({ url, init });
    if (world.hold) await world.hold;
    if (url.endsWith("/status")) return json(world.protectionStatus, { protection_enabled: true });
    if (url.endsWith("/stats/config")) return json(200, { enabled: world.counting });
    const answer = world.statsAnswer?.() ?? json(200, stats(world.total));
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const service = new AdguardhomeService({
    loadLogin: async () => {
      if (options.loginGate) await options.loginGate;
      return login;
    },
    fetchFn,
    onCard: (card) => cards.push(AdguardhomeCardSchema.parse(card)),
    log: { info: () => undefined, notice: (m) => notices.push(m), warn: (m) => warnings.push(m) },
    ...(options.realClock ? {} : { now: () => clock }),
  });
  return {
    service,
    world,
    cards,
    warnings,
    notices,
    requests,
    refreshes: () => requests.filter(({ url }) => url.includes("/stats?")).length,
    setLogin: (value: string | null) => {
      login = value;
    },
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

const status = (card: AdguardhomeCard | undefined): StatusCard => {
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

describe("AdguardhomeService polling", () => {
  it("publishes the first card right away and polls every thirty seconds", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    expect(status(s.cards[0])).toMatchObject({ total: 40, stale: false, protection: "enabled" });
    s.world.total = 55;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.refreshes()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.refreshes()).toBe(2);
    expect(status(s.cards[1]).total).toBe(55);
    s.service.stop();
  });

  it("does not publish an unchanged card again", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.refreshes()).toBe(4);
    expect(s.cards).toHaveLength(1);
    s.service.stop();
  });

  it("works without a login", async () => {
    const s = setup({ login: null, realClock: true });
    s.service.start(ORIGIN);
    await settleAll();
    expect(status(s.cards[0]).total).toBe(40);
    expect(s.requests[0]?.init.headers).not.toHaveProperty("Authorization");
    s.service.stop();
  });

  it("says that the statistics are off and shows them once they are on", async () => {
    const s = setup();
    s.world.counting = false;
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.cards).toMatchObject([{ kind: "message", reason: "unsupported" }]);
    s.world.counting = true;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(status(s.cards[1]).total).toBe(40);
    s.service.stop();
  });

  it("reports a missing section once and its return", async () => {
    const s = setup();
    s.world.protectionStatus = 500;
    s.service.start(ORIGIN);
    await settleAll();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(status(s.cards[0]).protection).toBe("unknown");
    expect(s.warnings).toHaveLength(1);
    s.world.protectionStatus = 200;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.notices).toHaveLength(1);

    // With another login it is reported anew.
    s.world.protectionStatus = 500;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    s.service.secretChanged();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.warnings).toHaveLength(3);
    s.service.stop();
  });

  it("uses the origin of the latest start; a stop without a run is harmless", async () => {
    const s = setup();
    s.service.stop();
    s.service.refreshSoon();
    s.service.start("http://one");
    s.service.start("http://two");
    await settleAll();
    expect(s.requests.length).toBeGreaterThan(0);
    expect(s.requests.every(({ url }) => url.startsWith("http://two/"))).toBe(true);
    s.service.stop();
  });
});

describe("stopping AdguardhomeService", () => {
  it("cancels the requests and drops an answer that arrives all the same", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settleAll();
    const signal = s.requests[0]?.init.signal;
    expect(signal?.aborted).toBe(false);
    s.service.stop();
    expect(signal?.aborted).toBe(true);
    gate.release();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.cards).toHaveLength(0);
    expect(s.refreshes()).toBe(1);
  });

  it("leaves no request planned, neither at the end nor for the server before", async () => {
    const s = setup();
    s.service.start("http://one");
    await settleAll();
    s.service.start("http://two");
    expect(vi.getTimerCount()).toBe(1);
    s.service.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops a failure that arrives after the stop", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.world.statsAnswer = () => new Error("reset");
    s.service.start(ORIGIN);
    await settleAll();
    s.service.stop();
    gate.release();
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(s.cards).toHaveLength(0);
    expect(s.warnings).toHaveLength(0);
  });

  it("asks nothing when it was stopped while the login was loading", async () => {
    const gate = deferred();
    const s = setup({ loginGate: gate.promise });
    s.service.start(ORIGIN);
    await settleAll();
    s.service.stop();
    gate.release();
    await settleAll();
    expect(s.requests).toHaveLength(0);
  });
});

describe("a refused login", () => {
  it.each([
    [LOGIN, "unauthorized"],
    [null, "no-credential"],
  ])("ends the polling with a message (login %j)", async (login, reason) => {
    const s = setup({ login });
    s.world.statsAnswer = () => json(401);
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.cards).toMatchObject([{ kind: "message", reason }]);
    // No further attempt: each one would count towards the block of AdGuard Home.
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 5);
    expect(s.requests).toHaveLength(1);
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("auth 401");
    expect(s.warnings[0]).not.toContain("s3cr3t");

    s.world.statsAnswer = null;
    s.setLogin("admin:new");
    s.service.start(ORIGIN);
    await settleAll();
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("is a new failure in the log after the login or the server changed", async () => {
    const s = setup();
    s.world.statsAnswer = () => json(401);
    s.service.start(ORIGIN);
    await settleAll();
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.warnings).toHaveLength(1);
    s.service.secretChanged();
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.warnings).toHaveLength(2);
    s.service.start("http://192.0.2.9");
    await settleAll();
    expect(s.warnings).toHaveLength(3);
  });
});

describe("an outage", () => {
  const certificate = Object.assign(new Error("x"), { code: "ERR_CERT_AUTHORITY_INVALID" });

  it.each([
    ["no answer", () => new Error("down"), "offline"],
    ["an untrusted certificate", () => certificate, "offline"],
    ["an HTTP error", () => json(503), "unresponsive"],
    ["a foreign answer", () => json(200, { hello: 1 }), "internal"],
  ])("before the first card shows a message: %s", async (_name, answer, reason) => {
    const s = setup();
    s.world.statsAnswer = answer;
    s.service.start(ORIGIN);
    await settleAll();
    expect(s.cards).toMatchObject([{ kind: "message", reason }]);
    s.world.statsAnswer = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("tells an untrusted certificate from a server that does not answer", async () => {
    const titles: unknown[] = [];
    for (const answer of [certificate, new Error("down")]) {
      const s = setup();
      s.world.statsAnswer = () => answer;
      s.service.start(ORIGIN);
      await settleAll();
      titles.push(s.cards[0]?.kind === "message" ? s.cards[0].title : null);
      s.service.stop();
    }
    expect(new Set(titles).size).toBe(2);
  });

  it("keeps the numbers, marks them as outdated after some failures and recovers", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settleAll();
    s.world.statsAnswer = () => new Error("down");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    for (let failure = 1; failure < STALE_AFTER_FAILURES; failure++) {
      expect(s.cards).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2 ** (failure - 1));
    }
    expect(status(s.cards[1])).toEqual({ ...status(s.cards[0]), stale: true });
    s.world.statsAnswer = null;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(status(s.cards[2]).stale).toBe(false);
    // The failures of the last outage do not count for the next one.
    s.world.statsAnswer = () => new Error("down");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(3);
    s.service.stop();
  });

  it("asks less and less often, but at least every five minutes", async () => {
    const s = setup();
    s.world.statsAnswer = () => new Error("down");
    s.service.start(ORIGIN);
    await settleAll();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.refreshes()).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.refreshes()).toBe(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    const before = s.refreshes();
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(s.refreshes()).toBe(before + 1);
    s.service.stop();
  });
});

it("refreshes shortly after the system resumed", async () => {
  const s = setup();
  s.service.start(ORIGIN);
  await settleAll();
  s.service.refreshSoon();
  await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
  expect(s.refreshes()).toBe(2);
  s.service.stop();
});
