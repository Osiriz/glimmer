import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { CUSTOMAPI_DEFAULT_STYLE, CustomapiCardSchema } from "../model";
import type { CustomapiCard, CustomapiData } from "../model";
import { numberDisplay, pathOf, valuesSetup } from "../testData";
import type { Connection } from "../connection";
import {
  CustomapiService,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
} from "./service";

const CONNECTION: Connection = {
  address: "http://192.0.2.1/private",
  login: { type: "header", name: "X-API-Key", value: "token" },
};
const STYLE = CUSTOMAPI_DEFAULT_STYLE;
const SETUP = valuesSetup([{ label: "Secret", path: pathOf("power"), display: numberDisplay("graph") }]);
const INTERVAL = SETUP.intervalS * 1000;

type Answer = FetchResponse | Error;

function answerOf(status: number, body = "{}"): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(body).buffer as ArrayBuffer),
  };
}
const down = () => Object.assign(new Error("x"), { code: "ECONNREFUSED" });

function setup() {
  const world = {
    power: 100,
    answer: null as (() => Answer) | null,
    /** Holds every answer back; the abort is ignored on purpose. */
    hold: null as Promise<void> | null,
  };
  const cards: CustomapiCard[] = [];
  const lines: string[] = [];
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    requests.push({ url, init });
    if (world.hold) await world.hold;
    const answer = world.answer?.() ?? answerOf(200, JSON.stringify({ power: world.power }));
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const service = new CustomapiService({
    fetchFn,
    onCard: (card) => cards.push(CustomapiCardSchema.parse(card)),
    log: {
      info: (line) => lines.push(line),
      notice: (line) => lines.push(line),
      warn: (line) => lines.push(line),
    },
  });
  return { service, world, cards, lines, requests };
}

function data(card: CustomapiCard | undefined): CustomapiData {
  if (card?.body.kind !== "data") throw new Error(`expected values, got ${JSON.stringify(card)}`);
  return card.body;
}
function powerOf(card: CustomapiCard | undefined): string {
  const [first] = data(card).cards;
  const reading = first?.type === "values" ? first.fields[0]?.reading : undefined;
  return reading?.kind === "graph" ? reading.text : "";
}
const reasonOf = (card: CustomapiCard | undefined): string | null =>
  card?.body.kind === "message" ? card.body.reason : null;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function gate(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

let s: ReturnType<typeof setup>;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12) });
  s = setup();
});
afterEach(() => {
  s.service.stop();
  // Nothing may run on after the stop.
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});
const start = (changes: Partial<Connection> = {}, shown = SETUP) =>
  s.service.start({ ...CONNECTION, ...changes }, shown, STYLE);

describe("polling", () => {
  it("shows the first answer at once and asks again after the interval", async () => {
    start();
    await pass(0);
    expect(powerOf(s.cards[0])).toBe("100");
    expect(s.cards[0]?.style).toEqual(STYLE);
    await pass(INTERVAL - 1);
    expect(s.requests).toHaveLength(1);
    s.world.power = 200;
    await pass(1);
    expect(s.requests).toHaveLength(2);
    expect(powerOf(s.cards.at(-1))).toBe("200");
  });

  it("does not publish the same card twice", async () => {
    const figure = valuesSetup([{ label: "x", path: pathOf("power"), display: numberDisplay("figure") }]);
    start({}, figure);
    await pass(INTERVAL * 5);
    expect(s.requests).toHaveLength(6);
    expect(s.cards).toHaveLength(1);
  });

  it("does nothing without a run", () => {
    s.service.stop();
    s.service.refreshSoon();
    s.service.setStyle(STYLE);
    expect(s.requests).toHaveLength(0);
    expect(s.cards).toHaveLength(0);
  });

  it("drops the answer of a run that has ended", async () => {
    const { promise, release } = gate();
    s.world.hold = promise;
    start();
    await pass(0);
    s.service.stop();
    expect(s.requests[0]?.init.signal.aborted).toBe(true);
    release();
    await pass(0);
    expect(s.cards).toHaveLength(0);
  });

  it("drops the failure of a run that has ended", async () => {
    const { promise, release } = gate();
    s.world.hold = promise;
    s.world.answer = down;
    start();
    await pass(0);
    s.service.stop();
    release();
    await pass(0);
    expect(s.cards).toHaveLength(0);
    expect(s.lines).toEqual([]);
  });

  it("changes the colours without a request", async () => {
    start();
    s.service.setStyle({ ...STYLE, hue: 1 });
    expect(s.cards).toHaveLength(0);
    await pass(0);
    s.service.setStyle({ ...STYLE, hue: 200 });
    expect(s.cards.map(({ style }) => style.hue)).toEqual([1, 200]);
    expect(s.requests).toHaveLength(1);
  });

  it("refreshes soon after the system resumed", async () => {
    start();
    await pass(0);
    s.service.refreshSoon();
    await pass(RESUME_DELAY_MS);
    expect(s.requests).toHaveLength(2);
  });
});

describe("the change between content sources", () => {
  it("shows the last answer without a request until the interval is over, with the same graph", async () => {
    start();
    await pass(INTERVAL * 3);
    const before = s.requests.length;
    s.service.stop();
    await pass(INTERVAL / 2);
    start();
    await pass(0);
    expect(s.requests).toHaveLength(before);
    const [card] = data(s.cards.at(-1)).cards;
    const reading = card?.type === "values" ? card.fields[0]?.reading : undefined;
    expect(reading?.kind === "graph" && reading.runs.flat()).toHaveLength(4);
    await pass(INTERVAL / 2);
    expect(s.requests).toHaveLength(before + 1);
  });

  it("asks at once when the last answer is overdue, and does not show the old one", async () => {
    start();
    await pass(0);
    s.service.stop();
    await pass(INTERVAL * 10);
    s.world.power = 300;
    start();
    expect(s.cards).toHaveLength(1);
    await pass(0);
    expect(powerOf(s.cards[1])).toBe("300");
  });

  it("shows an old answer as outdated when the first request fails", async () => {
    start();
    await pass(0);
    s.service.stop();
    await pass(RETRY_MAX_MS * STALE_AFTER_FAILURES + 1);
    s.world.answer = down;
    start();
    await pass(0);
    expect(data(s.cards.at(-1)).stale).toBe(true);
  });

  it("does not call an answer outdated that is not much older than the interval", async () => {
    const slow = { ...SETUP, intervalS: 600 };
    start({}, slow);
    await pass(0);
    s.service.stop();
    await pass(1_000_000);
    s.world.answer = down;
    start({}, slow);
    await pass(0);
    expect(s.cards).toHaveLength(2);
    expect(data(s.cards.at(-1)).stale).toBe(false);
  });

  it("starts anew with another address, login or interval and after a save", async () => {
    start();
    await pass(0);
    start({ address: "http://192.0.2.2/" });
    await pass(0);
    start({ login: { type: "none" } });
    await pass(0);
    start({ login: { type: "none" } }, { ...SETUP, intervalS: 60 });
    await pass(0);
    expect(s.requests).toHaveLength(4);
    s.service.stop();
    s.service.forget();
    start({ login: { type: "none" } }, { ...SETUP, intervalS: 60 });
    await pass(0);
    expect(s.requests).toHaveLength(5);
  });

  it("shows other cards of the same answer without a request", async () => {
    start();
    await pass(0);
    start({}, valuesSetup([{ label: "x", path: pathOf("none"), display: { kind: "text" } }]));
    await pass(0);
    expect(s.requests).toHaveLength(1);
    expect(s.cards).toHaveLength(2);
  });
});

describe("failures", () => {
  it("stops asking after a refused login until it is saved again", async () => {
    s.world.answer = () => answerOf(401);
    start();
    await pass(INTERVAL * 20);
    expect(s.requests).toHaveLength(1);
    expect(reasonOf(s.cards[0])).toBe("unauthorized");
    s.service.refreshSoon();
    s.service.stop();
    start();
    await pass(INTERVAL * 20);
    expect(s.requests).toHaveLength(1);
    expect(s.cards.map(reasonOf)).toEqual(["unauthorized", "unauthorized"]);
    s.world.answer = null;
    s.service.stop();
    s.service.forget();
    start();
    await pass(0);
    expect(s.requests).toHaveLength(2);
    expect(powerOf(s.cards.at(-1))).toBe("100");
  });

  it("asks again when a sample of the same address and login was answered", async () => {
    s.service.loginAccepted();
    s.world.answer = () => answerOf(403);
    start();
    await pass(0);
    s.service.stop();
    s.world.answer = null;
    s.service.loginAccepted();
    start();
    await pass(0);
    expect(s.requests).toHaveLength(2);
    expect(powerOf(s.cards.at(-1))).toBe("100");
  });

  it("goes on at once when the login is accepted while the refusal is on the display", async () => {
    s.world.answer = () => answerOf(403);
    start();
    await pass(0);
    s.world.answer = null;
    s.service.loginAccepted();
    await pass(0);
    expect(powerOf(s.cards.at(-1))).toBe("100");
    // Without a refusal there is nothing to do.
    s.service.loginAccepted();
    await pass(0);
    expect(s.requests).toHaveLength(2);
  });

  it("replaces the values when the login is refused later", async () => {
    start();
    await pass(0);
    s.world.answer = () => answerOf(403);
    await pass(INTERVAL);
    expect(reasonOf(s.cards.at(-1))).toBe("unauthorized");
  });

  it.each<[string, () => Answer, string]>([
    ["no answer", down, "offline"],
    [
      "an untrusted certificate",
      () => Object.assign(new Error("x"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }),
      "offline",
    ],
    ["404", () => answerOf(404), "not-found"],
    ["429", () => answerOf(429), "rate-limited"],
    ["500", () => answerOf(500), "unresponsive"],
    ["a web page", () => answerOf(200, "<html></html>"), "unsupported"],
    ["no data", () => answerOf(200, "hello"), "unsupported"],
    ["too much", () => answerOf(200, "<a>".repeat(100)), "unsupported"],
  ])("says why there is nothing to show: %s", async (_what, answer, reason) => {
    s.world.answer = answer;
    start();
    await pass(0);
    expect(reasonOf(s.cards[0])).toBe(reason);
    expect(s.requests).toHaveLength(1);
    s.world.answer = null;
    await pass(RETRY_MAX_MS);
    expect(powerOf(s.cards.at(-1))).toBe("100");
  });

  it("says that a certificate is the problem", async () => {
    s.world.answer = down;
    start();
    await pass(0);
    s.world.answer = () => Object.assign(new Error("x"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" });
    await pass(RETRY_BASE_MS);
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]?.body).not.toEqual(s.cards[0]?.body);
  });

  it("goes on after an error of its own", async () => {
    s.world.answer = () => ({
      ...answerOf(200),
      headers: {
        get: (name) => {
          if (name === "content-type") throw new TypeError("secret");
          return null;
        },
      },
    });
    start();
    await pass(0);
    expect(reasonOf(s.cards[0])).toBe("internal");
    expect(s.lines.join("\n")).not.toContain("secret");
    s.world.answer = null;
    await pass(RETRY_MAX_MS);
    expect(powerOf(s.cards.at(-1))).toBe("100");
  });

  it("asks less often while it fails", async () => {
    s.world.answer = down;
    start();
    await pass(0);
    await pass(RETRY_BASE_MS);
    expect(s.requests).toHaveLength(2);
    await pass(RETRY_BASE_MS);
    expect(s.requests).toHaveLength(2);
    await pass(RETRY_BASE_MS);
    expect(s.requests).toHaveLength(3);
  });

  it("waits longest after too many requests", async () => {
    s.world.answer = () => answerOf(429);
    start();
    await pass(RETRY_MAX_MS - 1);
    expect(s.requests).toHaveLength(1);
    await pass(1);
    expect(s.requests).toHaveLength(2);
  });

  it("waits the whole interval after too many requests when it is longer", async () => {
    s.world.answer = () => answerOf(429);
    start({}, { ...SETUP, intervalS: 600 });
    await pass(599_999);
    expect(s.requests).toHaveLength(1);
    await pass(1);
    expect(s.requests).toHaveLength(2);
  });

  it("marks the values with the third failure in a row, and counts anew after an answer", async () => {
    start();
    await pass(0);
    s.world.answer = down;
    await pass(INTERVAL + RETRY_BASE_MS);
    expect(s.requests).toHaveLength(3);
    s.world.answer = null;
    await pass(RETRY_BASE_MS * 2);
    s.world.answer = down;
    await pass(INTERVAL + RETRY_BASE_MS);
    expect(s.requests).toHaveLength(6);
    expect(data(s.cards.at(-1)).stale).toBe(false);
    await pass(RETRY_BASE_MS * 2);
    expect(s.requests).toHaveLength(7);
    expect(data(s.cards.at(-1)).stale).toBe(true);
  });

  it("keeps the values and marks them after some failures", async () => {
    start();
    await pass(0);
    s.world.answer = down;
    await pass(INTERVAL);
    expect(s.cards).toHaveLength(1);
    await pass(RETRY_MAX_MS * STALE_AFTER_FAILURES);
    expect(data(s.cards.at(-1)).stale).toBe(true);
    s.world.answer = null;
    await pass(RETRY_MAX_MS);
    expect(data(s.cards.at(-1)).stale).toBe(false);
  });

  it("logs no address, login, name or value", async () => {
    s.world.answer = down;
    start();
    await pass(RETRY_MAX_MS);
    s.world.answer = () => answerOf(500, "secret");
    await pass(RETRY_MAX_MS);
    s.world.answer = null;
    await pass(RETRY_MAX_MS);
    expect(s.lines.length).toBeGreaterThan(0);
    expect(s.lines.join("\n")).not.toMatch(/192\.0|private|token|secret|power/i);
  });
});
