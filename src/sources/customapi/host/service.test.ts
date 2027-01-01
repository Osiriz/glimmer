import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { CUSTOMAPI_DEFAULT_STYLE, CustomapiCardSchema } from "../model";
import type { CustomapiCard, CustomapiData } from "../model";
import { numberDisplay, pathOf, valuesSetup, entriesDisplay } from "../testData";
import type { Connection } from "../connection";
import {
  CustomapiService,
  REBUILD_MS,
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
  const reading = first?.fields[0]?.reading;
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
  s.service.start("main", { ...CONNECTION, ...changes }, shown, STYLE, 0);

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
    s.service.setStyle(STYLE, 0);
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
    s.service.setStyle({ ...STYLE, hue: 1 }, 0);
    expect(s.cards).toHaveLength(0);
    await pass(0);
    s.service.setStyle({ ...STYLE, hue: 200 }, 1);
    expect(s.cards.map(({ style }) => style.hue)).toEqual([1, 200]);
    expect(s.cards.map(({ roundSection }) => roundSection)).toEqual([0, 1]);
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
    const reading = card?.fields[0]?.reading;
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

  it("shows the failure again until the next request when there never was an answer", async () => {
    s.world.answer = () => answerOf(503);
    start();
    await pass(0);
    s.service.stop();
    start();
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]).toEqual(s.cards[0]);
    expect(reasonOf(s.cards[1])).toBe("unresponsive");
    expect(s.requests).toHaveLength(1);
  });

  it("shows nothing while the first request is still to come", async () => {
    start();
    s.service.refreshSoon();
    s.service.stop();
    start();
    expect(s.cards).toHaveLength(0);
    await pass(RESUME_DELAY_MS);
    expect(s.requests).toHaveLength(1);
    expect(powerOf(s.cards[0])).toBe("100");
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
    s.service.forget("main");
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

describe("two cards", () => {
  const OTHER: Connection = { address: "http://192.0.2.9/other", login: { type: "none" } };

  it("keep their last answer and graph apart, so a change between them asks no more often", async () => {
    start();
    await pass(0);
    s.world.power = 7;
    s.service.start("00000001", OTHER, SETUP, STYLE, 0);
    await pass(0);
    expect(powerOf(s.cards.at(-1))).toBe("7");
    start();
    await pass(0);
    expect(powerOf(s.cards.at(-1))).toBe("100");
    expect(s.requests.map(({ url }) => url)).toEqual([CONNECTION.address, OTHER.address]);
    // The login goes only to the address it was saved with.
    expect(JSON.stringify(s.requests[1])).not.toContain("token");
  });

  it("have a refused login each", async () => {
    s.world.answer = () => answerOf(401);
    start();
    await pass(0);
    s.world.answer = null;
    s.service.start("00000001", { ...CONNECTION, address: OTHER.address }, SETUP, STYLE, 0);
    await pass(0);
    expect(powerOf(s.cards.at(-1))).toBe("100");
    // An answer for the other card says nothing about this one, and does not disturb the one that runs.
    s.service.sampleAnswered("00000001");
    s.service.forget("00000001");
    start();
    await pass(INTERVAL);
    expect(reasonOf(s.cards.at(-1))).toBe("unauthorized");
    expect(s.requests).toHaveLength(2);
  });

  it("go on when a sample ends the wait of the one that is not on the display", async () => {
    s.world.answer = () => answerOf(401);
    start();
    await pass(0);
    s.world.answer = null;
    s.service.start("00000001", OTHER, SETUP, STYLE, 0);
    await pass(0);
    const shown = s.cards.length;
    s.service.sampleAnswered("main");
    await pass(0);
    expect(s.cards).toHaveLength(shown);
    expect(s.requests).toHaveLength(2);
    start();
    await pass(0);
    expect(powerOf(s.cards.at(-1))).toBe("100");
  });
});

describe("a sample of a card that is not on the display", () => {
  it("leaves the card on the display running", async () => {
    s.world.answer = () => down();
    start();
    await pass(0);
    s.world.answer = null;
    s.service.start("00000001", CONNECTION, SETUP, STYLE, 0);
    await pass(0);
    const asked = s.requests.length;
    s.service.sampleAnswered("main");
    await pass(INTERVAL);
    expect(s.requests).toHaveLength(asked + 1);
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
    s.service.forget("main");
    start();
    await pass(0);
    expect(s.requests).toHaveLength(2);
    expect(powerOf(s.cards.at(-1))).toBe("100");
  });

  it("asks again when a sample of the same address and login was answered", async () => {
    s.service.sampleAnswered("main");
    s.world.answer = () => answerOf(403);
    start();
    await pass(0);
    s.service.stop();
    s.world.answer = null;
    s.service.sampleAnswered("main");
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
    s.service.sampleAnswered("main");
    await pass(0);
    expect(powerOf(s.cards.at(-1))).toBe("100");
    // Without a refusal there is nothing to do.
    s.service.sampleAnswered("main");
    await pass(0);
    expect(s.requests).toHaveLength(2);
  });

  it("ends the wait after a failure when a sample was answered, and keeps the graph", async () => {
    start();
    await pass(0);
    s.world.answer = () => answerOf(503);
    await pass(INTERVAL);
    s.world.answer = null;
    s.world.power = 300;
    s.service.sampleAnswered("main");
    await pass(0);
    expect(s.requests).toHaveLength(3);
    const [card] = data(s.cards.at(-1)).cards;
    const reading = card?.fields[0]?.reading;
    expect(reading?.kind === "graph" && reading.runs.flat()).toHaveLength(2);
  });

  it("ends the wait after a failure also while another source is on the display", async () => {
    s.world.answer = () => answerOf(503);
    start();
    await pass(0);
    s.service.stop();
    s.world.answer = null;
    s.service.sampleAnswered("main");
    // A second sample changes nothing.
    s.service.sampleAnswered("main");
    await pass(INTERVAL);
    expect(s.requests).toHaveLength(1);
    start();
    await pass(0);
    expect(powerOf(s.cards.at(-1))).toBe("100");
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

const gone = () => answerOf(200, '{"error":"down"}');
const titleOf = (card: CustomapiCard | undefined) => (card?.body.kind === "message" ? card.body.title : null);

describe("an answer without the picked values", () => {
  it("is a failure: an error card at once, one line in the log and no graph point", async () => {
    s.world.answer = gone;
    start();
    await pass(0);
    expect(reasonOf(s.cards[0])).toBe("unsupported");
    await pass(RETRY_MAX_MS * 3);
    expect(s.cards).toHaveLength(1);
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toContain("mismatch");
    s.world.answer = null;
    await pass(RETRY_MAX_MS);
    expect(data(s.cards.at(-1)).cards).toHaveLength(1);
  });

  it("keeps the old values at first and replaces them by the error card then", async () => {
    start();
    await pass(0);
    s.world.answer = gone;
    await pass(INTERVAL * 2);
    expect(s.requests).toHaveLength(3);
    expect(s.cards).toHaveLength(1);
    await pass(INTERVAL);
    expect(s.requests).toHaveLength(4);
    expect(reasonOf(s.cards.at(-1))).toBe("unsupported");
    // Also after another source was on the display.
    s.service.stop();
    start();
    expect(reasonOf(s.cards.at(-1))).toBe("unsupported");
    expect(s.requests).toHaveLength(4);
    // The values that are gone do not come back with another failure.
    s.world.answer = down;
    await pass(RETRY_MAX_MS);
    expect(reasonOf(s.cards.at(-1))).toBe("offline");
  });

  it("does not ask sooner for the same values when the card is shown again", async () => {
    s.world.answer = gone;
    start();
    await pass(0);
    s.service.stop();
    start();
    await pass(0);
    expect(s.requests).toHaveLength(1);
  });

  it("asks at once when other values were picked", async () => {
    s.world.answer = () => answerOf(200, '{"other":1}');
    start();
    await pass(0);
    s.service.stop();
    start({}, valuesSetup([{ label: "x", path: pathOf("other"), display: { kind: "text" } }]));
    await pass(0);
    expect(s.requests).toHaveLength(2);
    expect(data(s.cards.at(-1)).stale).toBe(false);
  });

  it("keeps counting its failures when other values are picked", async () => {
    start();
    await pass(0);
    s.world.answer = () => answerOf(200, "{}");
    await pass(INTERVAL * 2);
    expect(data(s.cards.at(-1)).stale).toBe(false);
    s.service.stop();
    const other = valuesSetup([{ label: "x", path: pathOf("load"), display: numberDisplay("figure") }]);
    start({}, other);
    await pass(0);
    // The third failure in a row: the old values are not those of this card any more.
    expect(reasonOf(s.cards.at(-1))).toBe("unsupported");
  });

  it("is not an empty XML list", async () => {
    s.world.answer = () => answerOf(200, '<jobs total="0"/>');
    start({}, valuesSetup([{ label: "Jobs", path: pathOf("job"), display: entriesDisplay() }]));
    await pass(0);
    const [card] = data(s.cards[0]).cards;
    expect(card?.fields[0]?.reading).toMatchObject({ kind: "entries", total: 0 });
  });

  it("shows the status in the card of a server error", async () => {
    s.world.answer = () => answerOf(503);
    start();
    await pass(0);
    expect(titleOf(s.cards[0])).toContain("503");
  });
});

describe("a refusal without a login", () => {
  it.each([
    [401, "unauthorized"],
    [403, "forbidden"],
  ])("goes on after %s", async (status, reason) => {
    s.world.answer = () => answerOf(status);
    start({ login: { type: "none" } });
    await pass(0);
    expect(reasonOf(s.cards[0])).toBe(reason);
    s.world.answer = null;
    await pass(INTERVAL);
    expect(s.requests).toHaveLength(2);
    expect(powerOf(s.cards.at(-1))).toBe("100");
  });

  it("says in the log that a refused login ends the requests", async () => {
    s.world.answer = () => answerOf(401);
    start();
    await pass(0);
    expect(s.lines[0]).toContain("stopped");
    s.service.stop();
    s.service.forget("main");
    s.lines.length = 0;
    start({ login: { type: "none" } });
    await pass(0);
    expect(s.lines[0]).not.toContain("stopped");
  });
});

const redirect = () => new TypeError("fetch failed", { cause: new Error("unexpected redirect") });

const limited = (retryAfter: string): FetchResponse => ({
  ...answerOf(429),
  headers: { get: (name) => (name === "retry-after" ? retryAfter : null) },
});

describe("the pace after a failure", () => {
  const slow = { ...SETUP, intervalS: 600 };

  it.each<[string, () => Answer]>([
    ["an error status", () => answerOf(500)],
    ["a web page", () => answerOf(200, "<html></html>")],
    ["an answer without the values", () => answerOf(200, "{}")],
    ["a redirect", redirect],
  ])("is not faster than the interval when the API answered: %s", async (_what, answer) => {
    s.world.answer = answer;
    start({}, slow);
    await pass(599_999);
    expect(s.requests).toHaveLength(1);
    await pass(1);
    expect(s.requests).toHaveLength(2);
  });

  it("is faster when there was no answer", async () => {
    s.world.answer = down;
    start({}, slow);
    await pass(RETRY_BASE_MS);
    expect(s.requests).toHaveLength(2);
  });

  it("says that the address redirects", async () => {
    s.world.answer = redirect;
    start();
    await pass(0);
    expect(reasonOf(s.cards[0])).toBe("unsupported");
    expect(s.lines[0]).toContain("redirect");
  });

  it.each([
    ["600", 600_000],
    ["5", RETRY_MAX_MS],
    ["999999999", 86_400_000],
  ])("waits as long as Retry-After %s asks, within its bounds", async (header, wait) => {
    s.world.answer = () => limited(header);
    start();
    await pass(wait - 1);
    expect(s.requests).toHaveLength(1);
    await pass(1);
    expect(s.requests).toHaveLength(2);
  });
});

const field = (name: string) => ({ label: name, path: pathOf(name), display: numberDisplay("graph") });

describe("a graph that was added", () => {
  it("starts with the value of the remembered answer, without a second point for the others", async () => {
    s.world.answer = () => answerOf(200, '{"power":1,"load":2}');
    start({}, valuesSetup([field("power")]));
    await pass(0);
    s.service.stop();
    start({}, valuesSetup([field("power"), field("load")]));
    const [card] = data(s.cards.at(-1)).cards;
    const runs = card?.fields.map(({ reading }) => reading.kind === "graph" && reading.runs.flat().length);
    expect(runs).toEqual([1, 1]);
    expect(s.requests).toHaveLength(1);
  });
});

const totalOf = (card: CustomapiCard | undefined): unknown => {
  const reading = data(card).cards[0]?.fields[0]?.reading;
  return reading?.kind === "entries" && reading.total;
};

describe("a condition that goes by the time", () => {
  const filters = [{ path: pathOf("at"), op: "future", value: "" } as const];
  const trains = { label: "", path: pathOf("trains"), display: entriesDisplay({ filters }) };
  it("is checked between the requests as well", async () => {
    const at = new Date(Date.now() + REBUILD_MS * 1.5).toISOString();
    s.world.answer = () => answerOf(200, JSON.stringify({ trains: [{ name: "a", at }] }));
    start({}, valuesSetup([trains], 3600));
    await pass(REBUILD_MS);
    expect(s.cards.map(totalOf)).toEqual([1]);
    await pass(REBUILD_MS);
    expect(s.cards.map(totalOf)).toEqual([1, 0]);
    expect(s.requests).toHaveLength(1);
  });

  it("is checked during a long wait after a failure, also with a short interval", async () => {
    const at = new Date(Date.now() + REBUILD_MS * 4).toISOString();
    s.world.answer = () => answerOf(200, JSON.stringify({ trains: [{ name: "a", at }] }));
    start({}, valuesSetup([trains], 10));
    await pass(0);
    s.world.answer = () => limited("3600");
    await pass(REBUILD_MS * 5);
    expect(totalOf(s.cards.at(-1) as CustomapiCard)).toBe(0);
    expect(s.requests).toHaveLength(2);
  });

  it("leaves an error on the display alone", async () => {
    s.world.answer = () => answerOf(404);
    start({}, valuesSetup([trains], 3600));
    await pass(REBUILD_MS * 2);
    expect(s.cards).toHaveLength(1);
    expect(reasonOf(s.cards[0])).not.toBeNull();
  });
});

describe("what a mistake in a condition of the service would change", () => {
  it("builds nothing again between two requests when nothing on the card goes by the time", async () => {
    start({}, { ...SETUP, intervalS: 600 });
    await pass(599_000);
    expect(s.cards).toHaveLength(1);
  });

  it("does not ask a refused login again after a resume", async () => {
    s.world.answer = () => answerOf(401);
    start();
    await pass(0);
    s.service.refreshSoon();
    await pass(RESUME_DELAY_MS);
    expect(s.requests).toHaveLength(1);
  });

  it("does not call an answer of a short interval outdated after a short absence", async () => {
    const fast = { ...SETUP, intervalS: 2 };
    start({}, fast);
    await pass(0);
    s.service.stop();
    await pass(RETRY_MAX_MS);
    s.world.answer = down;
    start({}, fast);
    await pass(0);
    expect(data(s.cards.at(-1)).stale).toBe(false);
  });
});

describe("a long wait", () => {
  it("marks the values as outdated at once when the API asks for it", async () => {
    start();
    await pass(0);
    s.world.answer = () => limited("3600");
    await pass(INTERVAL);
    expect(data(s.cards.at(-1)).stale).toBe(true);
  });
});
