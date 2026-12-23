import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenrouterCardSchema } from "../model";
import type { OpenrouterCard, UsageCard } from "../model";
import type { FetchLike, FetchResponse } from "../../../core/http";
import {
  MIN_REQUEST_GAP_MS,
  OpenrouterService,
  POLL_INTERVAL_MS,
  RATE_LIMIT_BASE_MS,
  RESUME_DELAY_MS,
} from "./service";

const KEY = `sk-or-v1-${"a1B2_-".repeat(10)}`;
const START = Date.UTC(2026, 11, 11, 12);

function json(status: number, body: unknown): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(body)).buffer),
  };
}

interface World {
  /** What was spent today. */
  cost: number;
  failWith: (() => FetchResponse | Error) | null;
  /** The key has no right for the balance; everything else is answered. */
  withoutBalance: boolean;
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
  const world: World = { cost: 2, failWith: null, withoutBalance: false, hold: null };
  const cards: OpenrouterCard[] = [];
  const warnings: string[] = [];
  const keys: string[] = [];
  let cycles = 0;
  let keyLoads = 0;
  const signals: AbortSignal[] = [];
  let clock = START;

  const fetchFn: FetchLike = async (url, init) => {
    signals.push(init.signal);
    // Every cycle asks for the balance once: that counts the cycles.
    if (url.endsWith("/credits")) {
      cycles++;
      keys.push((init.headers?.Authorization ?? "").replace("Bearer ", ""));
    }
    if (world.hold) await world.hold;
    if (world.failWith) {
      const failure = world.failWith();
      return failure instanceof Error ? Promise.reject(failure) : Promise.resolve(failure);
    }
    if (url.endsWith("/credits") && world.withoutBalance) return json(403, {});
    if (url.endsWith("/credits")) return json(200, { data: { total_credits: 100, total_usage: 40 } });
    const withModels = typeof init.body === "string" && init.body.includes("dimensions");
    return json(200, {
      data: {
        data: withModels
          ? [{ model: "openai/gpt-4o", total_usage: world.cost, tokens_total: 1000 }]
          : [
              {
                date__day: "2026-12-11T00:00:00Z",
                total_usage: world.cost,
                request_count: 3,
                tokens_prompt: 800,
                tokens_completion: 200,
              },
            ],
      },
    });
  };
  const service = new OpenrouterService({
    loadKey: async () => {
      keyLoads++;
      if (options.keyGate) await options.keyGate;
      return options.key === undefined ? KEY : options.key;
    },
    fetchFn,
    onCard: (card) => cards.push(OpenrouterCardSchema.parse(card)),
    log: { info: () => undefined, notice: () => undefined, warn: (message) => warnings.push(message) },
    now: () => clock,
  });
  return {
    service,
    world,
    cards,
    warnings,
    keys,
    cycles: () => cycles,
    keyLoads: () => keyLoads,
    signals,
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

const usage = (card: OpenrouterCard | undefined): UsageCard => {
  if (card?.kind !== "usage") throw new Error(`expected a usage card, got ${JSON.stringify(card)}`);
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

describe("OpenrouterService polling", () => {
  it("publishes the first card right away and polls every five minutes", async () => {
    const s = setup();
    s.service.start(25);
    await settle();
    expect(s.cycles()).toBe(1);
    expect(usage(s.cards[0])).toMatchObject({ cost: 2, today: 2, budget: 25, balance: 60, stale: false });
    expect(s.keys).toEqual([KEY]);

    s.world.cost = 3;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    expect(usage(s.cards[1]).cost).toBe(3);
    s.service.stop();
  });

  it("puts no budget on the card when there is none", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    expect(usage(s.cards[0]).budget).toBeNull();
    s.service.stop();
  });

  it("does not publish an unchanged card again", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.cycles()).toBe(4);
    expect(s.cards).toHaveLength(1);
    s.service.stop();
  });

  it("stop() cancels the timer and ignores a response still in flight", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(1);
    s.service.stop();
    gate.release();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.cards).toHaveLength(0);
    expect(s.cycles()).toBe(1);
  });

  it("stop() without a run and a restart are harmless", async () => {
    const s = setup();
    s.service.stop();
    s.service.start(null);
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(1);
    s.service.stop();
  });

  it("drops the result when stopped while the key is loading", async () => {
    const gate = deferred();
    const s = setup({ keyGate: gate.promise });
    s.service.start(null);
    await settle();
    s.service.stop();
    gate.release();
    await settle();
    expect(s.cycles()).toBe(0);
    expect(s.cards).toHaveLength(0);
  });
});

describe("OpenrouterService without a usable key", () => {
  it("asks for a key and does not hit the network", async () => {
    const s = setup({ key: null });
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(0);
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "no-credential" });
    s.service.stop();
  });

  it("shows a message for a rejected key and stops asking", async () => {
    const s = setup();
    s.world.failWith = () => json(401, {});
    s.service.start(null);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "unauthorized" });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);
    expect(s.cycles()).toBe(1);
    expect(s.cards).toHaveLength(1);
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("auth 401");
  });

  it("explains that a normal key is not enough and stops asking", async () => {
    const s = setup();
    s.world.failWith = () => json(403, {});
    s.service.start(null);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "forbidden" });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);
    expect(s.cycles()).toBe(1);
    expect(s.warnings[0]).toContain("scope 403");
  });

  it("replaces numbers shown earlier by the message and does not bring them back with another key", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.world.failWith = () => json(401, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards.at(-1)).toMatchObject({ kind: "message", reason: "unauthorized" });
    const cycles = s.cycles();
    s.world.failWith = null;
    s.service.start(null);
    await settle();
    // Not the remembered response: a real request.
    expect(s.cycles()).toBe(cycles + 1);
    expect(s.cards.at(-1)).toMatchObject({ kind: "usage" });
    s.service.stop();
  });
});

describe("OpenrouterService failures", () => {
  it("shows a message when the very first request fails, then retries with backoff", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(null);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "offline" });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.cycles()).toBe(2);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(s.cycles()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(3);
    // The same failure kind is logged once, not on every retry.
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("network");

    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(usage(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("keeps the last numbers and marks them outdated after two failures", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    // One failure: still shown as live (no flapping on a single hiccup).
    expect(s.cards).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.cards).toHaveLength(2);
    expect(usage(s.cards[1])).toMatchObject({ stale: true, cost: 2 });

    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(usage(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it("caps the retry delay at ten minutes", async () => {
    const s = setup();
    s.world.failWith = () => json(503, {});
    s.service.start(null);
    await settle();
    // 30 s, 60 s, 120 s, 240 s, 480 s, then 600 s (cap).
    await vi.advanceTimersByTimeAsync(30_000 + 60_000 + 120_000 + 240_000 + 480_000);
    expect(s.cycles()).toBe(6);
    await vi.advanceTimersByTimeAsync(599_999);
    expect(s.cycles()).toBe(6);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(7);
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "unresponsive" });
    s.service.stop();
  });

  it("backs off for minutes after a 429 and explains it", async () => {
    const s = setup();
    s.world.failWith = () => json(429, {});
    s.service.start(null);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "rate-limited" });
    await vi.advanceTimersByTimeAsync(299_999);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    // Second 429: 10 min. Third: 20 min. Then capped at 30 min.
    await vi.advanceTimersByTimeAsync(599_999);
    expect(s.cycles()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(3);
    await vi.advanceTimersByTimeAsync(1_200_000);
    expect(s.cycles()).toBe(4);
    await vi.advanceTimersByTimeAsync(1_800_000);
    expect(s.cycles()).toBe(5);
    await vi.advanceTimersByTimeAsync(1_799_999);
    expect(s.cycles()).toBe(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(6);
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("rate 429");
    s.service.stop();
  });

  it("treats a malformed body as a failure with the generic message", async () => {
    const s = setup();
    s.world.failWith = () => json(200, { hello: "world" });
    s.service.start(null);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "internal" });
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("shape 200");
    s.service.stop();
  });

  it("logs an unexpected (non-API) error as an internal failure, distinct from a bad response", async () => {
    const s = setup();
    const service = new OpenrouterService({
      loadKey: () => Promise.reject(new Error("disk")),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: (card) => s.cards.push(OpenrouterCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: (message) => s.warnings.push(message) },
    });
    service.start(null);
    await settle();
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("internal");
    expect(s.warnings[0]).toContain("disk");
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "internal" });
    service.stop();
  });

  it("reports only the type of a non-Error rejection (nothing that could carry secrets)", async () => {
    const s = setup();
    const service = new OpenrouterService({
      loadKey: () => Promise.reject("secret-looking text"),
      fetchFn: () => Promise.reject(new Error("unused")),
      onCard: (card) => s.cards.push(OpenrouterCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: (message) => s.warnings.push(message) },
    });
    service.start(null);
    await settle();
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("string");
    expect(s.warnings[0]).not.toContain("secret-looking text");
    service.stop();
  });

  it("reports the same failure again after a success in between", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(null);
    await settle();
    expect(s.warnings).toHaveLength(1);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(30_000);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("counts the failures and their waits from the start again after a success", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(null);
    await settle();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.cycles()).toBe(2);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.cycles()).toBe(3);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cycles()).toBe(4);
    // The first failure of a new outage: the numbers stay current, and the retry comes after the shortest wait.
    expect(usage(s.cards.at(-1)).stale).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.cycles()).toBe(5);
    s.service.stop();
  });

  it("reports a lasting outage once over several starts, and again after another key was saved", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    const startOnce = async () => {
      s.advanceClock(MIN_REQUEST_GAP_MS);
      s.service.start(null);
      await settle();
      s.service.stop();
    };
    await startOnce();
    await startOnce();
    expect(s.cycles()).toBe(2);
    expect(s.warnings).toHaveLength(1);
    s.service.forget();
    await startOnce();
    expect(s.warnings).toHaveLength(2);
  });

  it("reports a missing balance once, and again after another key was saved", async () => {
    const s = setup();
    s.world.withoutBalance = true;
    s.service.start(null);
    await settle();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cycles()).toBe(2);
    expect(usage(s.cards.at(-1)).balance).toBeNull();
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("balance");
    s.service.stop();
    s.service.forget();
    s.advanceClock(MIN_REQUEST_GAP_MS);
    s.service.start(null);
    await settle();
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("starts the rate-limit backoff small after other failure kinds (no shared counter)", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(null);
    await settle();
    // Network backoff: 30 s, 60 s, 120 s -> four cycles.
    await vi.advanceTimersByTimeAsync(30_000 + 60_000 + 120_000);
    expect(s.cycles()).toBe(4);
    s.world.failWith = () => json(429, {});
    await vi.advanceTimersByTimeAsync(240_000);
    expect(s.cycles()).toBe(5);
    // The first 429 waits five minutes, not 30.
    await vi.advanceTimersByTimeAsync(299_999);
    expect(s.cycles()).toBe(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(6);
    s.service.stop();
  });

  it("ignores a failure that arrives after stop()", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.world.failWith = () => new Error("offline");
    s.service.start(null);
    await settle();
    s.service.stop();
    gate.release();
    await settle();
    expect(s.cards).toHaveLength(0);
    expect(s.warnings).toHaveLength(0);
  });
});

describe("OpenrouterService.refreshSoon", () => {
  it("does nothing without a run or while a request is in flight", async () => {
    const s = setup();
    s.service.refreshSoon();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(null);
    await settle();
    s.service.refreshSoon();
    gate.release();
    await settle();
    expect(s.cycles()).toBe(1);
    s.service.stop();
  });

  it("refreshes after the resume delay once the minimum gap has passed", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.advanceClock(10 * 60_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("keeps a minute between two requests even right after a resume", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.advanceClock(20_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(MIN_REQUEST_GAP_MS - 20_000 - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("does not cut a running rate-limit backoff short", async () => {
    const s = setup();
    s.world.failWith = () => json(429, {});
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(1);
    // A minute into the five-minute backoff the system resumes.
    s.advanceClock(60_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(239_999);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });
});

describe("OpenrouterService restart (Content Source Switcher)", () => {
  it("shows the last response at once and sends no request while it is fresh", async () => {
    const s = setup();
    s.service.start(25);
    await settle();
    s.service.stop();
    s.advanceClock(60_000);
    s.service.start(25);
    await settle();
    expect(s.cycles()).toBe(1);
    expect(s.cards).toHaveLength(2);
    expect(usage(s.cards[1]).stale).toBe(false);

    // The next poll is due at the original time, not five minutes after the restart.
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 60_000 - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("applies a changed budget to the remembered response without a request", async () => {
    const s = setup();
    s.service.start(25);
    await settle();
    s.service.stop();
    s.service.start(50);
    await settle();
    expect(s.cycles()).toBe(1);
    expect(usage(s.cards.at(-1)).budget).toBe(50);
    s.service.stop();
  });

  it("asks again at once when the poll interval has passed", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.stop();
    s.advanceClock(POLL_INTERVAL_MS);
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("shows the outdated response at once when the first request after a restart fails", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.stop();
    s.advanceClock(POLL_INTERVAL_MS); // the remembered response has expired
    s.world.failWith = () => json(500, {});
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(2);
    expect(usage(s.cards.at(-1)).stale).toBe(true);
    s.service.stop();
  });

  it("holds the minimum request gap across a restart after a failed request", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cycles()).toBe(2);
    s.service.stop();
    s.advanceClock(31_000);
    s.service.start(null);
    await vi.advanceTimersByTimeAsync(28_999);
    expect(s.cycles()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(3);
    s.service.stop();
  });

  it("restores the outdated state of a response that was failing when the mode was left", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(usage(s.cards.at(-1)).stale).toBe(true);
    const cycles = s.cycles();
    s.service.stop();
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(cycles);
    expect(usage(s.cards.at(-1)).stale).toBe(true);
    s.service.stop();
  });

  it("forget() makes the next start ask again", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.stop();
    s.service.forget();
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("forget() while running keeps the old key's numbers out of the next start", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.forget();
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });
});

/**
 * Run a service until its first card and return that status card.
 * @param prepare changes the fake OpenRouter before the service starts
 * @param options the options of the fake setup
 * @param options.key the stored key (null: none)
 * @returns the first card, which must be a status card
 */
async function firstMessage(
  prepare: (world: World) => void,
  options: { key?: string | null } = {},
): Promise<Extract<OpenrouterCard, { kind: "message" }>> {
  const s = setup(options);
  prepare(s.world);
  s.service.start(null);
  await settle();
  s.service.stop();
  const card = s.cards[0];
  if (card?.kind !== "message") throw new Error("a status card was expected");
  return card;
}

describe("OpenrouterService status cards", () => {
  it("gives every kind of status card a headline and a detail, and tells the failures apart", async () => {
    const cards = [
      await firstMessage(() => {}, { key: null }),
      await firstMessage((world) => {
        world.failWith = () => json(401, {});
      }),
      await firstMessage((world) => {
        world.failWith = () => json(403, {});
      }),
      await firstMessage((world) => {
        world.failWith = () => new Error("offline");
      }),
      await firstMessage((world) => {
        world.failWith = () => json(429, {});
      }),
      await firstMessage((world) => {
        world.failWith = () => json(200, { hello: "world" });
      }),
      await firstMessage((world) => {
        world.failWith = () => json(500, {});
      }),
    ];
    expect(cards.map((card) => card.reason)).toEqual([
      "no-credential",
      "unauthorized",
      "forbidden",
      "offline",
      "rate-limited",
      "internal",
      "unresponsive",
    ]);
    for (const card of cards) {
      expect(card.title).not.toBe("");
      expect(card.detail).not.toBe("");
    }
    expect(new Set(cards.map((card) => card.title)).size).toBe(cards.length);
  });
});

/**
 * Run a service whose first request fails and return what it logged.
 * @param failWith how the request fails
 * @returns the logged warnings
 */
async function warningsOf(failWith: () => FetchResponse | Error): Promise<string[]> {
  const s = setup();
  s.world.failWith = failWith;
  s.service.start(null);
  await settle();
  s.service.stop();
  return s.warnings;
}

describe("OpenrouterService log lines", () => {
  it("names the kind, and the HTTP status only when there is one", async () => {
    expect((await warningsOf(() => new Error("offline")))[0]).toMatch(/\(network Error\)/);
    expect((await warningsOf(() => json(429, {})))[0]).toMatch(/\(rate 429\)/);
    expect((await warningsOf(() => json(500, {})))[0]).toMatch(/\(server 500\)/);
    expect((await warningsOf(() => json(401, {})))[0]).toMatch(/\(auth 401\)/);
  });

  it("names an unexpected error, but never logs more than 200 characters of it", async () => {
    const warnings: string[] = [];
    const failing = (message: string) =>
      new OpenrouterService({
        loadKey: () => Promise.reject(new Error(message)),
        fetchFn: () => Promise.reject(new Error("unused")),
        onCard: () => undefined,
        log: { info: () => undefined, notice: () => undefined, warn: (line) => warnings.push(line) },
      });
    const long = failing("x".repeat(1000));
    long.start(null);
    await settle();
    long.stop();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/\(internal: Error: x+\)/);
    expect(warnings[0]!.length).toBeGreaterThan(200);
    expect(warnings[0]!.length).toBeLessThan(300);

    const plain = failing("disk");
    plain.start(null);
    await settle();
    plain.stop();
    expect(warnings[1]).toMatch(/\(internal: Error: disk\)/);
  });
});

describe("OpenrouterService stop and restart details", () => {
  it("aborts the requests that are in flight when it stops", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(null);
    await settle();
    expect(s.signals.length).toBeGreaterThan(0);
    expect(s.signals.some((signal) => signal.aborted)).toBe(false);
    s.service.stop();
    expect(s.signals.every((signal) => signal.aborted)).toBe(true);
    gate.release();
    await settle();
  });

  it("does not leave the old timer behind when it stops", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.stop();
    const loads = s.keyLoads();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.keyLoads()).toBe(loads);
  });

  it("start() while running ends that run first, so its response is remembered for the new one", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(1);
    expect(s.cards).toHaveLength(2);
    s.service.stop();
  });

  it("can refresh a remembered response early after a wake-up", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.stop();
    s.advanceClock(60_000);
    s.service.start(null); // fresh: no request is due for a long time
    await settle();
    expect(s.cycles()).toBe(1);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("keeps only one timer: a refresh after a wake-up replaces the planned poll", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.advanceClock(10 * 60_000);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.cycles()).toBe(2);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.cycles()).toBe(2); // the poll planned before the wake-up is gone
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(3);
    s.service.stop();
  });

  it("does not plan a second request while one is waiting for OpenRouter", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(null);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(MIN_REQUEST_GAP_MS * 2);
    expect(s.cycles()).toBe(1);
    gate.release();
    await settle();
    s.service.stop();
  });
});

describe("OpenrouterService after the system clock was set back", () => {
  const HOUR = 60 * 60_000;

  it("refreshes after a resume within the minimum gap, not an hour later", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.advanceClock(-HOUR);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(MIN_REQUEST_GAP_MS - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("asks again after a restart no later than the poll that was planned", async () => {
    const s = setup();
    s.service.start(null);
    await settle();
    s.service.stop();
    s.advanceClock(-HOUR);
    s.service.start(null);
    await settle();
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });

  it("keeps a rate-limit backoff at its planned length after a resume", async () => {
    const s = setup();
    s.world.failWith = () => json(429, {});
    s.service.start(null);
    await settle();
    s.world.failWith = null;
    s.advanceClock(-HOUR);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_BASE_MS - 1);
    expect(s.cycles()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.cycles()).toBe(2);
    s.service.stop();
  });
});
