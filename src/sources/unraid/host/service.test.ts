import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnraidCardSchema } from "../model";
import type { StatusCard, UnraidCard } from "../model";
import type { FetchLike, FetchResponse } from "../../../core/http";
import {
  POLL_INTERVAL_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
  UnraidService,
} from "./service";

const KEY = `${"k3Y-".repeat(12)}secret`;
const ORIGIN = "http://tower.local:8080";

function json(status: number, body: unknown): FetchResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(bytes),
  };
}

const dataBody = (cpu: number) => ({
  data: {
    info: { os: { hostname: "tower", uptime: "2026-12-01T08:00:00.000Z" } },
    metrics: { cpu: { percentTotal: cpu } },
    array: { state: "STARTED", capacity: { kilobytes: { used: 1, total: 2 } }, disks: [] },
  },
});

interface World {
  cpu: number;
  failWith: (() => FetchResponse | Error) | null;
  hold: Promise<void> | null;
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function setup(options: { key?: string | null; keyGate?: Promise<void> } = {}) {
  const world: World = { cpu: 40, failWith: null, hold: null };
  const cards: UnraidCard[] = [];
  const warnings: string[] = [];
  const urls: string[] = [];
  const sentKeys: string[] = [];
  let stored = options.key === undefined ? KEY : options.key;
  let requests = 0;
  let clock = 1_000_000;

  const fetchFn: FetchLike = async (url, init) => {
    requests++;
    urls.push(url);
    sentKeys.push(init.headers?.["x-api-key"] ?? "");
    if (world.hold) await world.hold;
    if (world.failWith) {
      const failure = world.failWith();
      return failure instanceof Error ? Promise.reject(failure) : Promise.resolve(failure);
    }
    return json(200, dataBody(world.cpu));
  };
  const service = new UnraidService({
    loadKey: async () => {
      if (options.keyGate) await options.keyGate;
      return stored;
    },
    fetchFn,
    onCard: (card) => cards.push(UnraidCardSchema.parse(card)),
    log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    now: () => clock,
  });
  return {
    service,
    world,
    cards,
    warnings,
    urls,
    sentKeys,
    requests: () => requests,
    setKey: (key: string | null) => {
      stored = key;
    },
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

const status = (card: UnraidCard | undefined): StatusCard => {
  if (card?.kind !== "status") throw new Error(`expected a status card, got ${JSON.stringify(card)}`);
  return card;
};

// Let queued promise continuations run (several awaits deep).
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("UnraidService polling", () => {
  it("publishes the first card right away and polls every ten seconds", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settle();
    expect(s.requests()).toBe(1);
    expect(status(s.cards[0]).cpu?.percent).toBe(40);
    expect(status(s.cards[0]).stale).toBe(false);
    expect(s.urls[0]).toBe(`${ORIGIN}/graphql`);
    expect(s.sentKeys[0]).toBe(KEY);

    s.world.cpu = 55;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    expect(status(s.cards[1]).cpu?.percent).toBe(55);
    s.service.stop();
  });

  it("does not publish an unchanged card again", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settle();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.requests()).toBe(4);
    expect(s.cards).toHaveLength(1);
    s.service.stop();
  });

  it("stop() cancels the timer and ignores a response still in flight", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settle();
    expect(s.requests()).toBe(1);
    s.service.stop();
    gate.release();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.cards).toHaveLength(0);
    expect(s.requests()).toBe(1);
  });

  it("aborts the in-flight request on stop()", async () => {
    let signal: AbortSignal | undefined;
    const gate = deferred();
    const service = new UnraidService({
      loadKey: () => Promise.resolve(KEY),
      fetchFn: async (_url, init) => {
        signal = init.signal;
        await gate.promise;
        return json(200, dataBody(1));
      },
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settle();
    expect(signal?.aborted).toBe(false);
    service.stop();
    expect(signal?.aborted).toBe(true);
    gate.release();
    await settle();
  });

  it("stop() without a run and a restart are harmless, and the origin of the latest start is used", async () => {
    const s = setup();
    s.service.stop();
    s.service.start("http://one");
    s.service.start("http://two");
    await settle();
    expect(s.requests()).toBe(1);
    expect(s.urls).toEqual(["http://two/graphql"]);
    s.service.stop();
  });

  it("works with the real clock when none is injected", async () => {
    const cards: UnraidCard[] = [];
    const service = new UnraidService({
      loadKey: () => Promise.resolve(KEY),
      fetchFn: () => Promise.resolve(json(200, dataBody(1))),
      onCard: (card) => cards.push(UnraidCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settle();
    expect(cards).toHaveLength(1);
    service.stop();
  });

  it("drops the result when stopped while the key is loading", async () => {
    const gate = deferred();
    const s = setup({ keyGate: gate.promise });
    s.service.start(ORIGIN);
    await settle();
    s.service.stop();
    gate.release();
    await settle();
    expect(s.requests()).toBe(0);
    expect(s.cards).toHaveLength(0);
  });
});

describe("UnraidService without a usable key", () => {
  it("asks for a key and does not hit the network", async () => {
    const s = setup({ key: null });
    s.service.start(ORIGIN);
    await settle();
    expect(s.requests()).toBe(0);
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "no-credential" });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(s.requests()).toBe(0);
    s.service.stop();
  });

  it("treats an empty key like no key and picks up a saved key on the next refresh", async () => {
    const s = setup({ key: "" });
    s.service.start(ORIGIN);
    await settle();
    expect(s.cards[0]).toMatchObject({ reason: "no-credential" });
    s.setKey(KEY);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("stops polling after a rejected key (HTTP 401) until start() is called again", async () => {
    const s = setup();
    s.world.failWith = () => json(401, {});
    s.service.start(ORIGIN);
    await settle();
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "unauthorized" });
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 5);
    expect(s.requests()).toBe(1);
    // A resume must not restart it either.
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS * 2);
    expect(s.requests()).toBe(1);
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("auth 401");

    s.world.failWith = null;
    s.service.start(ORIGIN);
    await settle();
    expect(s.requests()).toBe(2);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("treats a GraphQL auth error like a rejected key", async () => {
    const s = setup();
    s.world.failWith = () => json(200, { data: null, errors: [{ extensions: { code: "UNAUTHENTICATED" } }] });
    s.service.start(ORIGIN);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "unauthorized" });
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 3);
    expect(s.requests()).toBe(1);
  });

  it("replaces the numbers by the key message when the key is revoked later", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settle();
    s.world.failWith = () => json(403, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]).toMatchObject({ kind: "message", reason: "unauthorized" });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);
    expect(s.requests()).toBe(2);
  });
});

describe("UnraidService failures", () => {
  it("shows a message when the very first request fails, then retries with doubling backoff up to the cap", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "offline" });

    // 10 s, 20 s, 40 s, 80 s, then 120 s (cap).
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2 - 1);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(3);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 4 + RETRY_BASE_MS * 8);
    expect(s.requests()).toBe(5);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS - 1);
    expect(s.requests()).toBe(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(6);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(s.requests()).toBe(7);
    // The same failure kind is logged once, not on every retry; the unchanged card is not republished.
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("network");
    expect(s.cards).toHaveLength(1);

    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("keeps the last numbers silently and marks them outdated after the configured number of failures", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settle();
    s.world.failWith = () => json(500, {});
    // Failures 1 .. N-1: the card stays as it is (no flapping on a hiccup).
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
    expect(status(s.cards[1])).toMatchObject({ stale: true, cpu: { percent: 40 } });

    // Further failures do not republish the same stale card.
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 3);
    expect(s.cards).toHaveLength(2);

    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("maps server and shape failures to their message reasons", async () => {
    const server = setup();
    server.world.failWith = () => json(503, {});
    server.service.start(ORIGIN);
    await settle();
    expect(server.cards[0]).toMatchObject({ kind: "message", reason: "unresponsive" });
    expect(server.warnings[0]).toContain("server 503");
    server.service.stop();

    const shape = setup();
    shape.world.failWith = () => json(200, { hello: "world" });
    shape.service.start(ORIGIN);
    await settle();
    expect(shape.cards[0]).toMatchObject({ kind: "message", reason: "internal" });
    expect(shape.warnings[0]).toContain("shape 200");
    shape.service.stop();
  });

  it("logs an unexpected (non-API) error as an internal failure, distinct from a bad response", async () => {
    const cards: UnraidCard[] = [];
    const warnings: string[] = [];
    const service = new UnraidService({
      loadKey: () => Promise.reject(new Error("disk")),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: (card) => cards.push(UnraidCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ORIGIN);
    await settle();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("internal");
    expect(warnings[0]).toContain("disk");
    expect(cards[0]).toMatchObject({ kind: "message", reason: "internal" });
    service.stop();
  });

  it("reports only the type of a non-Error rejection (nothing that could carry secrets)", async () => {
    const warnings: string[] = [];
    const service = new UnraidService({
      loadKey: () => Promise.reject("secret-looking text"),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ORIGIN);
    await settle();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("string");
    expect(warnings[0]).not.toContain("secret-looking text");
    service.stop();
  });

  it("truncates a very long internal error message in the log", async () => {
    const warnings: string[] = [];
    const service = new UnraidService({
      loadKey: () => Promise.reject(new Error("x".repeat(5000))),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ORIGIN);
    await settle();
    expect(warnings[0]!.length).toBeLessThan(400);
    service.stop();
  });

  it("reports the same failure again after a success in between", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settle();
    expect(s.warnings).toHaveLength(1);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("starts the waits and the count of failures over after a success", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    const before = s.requests();
    // One failure alone does not make the numbers old, and the next try comes after the first wait again.
    expect(status(s.cards.at(-1)).stale).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(s.requests()).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(before + 1);
    s.service.stop();
  });

  it("restarts the backoff small when the failure kind changes", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS + RETRY_BASE_MS * 2 + RETRY_BASE_MS * 4);
    expect(s.requests()).toBe(4);
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 8);
    expect(s.requests()).toBe(5);
    // The first server failure waits the base delay again.
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.requests()).toBe(6);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("ignores a failure that arrives after stop()", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settle();
    s.service.stop();
    gate.release();
    await settle();
    expect(s.cards).toHaveLength(0);
    expect(s.warnings).toHaveLength(0);
  });

  it("never puts the key or the address into cards or logs", async () => {
    const s = setup();
    s.world.failWith = () => new Error(`${KEY} ${ORIGIN}`);
    s.service.start(ORIGIN);
    await settle();
    s.service.stop();
    const texts = JSON.stringify([s.cards, s.warnings]);
    expect(texts).not.toContain(KEY);
    expect(texts).not.toContain("tower");
  });
});

describe("UnraidService.refreshSoon", () => {
  it("does nothing without a run or while a request is in flight", async () => {
    const s = setup();
    s.service.refreshSoon();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settle();
    s.service.refreshSoon();
    gate.release();
    await settle();
    expect(s.requests()).toBe(1);
    s.service.stop();
  });

  it("refreshes after five seconds, ahead of the normal poll", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });

  it("does not cut a running failure backoff short", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settle();
    // Two failures in: the next retry is due 20 s after the second request.
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.requests()).toBe(2);
    // Ten seconds of that backoff have passed when the system resumes: ten remain.
    s.advanceClock(RETRY_BASE_MS);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(3);
    s.service.stop();
  });

  it("refreshes soon once the backoff has expired", async () => {
    const s = setup();
    s.world.failWith = () => json(500, {});
    s.service.start(ORIGIN);
    await settle();
    s.advanceClock(10 * 60_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });

  it("keeps a backoff at its planned length when the system clock was set back before the resume", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN);
    await settle();
    expect(s.requests()).toBe(1);
    s.advanceClock(-60 * 60_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });
});

/**
 * Run one failure and return the first card.
 * @param failWith what the network answers
 * @param key the stored key (null for none)
 * @returns the first published card
 */
async function firstCard(failWith: (() => FetchResponse | Error) | null, key: string | null = KEY) {
  const s = setup({ key });
  s.world.failWith = failWith;
  s.service.start(ORIGIN);
  await settle();
  s.service.stop();
  return s.cards[0];
}

/**
 * Run one failure and return what was logged.
 * @param failWith what the network answers
 * @returns the logged warnings
 */
async function warningsOf(failWith: () => FetchResponse | Error): Promise<string[]> {
  const s = setup();
  s.world.failWith = failWith;
  s.service.start(ORIGIN);
  await settle();
  s.service.stop();
  return s.warnings;
}

describe("UnraidService: lifecycle details", () => {
  it("start() cancels the request of the run it replaces", async () => {
    const signals: AbortSignal[] = [];
    const gate = deferred();
    const service = new UnraidService({
      loadKey: () => Promise.resolve(KEY),
      fetchFn: async (_url, init) => {
        signals.push(init.signal);
        await gate.promise;
        return json(200, dataBody(1));
      },
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start("http://one");
    await settle();
    expect(signals.length).toBe(1);
    expect(signals[0]?.aborted).toBe(false);
    service.start("http://two");
    expect(signals[0]?.aborted).toBe(true);
    await settle();
    expect(signals.length).toBe(2);
    expect(signals[1]?.aborted).toBe(false);
    service.stop();
    gate.release();
    await settle();
  });

  it("stop() cancels a cycle that has not started yet", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    expect(vi.getTimerCount()).toBe(1);
    s.service.stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.requests()).toBe(0);
    expect(s.cards.length).toBe(0);
  });

  it("stop() cancels the pending poll timer", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    s.service.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refreshSoon() replaces the pending poll instead of adding a second one", async () => {
    const s = setup();
    s.service.start(ORIGIN);
    await settle();
    s.service.refreshSoon();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(2);
    // The old ten-second poll is gone: the next request comes ten seconds after the refresh.
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(3);
    s.service.stop();
  });

  it("refreshSoon() does not start a second request while one is in flight", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN);
    await settle();
    expect(s.requests()).toBe(1);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS * 2);
    expect(s.requests()).toBe(1);
    gate.release();
    await settle();
    s.service.stop();
  });
});

describe("UnraidService: message cards are complete", () => {
  it("fills title and detail of every message and keeps the reasons apart", async () => {
    const cards = await Promise.all([
      firstCard(null, null),
      firstCard(() => json(401, {})),
      firstCard(() => new Error("offline")),
      firstCard(() => json(200, { hello: "world" })),
      firstCard(() => json(503, {})),
    ]);
    const reasons = cards.map((card) => (card?.kind === "message" ? card.reason : null));
    expect(reasons).toEqual(["no-credential", "unauthorized", "offline", "internal", "unresponsive"]);
    for (const card of cards) {
      if (card?.kind !== "message") throw new Error("expected a message card");
      expect(card.title).not.toBe("");
      expect(card.detail).not.toBe("");
    }
    expect(new Set(cards.map((card) => (card?.kind === "message" ? card.title : ""))).size).toBe(5);
  });

  it("fills title and detail of the message for an unexpected local error", async () => {
    const cards: UnraidCard[] = [];
    const service = new UnraidService({
      loadKey: () => Promise.reject(new Error("disk")),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: (card) => cards.push(UnraidCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN);
    await settle();
    service.stop();
    const card = cards[0];
    if (card?.kind !== "message") throw new Error("expected a message card");
    expect(card.reason).toBe("internal");
    expect(card.title).not.toBe("");
    expect(card.detail).not.toBe("");
  });
});

describe("UnraidService: the failure log line", () => {
  it("names the kind and the status of a response failure and nothing more", async () => {
    const [line] = await warningsOf(() => json(503, {}));
    expect(line).toMatch(/\(server 503\)\.$/);
  });

  it("names the kind and the cause when there was no response", async () => {
    const [line] = await warningsOf(() => new Error("offline"));
    expect(line).toMatch(/\(network Error\)\.$/);
  });

  it("adds the error type and message of an internal failure", async () => {
    const warnings: string[] = [];
    const service = new UnraidService({
      loadKey: () => Promise.reject(new Error("disk")),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(ORIGIN);
    await settle();
    service.stop();
    expect(warnings[0]).toMatch(/\(internal: Error: disk\)\.$/);
  });
});

describe("UnraidService: what the log tells over several runs", () => {
  it("reports an outage once over several starts, and anew for another server or secret", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    const start = async (origin: string): Promise<void> => {
      s.service.start(origin);
      await settle();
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

  it("reports a missing part of the answer once over several starts, and anew for another secret", async () => {
    const s = setup();
    s.world.failWith = () => json(200, { data: { ...dataBody(40).data, docker: "nope" } });
    const start = async (): Promise<void> => {
      s.service.start(ORIGIN);
      await settle();
    };
    await start();
    await start();
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("docker");
    s.service.secretChanged();
    await start();
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("tells a certificate that is not trusted from a server that is off", async () => {
    const s = setup();
    s.world.failWith = () => new Error("net::ERR_CERT_AUTHORITY_INVALID");
    s.service.start(ORIGIN);
    await settle();
    s.world.failWith = () => new Error("net::ERR_CONNECTION_REFUSED");
    s.service.start("http://other.local");
    await settle();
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
