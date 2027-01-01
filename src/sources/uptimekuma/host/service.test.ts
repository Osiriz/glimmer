import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { UPTIMEKUMA_PAGE_INTERVAL_MS, UPTIMEKUMA_POLL_INTERVAL_MS } from "../intervals";
import { UPTIMEKUMA_DEFAULT_STYLE, UptimekumaCardSchema } from "../model";
import type { UptimekumaCard, UptimekumaStatus } from "../model";
import {
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
  UptimekumaService,
} from "./service";

const ADDRESS = { origin: "http://192.0.2.1:3001", slug: "private-slug" };
const STYLE = UPTIMEKUMA_DEFAULT_STYLE;
const START = Date.UTC(2026, 11, 25, 12);

type Answer = FetchResponse | Error;

function json(code: number, body: unknown = {}, date: string | null = null): FetchResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer;
  return {
    ok: code >= 200 && code < 300,
    status: code,
    headers: { get: (name) => (name === "date" ? date : null) },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(bytes),
  };
}
const down = () => Object.assign(new Error("x"), { code: "ECONNREFUSED" });
const timeout = () => new DOMException("x", "TimeoutError");

function setup() {
  const world = {
    /** The monitors on the page. */
    listed: [1, 2],
    /** The monitors with checks. */
    checked: [1, 2],
    /** How far the clock of the server is ahead; null: it does not say its time. */
    aheadMs: 0 as number | null,
    /** The state of monitor 1. */
    state: 1,
    page: null as (() => Answer) | null,
    beats: null as (() => Answer) | null,
    /** Holds every answer back; the abort is ignored on purpose. */
    hold: null as Promise<void> | null,
  };
  const cards: UptimekumaCard[] = [];
  const lines: { warn: string[]; notice: string[] } = { warn: [], notice: [] };
  const requests: { url: string; init: FetchInit }[] = [];
  const pageAnswer = () =>
    json(200, {
      publicGroupList: [{ monitorList: world.listed.map((id) => ({ id, name: `Secret${id}` })) }],
    });
  const beatsAnswer = () => {
    const server = Date.now() + (world.aheadMs ?? 0);
    const time = new Date(server).toISOString().replace("T", " ").replace("Z", "");
    const heartbeatList = Object.fromEntries(
      world.checked.map((id) => [id, [{ status: id === 1 ? world.state : 1, time, msg: "", ping: 5 }]]),
    );
    return json(200, { heartbeatList }, world.aheadMs === null ? null : new Date(server).toUTCString());
  };
  const fetchFn: FetchLike = async (url, init) => {
    requests.push({ url, init });
    if (world.hold) await world.hold;
    const answer = url.includes("/heartbeat/")
      ? (world.beats ?? beatsAnswer)()
      : (world.page ?? pageAnswer)();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const service = new UptimekumaService({
    fetchFn,
    onCard: (card) => cards.push(UptimekumaCardSchema.parse(card)),
    log: {
      info: () => undefined,
      notice: (line) => lines.notice.push(line),
      warn: (line) => lines.warn.push(line),
    },
  });
  const count = (beats: boolean) =>
    requests.filter(({ url }) => url.includes("/heartbeat/") === beats).length;
  return { service, world, cards, lines, requests, pages: () => count(false), polls: () => count(true) };
}

function status(card: UptimekumaCard | undefined): UptimekumaStatus {
  if (card?.body.kind !== "status") throw new Error(`expected a status card, got ${JSON.stringify(card)}`);
  return card.body;
}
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
  vi.useFakeTimers({ now: START });
  s = setup();
});
afterEach(() => {
  s.service.stop();
  // Nothing may run on after the stop.
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

describe("polling", () => {
  it("shows the first card at once, asks for checks every 30 seconds and for names every 5 minutes", async () => {
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.cards).toHaveLength(1);
    expect(s.cards[0]?.style).toEqual(STYLE);
    expect(status(s.cards[0])).toMatchObject({ stale: false, counts: { up: 2, down: 0 } });
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS - 1);
    expect(s.polls()).toBe(1);
    await pass(1);
    expect(s.polls()).toBe(2);
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS - UPTIMEKUMA_POLL_INTERVAL_MS - 1);
    expect(s.pages()).toBe(1);
    await pass(1);
    expect(s.pages()).toBe(2);
    // Nothing changed, so nothing was painted again.
    expect(s.cards).toHaveLength(1);
    s.world.state = 0;
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(status(s.cards[1]).counts).toMatchObject({ up: 1, down: 1 });
  });

  it("shows the latest status page only; without a run nothing happens", async () => {
    s.service.stop();
    s.service.refreshSoon();
    s.service.setStyle(STYLE);
    s.service.start(ADDRESS, STYLE);
    s.service.start({ ...ADDRESS, slug: "other" }, STYLE);
    await pass(0);
    expect(s.requests).toHaveLength(2);
    expect(s.requests.every(({ url }) => url.endsWith("/other"))).toBe(true);
  });

  it("asks shortly after the system resumed", async () => {
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    s.service.refreshSoon();
    await pass(RESUME_DELAY_MS);
    expect(s.polls()).toBe(2);
  });

  it("changes the colours without a request", async () => {
    s.service.start(ADDRESS, STYLE);
    s.service.setStyle({ hue: 1, hue2: 2, theme: "dark" });
    expect(s.cards).toHaveLength(0);
    await pass(0);
    expect(s.cards[0]?.style).toEqual({ hue: 1, hue2: 2, theme: "dark" });
    s.service.setStyle({ hue: 3, hue2: 4, theme: "light" });
    expect(s.cards[1]).toEqual({ style: { hue: 3, hue2: 4, theme: "light" }, body: s.cards[0]?.body });
    expect(s.requests).toHaveLength(2);
  });

  it("says that the page has no monitors, and shows them once there are some", async () => {
    s.world.listed = [];
    s.world.checked = [];
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.cards[0]?.body).toMatchObject({ kind: "message", reason: "idle" });
    s.world.listed = [1];
    s.world.checked = [1];
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(status(s.cards[1]).monitors).toHaveLength(1);
  });

  it.each([0, 1])("drops what arrives after the stop (failure: %s)", async (failure) => {
    const { promise, release } = gate();
    s.world.hold = promise;
    if (failure) s.world.beats = down;
    // A monitor without a name would ask for the page again.
    s.world.checked = [1, 2, 3];
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    const { signal } = s.requests[0]!.init;
    expect(signal.aborted).toBe(false);
    s.service.stop();
    expect(signal.aborted).toBe(true);
    release();
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS);
    expect(s.requests).toHaveLength(2);
    expect(s.cards).toHaveLength(0);
    expect(s.lines.warn).toHaveLength(0);
  });

  it("drops a card that is complete after the stop", async () => {
    const { promise, release } = gate();
    s.world.hold = promise;
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    s.service.stop();
    release();
    await pass(0);
    expect(s.cards).toHaveLength(0);
  });
});

describe("a monitor taken off the page", () => {
  beforeEach(async () => {
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    s.world.checked = [1];
  });

  it("is gone at once and never shown as a problem", async () => {
    s.world.listed = [1];
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.pages()).toBe(2);
    expect(s.cards).toHaveLength(2);
    expect(status(s.cards[1]).counts).toMatchObject({ up: 1, unknown: 0 });
  });

  it("does not have the names asked for again when it is back", async () => {
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.pages()).toBe(2);
    s.world.checked = [1, 2];
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.pages()).toBe(2);
  });

  it("is asked about once per interval while the page still lists it", async () => {
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS * 3);
    expect(s.pages()).toBe(2);
    expect(status(s.cards.at(-1)).counts).toMatchObject({ up: 1, unknown: 1 });
  });

  it("shows at once that the whole page was deleted", async () => {
    s.world.checked = [];
    s.world.page = () => json(404);
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]?.body).toMatchObject({ kind: "message", reason: "not-found" });
  });
});

describe("a monitor without a name", () => {
  it("asks for the names at once, but once per interval for the same monitors", async () => {
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    s.world.checked = [1, 2, 3];
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    // Uptime Kuma still answers from its cache.
    expect(s.pages()).toBe(2);
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS * 2);
    expect(s.pages()).toBe(2);
    expect(s.cards).toHaveLength(1);
    s.world.checked = [1, 2, 3, 4];
    s.world.listed = [1, 2, 3, 4];
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.pages()).toBe(3);
    expect(status(s.cards[1]).counts.up).toBe(4);
    // Names and checks match again: nothing to ask about.
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.pages()).toBe(3);
  });

  it("does not ask for the names after the stop", async () => {
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    const { promise, release } = gate();
    s.world.hold = promise;
    s.world.checked = [1, 2, 3];
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    s.service.stop();
    release();
    await pass(0);
    expect(s.pages()).toBe(1);
  });

  it("does not ask twice in the same refresh", async () => {
    s.world.checked = [1, 2, 3];
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.pages()).toBe(1);
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS);
    expect(s.pages()).toBe(2);
  });

  it("goes on with the known names when that fails", async () => {
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    s.world.checked = [1, 2, 3];
    s.world.page = () => json(503);
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.pages()).toBe(2);
    expect(s.cards).toHaveLength(1);
    expect(s.lines.warn).toHaveLength(1);
  });
});

describe("the clock of the server", () => {
  it.each([-6 * 3_600_000, 6 * 3_600_000])("counts when ours is wrong (%s ms)", async (aheadMs) => {
    s.world.aheadMs = aheadMs;
    s.world.state = 0;
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(status(s.cards[0]).monitors[0]).toMatchObject({ state: "down", sinceMinutes: 0 });
  });

  it("is taken to be ours when it is not known", async () => {
    s.world.aheadMs = null;
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(status(s.cards[0]).counts.up).toBe(2);
    s.world.beats = down;
    await pass(10 * 60_000);
    expect(status(s.cards.at(-1)).counts).toMatchObject({ up: 0, unknown: 2 });
  });
});

describe("a failure before the first card", () => {
  it.each([
    ["no connection", down, "offline"],
    ["a timeout", timeout, "offline"],
    ["an HTTP error", () => json(503), "unresponsive"],
    ["a foreign answer", () => json(200, { hello: 1 }), "internal"],
    ["an unknown page", () => json(404), "not-found"],
  ])("shows a message and recovers: %s", async (_name, answer, reason) => {
    s.world.page = answer;
    s.world.beats = answer;
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.cards.map(({ body }) => body)).toMatchObject([{ kind: "message", reason }]);
    s.world.page = null;
    s.world.beats = null;
    await pass(RETRY_BASE_MS);
    expect(status(s.cards.at(-1)).stale).toBe(false);
    expect(s.lines.warn).toHaveLength(1);
    expect(s.lines.notice).toHaveLength(1);
    expect(s.lines.warn.join()).not.toMatch(/192\.0\.2|private|Secret/);
  });

  it("tells an untrusted certificate from a server that is off", async () => {
    const titles: unknown[] = [];
    for (const code of ["ERR_CERT_AUTHORITY_INVALID", "ECONNREFUSED"]) {
      s.world.page = () => Object.assign(new Error("x"), { code });
      s.world.beats = s.world.page;
      s.service.start(ADDRESS, STYLE);
      await pass(0);
      expect(s.cards.at(-1)?.body).toMatchObject({ reason: "offline" });
      titles.push(s.cards.at(-1)?.body);
    }
    expect(titles[0]).not.toEqual(titles[1]);
  });

  it("says that the page does not exist when 1.23 does not answer for it but has no checks", async () => {
    s.world.page = timeout;
    s.world.checked = [];
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.cards[0]?.body).toMatchObject({ reason: "not-found" });
    expect(s.lines.warn[0]).toContain("TIMEOUT");
  });

  it("does not call the server unreachable while it sends the checks", async () => {
    s.world.page = timeout;
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.cards[0]?.body).toMatchObject({ reason: "unresponsive" });
    expect(s.lines.warn[0]).toContain("server");
  });

  it("calls a fault of its own an internal one", async () => {
    s.world.page = () =>
      Object.defineProperty(json(200), "status", {
        get: () => {
          throw new TypeError("private");
        },
      });
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.cards[0]?.body).toMatchObject({ reason: "internal" });
  });

  it("says that the server is off when only the page was answered", async () => {
    s.world.beats = down;
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    expect(s.cards[0]?.body).toMatchObject({ reason: "offline" });
  });

  it("does not go on saying that the page has no monitors when the server goes off", async () => {
    s.world.listed = [];
    s.world.checked = [];
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    s.world.beats = down;
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.cards.at(-1)?.body).toMatchObject({ reason: "offline" });
  });

  it("waits longer and longer, but at most a minute", async () => {
    s.world.page = down;
    s.world.beats = down;
    s.service.start(ADDRESS, STYLE);
    await pass(0);
    for (const [index, wait] of [RETRY_BASE_MS, 20_000, 40_000, RETRY_MAX_MS, RETRY_MAX_MS].entries()) {
      await pass(wait - 1);
      expect(s.polls()).toBe(index + 1);
      await pass(1);
      expect(s.polls()).toBe(index + 2);
    }
    expect(s.lines.warn).toHaveLength(1);
  });
});

describe("a failure of a running card", () => {
  beforeEach(async () => {
    s.service.start(ADDRESS, STYLE);
    await pass(0);
  });

  it("keeps the card, marks it as outdated after some failures and recovers", async () => {
    s.world.beats = down;
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    for (let failure = 1; failure < STALE_AFTER_FAILURES; failure++) {
      expect(s.cards).toHaveLength(1);
      await pass(RETRY_BASE_MS * 2 ** (failure - 1));
    }
    expect(status(s.cards[1])).toEqual({ ...status(s.cards[0]), stale: true });
    s.world.beats = null;
    await pass(RETRY_MAX_MS);
    expect(status(s.cards[2])).toEqual(status(s.cards[0]));
  });

  it("does not go on calling a monitor up without news from it", async () => {
    s.world.beats = down;
    await pass(10 * 60_000);
    expect(status(s.cards.at(-1))).toMatchObject({ stale: true, counts: { up: 0, unknown: 2 } });
  });

  it("goes on with the known names when only the page fails, and says so once", async () => {
    s.world.page = () => json(503);
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS + UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.pages()).toBe(3);
    expect(s.cards).toHaveLength(1);
    expect(s.lines.warn).toHaveLength(1);
    // Which part is missing and why.
    expect(s.lines.warn[0]).toContain("monitors");
    expect(s.lines.warn[0]).toContain("503");
    s.world.page = null;
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS);
    expect(s.lines.notice).toHaveLength(1);
  });

  it.each([
    ["404", () => json(404), [1, 2]],
    ["no answer and no checks (1.23)", timeout, []],
  ])("replaces the card at once when the page is gone: %s", async (_name, answer, checked) => {
    s.world.page = answer;
    s.world.checked = checked;
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS);
    expect(s.cards.at(-1)?.body).toMatchObject({ reason: "not-found" });
    // The old card must not come back when the server goes off after that.
    s.world.page = down;
    s.world.beats = down;
    await pass(5 * RETRY_MAX_MS);
    expect(s.cards.at(-1)?.body).toMatchObject({ reason: "offline" });
    s.world.page = null;
    s.world.beats = null;
    s.world.checked = [1, 2];
    await pass(RETRY_MAX_MS);
    expect(status(s.cards.at(-1)).counts.up).toBe(2);
  });

  it("reports a bug as its own fault, without its message", async () => {
    s.world.page = () =>
      Object.defineProperty(json(200), "status", {
        get: () => {
          throw new TypeError("private");
        },
      });
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS);
    expect(s.lines.warn).toHaveLength(1);
    expect(s.lines.warn[0]).toContain("TypeError");
    expect(s.lines.warn[0]).not.toContain("private");
    expect(s.cards).toHaveLength(1);
  });

  it("is reported once over several starts, and anew for another status page", async () => {
    s.world.page = down;
    s.world.beats = down;
    const reported: number[] = [];
    for (const address of [
      ADDRESS,
      { ...ADDRESS },
      { ...ADDRESS, slug: "other" },
      { origin: "http://192.0.2.9", slug: "other" },
    ]) {
      s.service.start(address, STYLE);
      await pass(0);
      reported.push(s.lines.warn.length);
    }
    expect(reported).toEqual([1, 1, 2, 3]);
  });

  it("reports missing names anew for another status page", async () => {
    s.world.page = () => json(503);
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS);
    expect(s.lines.warn).toHaveLength(1);
    s.world.page = null;
    s.service.start({ ...ADDRESS, slug: "other" }, STYLE);
    await pass(0);
    s.world.page = () => json(503);
    await pass(UPTIMEKUMA_PAGE_INTERVAL_MS);
    expect(s.lines.warn).toHaveLength(2);
    expect(s.lines.notice).toHaveLength(0);
  });

  it("starts with the short wait again after a success", async () => {
    s.world.beats = down;
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS + 5 * RETRY_MAX_MS);
    s.world.beats = null;
    await pass(RETRY_MAX_MS);
    const before = s.polls();
    s.world.beats = down;
    await pass(UPTIMEKUMA_POLL_INTERVAL_MS + RETRY_BASE_MS);
    expect(s.polls()).toBeGreaterThanOrEqual(before + 2);
  });
});
