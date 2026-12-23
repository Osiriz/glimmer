import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeatherCardSchema } from "../model";
import type { ForecastCard, WeatherCard, WeatherLocation } from "../model";
import type { FetchLike, FetchResponse } from "../../../core/http";
import {
  POLL_INTERVAL_MS,
  RATE_LIMIT_BASE_MS,
  RATE_LIMIT_MAX_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
  WeatherService,
} from "./service";

// Obviously fake coordinates with a distinctive digit run that must never show up in cards or logs.
const LOCATION: WeatherLocation = {
  latitude: 48.8584,
  longitude: 2.2945,
  timeZone: "Europe/Paris",
  name: "Paris",
};
const COORDINATE_DIGITS = ["48.85", "2.29", "8584", "2945"];

function json(status: number, body: unknown): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(body)).buffer),
  };
}

const body = (temp: number) => ({
  utc_offset_seconds: 3600,
  current: {
    time: "2026-12-06T10:15",
    temperature_2m: temp,
    apparent_temperature: temp - 3,
    weather_code: 3,
    is_day: 1,
    wind_gusts_10m: 10,
  },
});

interface World {
  temp: number;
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

function setup() {
  const world: World = { temp: 6, failWith: null, hold: null };
  const cards: WeatherCard[] = [];
  const warnings: string[] = [];
  const urls: string[] = [];
  let requests = 0;
  let clock = 1_000_000;

  const fetchFn: FetchLike = async (url) => {
    requests++;
    urls.push(url);
    if (world.hold) await world.hold;
    if (world.failWith) {
      const failure = world.failWith();
      return failure instanceof Error ? Promise.reject(failure) : Promise.resolve(failure);
    }
    return json(200, body(world.temp));
  };
  const service = new WeatherService({
    fetchFn,
    onCard: (card) => cards.push(WeatherCardSchema.parse(card)),
    log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    now: () => clock,
  });
  return {
    service,
    world,
    cards,
    warnings,
    urls,
    requests: () => requests,
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

const forecast = (card: WeatherCard | undefined): ForecastCard => {
  if (card?.kind !== "forecast") throw new Error(`expected a forecast card, got ${JSON.stringify(card)}`);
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

describe("WeatherService polling", () => {
  it("publishes the first card right away and polls every thirty minutes", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(1);
    expect(forecast(s.cards[0]).current.tempC).toBe(6);
    expect(forecast(s.cards[0]).stale).toBe(false);
    expect(forecast(s.cards[0]).label).toBe("Paris");
    expect(new URL(s.urls[0]!).host).toBe("api.open-meteo.com");

    s.world.temp = 9;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    expect(forecast(s.cards[1]).current.tempC).toBe(9);
    s.service.stop();
  });

  it("does not publish an unchanged card again", async () => {
    const s = setup();
    s.service.start(LOCATION);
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
    s.service.start(LOCATION);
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
    const service = new WeatherService({
      fetchFn: async (_url, init) => {
        signal = init.signal;
        await gate.promise;
        return json(200, body(1));
      },
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(LOCATION);
    await settle();
    expect(signal?.aborted).toBe(false);
    service.stop();
    expect(signal?.aborted).toBe(true);
    gate.release();
    await settle();
  });

  it("stop() without a run is harmless and a restart uses the new location", async () => {
    const s = setup();
    s.service.stop();
    s.service.start(LOCATION);
    s.service.start({ latitude: -33.9, longitude: 151.2, timeZone: "Australia/Sydney", name: "Sydney" });
    await settle();
    expect(s.requests()).toBe(1);
    const params = new URL(s.urls[0]!).searchParams;
    expect(params.get("latitude")).toBe("-33.9");
    expect(params.get("timezone")).toBe("Australia/Sydney");
    expect(forecast(s.cards[0]).label).toBe("Sydney");
    s.service.stop();
  });

  it("works with the real clock when none is injected", async () => {
    const cards: WeatherCard[] = [];
    const service = new WeatherService({
      fetchFn: () => Promise.resolve(json(200, body(1))),
      onCard: (card) => cards.push(WeatherCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(LOCATION);
    await settle();
    expect(cards).toHaveLength(1);
    service.stop();
  });
});

describe("WeatherService failures", () => {
  it("shows a message when the very first request fails, then retries with doubling backoff up to the cap", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(LOCATION);
    await settle();
    expect(s.cards[0]).toMatchObject({ kind: "message", reason: "offline" });

    // 1, 2, 4, 8, 15 min (cap).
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
    // The same failure kind is logged once; the unchanged message card is not republished.
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toContain("network");
    expect(s.cards).toHaveLength(1);

    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(forecast(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
  });

  it.each([
    ["server", () => json(503, {}), "unresponsive", "503"],
    ["request", () => json(400, {}), "internal", "400"],
    ["shape", () => json(200, { hello: "world" }), "internal", "200"],
    ["rate", () => json(429, {}), "rate-limited", "429"],
  ])(
    "maps a %s failure before the first data to its message reason",
    async (kind, failWith, reason, status) => {
      const s = setup();
      s.world.failWith = failWith;
      s.service.start(LOCATION);
      await settle();
      expect(s.cards[0]).toMatchObject({ kind: "message", reason });
      expect(s.warnings).toHaveLength(1);
      expect(s.warnings[0]).toContain(kind);
      expect(s.warnings[0]).toContain(status);
      s.service.stop();
    },
  );

  it("keeps the last forecast silently and marks it outdated after the configured number of failures", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    // Failure 1 of STALE_AFTER_FAILURES: the card stays as it is (no flapping on a hiccup).
    expect(STALE_AFTER_FAILURES).toBe(2);
    expect(s.cards).toHaveLength(1);
    expect(forecast(s.cards[0]).stale).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.cards).toHaveLength(2);
    expect(forecast(s.cards[1])).toMatchObject({ stale: true, current: { tempC: 6 }, label: "Paris" });

    // Further failures do not republish the same stale card.
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 3);
    expect(s.cards).toHaveLength(2);

    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(forecast(s.cards.at(-1)).stale).toBe(false);
    expect(s.cards).toHaveLength(3);
    s.service.stop();
  });

  it("backs off for at least five minutes after a rate limit, doubling up to the cap", async () => {
    const s = setup();
    s.world.failWith = () => json(429, {});
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_BASE_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_BASE_MS * 2 - 1);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(3);
    // 5, 10, 20 -> capped at 30 minutes.
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_BASE_MS * 4);
    expect(s.requests()).toBe(4);
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_MAX_MS - 1);
    expect(s.requests()).toBe(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(5);
    s.service.stop();
  });

  it("logs an unexpected (non-API) error as an internal failure without its message", async () => {
    const warnings: string[] = [];
    const cards: WeatherCard[] = [];
    const response: FetchResponse = {
      ...json(200, {}),
      get status(): number {
        throw new Error(`broken ${COORDINATE_DIGITS.join(" ")}`);
      },
    };
    const service = new WeatherService({
      fetchFn: () => Promise.resolve(response),
      onCard: (card) => cards.push(WeatherCardSchema.parse(card)),
      log: { info: () => undefined, notice: () => undefined, warn: (m) => warnings.push(m) },
    });
    service.start(LOCATION);
    await settle();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("internal");
    expect(warnings[0]).not.toContain("broken");
    expect(cards[0]).toMatchObject({ kind: "message", reason: "internal" });
    service.stop();
  });

  it("reports the same failure again after a success in between", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(LOCATION);
    await settle();
    expect(s.warnings).toHaveLength(1);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("counts the failures and their waits from the start again after a success", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(LOCATION);
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2);
    expect(s.requests()).toBe(3);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.requests()).toBe(4);
    // The first failure of a new outage: the forecast stays current, and the retry comes after the shortest wait.
    expect(forecast(s.cards.at(-1)).stale).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.requests()).toBe(5);
    s.service.stop();
  });

  it("restarts the backoff small when the failure kind changes", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(LOCATION);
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
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    gate.release();
    await settle();
    expect(s.cards).toHaveLength(0);
    expect(s.warnings).toHaveLength(0);
  });

  it("never puts the coordinates into cards or logs", async () => {
    const failing = setup();
    failing.world.failWith = () => new Error(`${COORDINATE_DIGITS.join(" ")} ${LOCATION.latitude}`);
    failing.service.start(LOCATION);
    await settle();
    failing.service.stop();

    const stale = setup();
    stale.service.start(LOCATION);
    await settle();
    stale.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS + RETRY_BASE_MS);
    stale.service.stop();
    expect(stale.cards).toHaveLength(2);

    for (const s of [failing, stale]) {
      const texts = JSON.stringify([s.cards, s.warnings]);
      for (const digits of COORDINATE_DIGITS) expect(texts).not.toContain(digits);
    }
  });
});

describe("WeatherService.refreshSoon", () => {
  it("does nothing without a run or while a request is in flight", async () => {
    const s = setup();
    s.service.refreshSoon();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(LOCATION);
    await settle();
    s.service.refreshSoon();
    gate.release();
    await settle();
    expect(s.requests()).toBe(1);
    s.service.stop();
  });

  it("refreshes after five seconds, ahead of the normal poll", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });

  it("does not cut a running backoff short", async () => {
    const s = setup();
    s.world.failWith = () => json(429, {});
    s.service.start(LOCATION);
    await settle();
    // The retry is due RATE_LIMIT_BASE_MS after the first request; half of it has passed.
    s.advanceClock(RATE_LIMIT_BASE_MS / 2);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_BASE_MS / 2 - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });

  it("refreshes soon once the backoff has expired", async () => {
    const s = setup();
    s.world.failWith = () => json(500, {});
    s.service.start(LOCATION);
    await settle();
    s.advanceClock(RETRY_MAX_MS * 2);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });
});

describe("WeatherService restart (Content Source Switcher)", () => {
  it("shows the last forecast at once and sends no request while it is fresh", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    s.advanceClock(5 * 60_000);
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(1);
    expect(s.cards).toHaveLength(2);
    expect(forecast(s.cards[1]).stale).toBe(false);

    // The next refresh stays due at the original time.
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 5 * 60_000 - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });

  it("asks again at once when the poll interval has passed", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    s.advanceClock(POLL_INTERVAL_MS);
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(2);
    s.service.stop();
  });

  it("shows the outdated forecast at once when the first request after a restart fails", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    s.advanceClock(POLL_INTERVAL_MS); // the remembered forecast has expired
    s.world.failWith = () => json(500, {});
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(2);
    expect(forecast(s.cards.at(-1)).stale).toBe(true);
    s.service.stop();
  });

  it("does not reuse a forecast of another place", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    s.service.start({ ...LOCATION, latitude: 52.52, name: "Berlin" });
    await settle();
    expect(s.requests()).toBe(2);
    expect(forecast(s.cards.at(-1)).label).toBe("Berlin");
    s.service.stop();
  });

  it("keeps an expired forecast as the outdated fallback when the first request fails", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    s.advanceClock(POLL_INTERVAL_MS);
    s.world.failWith = () => json(500, {});
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(2);
    // One failure: the forecast is kept without a message card (outdated only after STALE_AFTER_FAILURES).
    expect(s.cards.every((card) => card.kind === "forecast")).toBe(true);
    s.service.stop();
  });

  it("restores the outdated state and the backoff of a forecast that was failing when the mode was left", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    for (let failure = 1; failure < STALE_AFTER_FAILURES; failure++) {
      await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2 ** (failure - 1));
    }
    expect(forecast(s.cards.at(-1)).stale).toBe(true);
    const requests = s.requests();
    s.service.stop();
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(requests);
    expect(forecast(s.cards.at(-1)).stale).toBe(true);
    s.service.stop();
  });
});

describe("survivors of the mutation run", () => {
  it("replaces the pending poll when it refreshes soon, so the old one cannot run as well", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(2);
    // The old poll would be due POLL_INTERVAL_MS after the start; the new one is that long after the refresh.
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - RESUME_DELAY_MS);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(3);
    s.service.stop();
  });

  it("does not start a second request for a resume while one is in flight", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(1);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS * 2);
    expect(s.requests()).toBe(1);
    s.world.hold = null;
    gate.release();
    await settle();
    s.service.stop();
  });

  it("stop() removes the pending poll of a run that has finished its request", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.requests()).toBe(1);
  });

  it("reports an outage once over several starts, and anew for another place", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(LOCATION);
    await settle();
    s.service.start(LOCATION);
    await settle();
    expect(s.warnings).toHaveLength(1);
    s.service.start({ ...LOCATION, latitude: 1 });
    await settle();
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("logs a failure without a status with its kind and cause", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(LOCATION);
    await settle();
    expect(s.warnings[0]).toContain("(network Error)");
    s.service.stop();
  });

  it("gives every message card a title and a text", async () => {
    const failures: (() => FetchResponse | Error)[] = [
      () => new Error("offline"),
      () => json(429, {}),
      () => json(200, { hello: "world" }),
      () => json(503, {}),
    ];
    const cards: WeatherCard[] = [];
    for (const failWith of failures) {
      const s = setup();
      s.world.failWith = failWith;
      s.service.start(LOCATION);
      await settle();
      s.service.stop();
      cards.push(...s.cards);
    }
    expect(new Set(cards.map((card) => (card.kind === "message" ? card.reason : ""))).size).toBe(4);
    for (const card of cards) {
      if (card.kind !== "message") throw new Error("expected a message card");
      expect(card.title.trim()).not.toBe("");
      expect(card.detail.trim()).not.toBe("");
    }
  });
});

describe("WeatherService after the system clock was set back", () => {
  const HOUR = 60 * 60_000;

  it("keeps a backoff at its planned length after a resume", async () => {
    const s = setup();
    s.world.failWith = () => json(429, {});
    s.service.start(LOCATION);
    await settle();
    s.world.failWith = null;
    s.advanceClock(-HOUR);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_BASE_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });

  it("asks again after a restart no later than the refresh that was planned", async () => {
    const s = setup();
    s.service.start(LOCATION);
    await settle();
    s.service.stop();
    s.advanceClock(-HOUR);
    s.service.start(LOCATION);
    await settle();
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    s.service.stop();
  });
});
