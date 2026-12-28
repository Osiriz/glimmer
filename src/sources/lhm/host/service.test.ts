import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LHM_DEFAULT_LAYOUT, LhmCardSchema } from "../model";
import type { LhmBody, LhmCard, LhmStatusCard } from "../model";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { digitGroups } from "../../../testUtils";
import {
  LOST_AFTER_MS,
  LhmService,
  POLL_INTERVAL_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
  WAIT_FAST_PERIOD_MS,
  WAIT_RETRY_MS,
  WAITING_CARD,
  WAITING_PROXY_CARD,
  WAIT_SLOW_RETRY_MS,
} from "./service";

const ORIGIN = "http://localhost:8085";
const LOGIN = "admin:secret";
const DARK = { hue: 132, hue2: 5, theme: "dark" } as const;
const ALL = LHM_DEFAULT_LAYOUT;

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

// A minimal sensor tree with a CPU load that the test changes.
const treeBody = (cpu: number) => ({
  Text: "Sensor",
  Children: [
    {
      Text: "PC",
      Children: [
        {
          Text: "CPU",
          HardwareId: "/amdcpu/0",
          Children: [
            { Text: "CPU Total", SensorId: "/amdcpu/0/load/0", Type: "Load", RawValue: `${cpu},0 %` },
          ],
        },
      ],
    },
  ],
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

function setup(options: { login?: string | null; loginError?: unknown } = {}) {
  const world: World = { cpu: 40, failWith: null, hold: null };
  const cards: LhmCard[] = [];
  const warnings: string[] = [];
  const notices: string[] = [];
  const auth: (string | undefined)[] = [];
  const urls: string[] = [];
  let login = options.login === undefined ? null : options.login;
  let requests = 0;

  const fetchFn: FetchLike = async (url, init) => {
    requests++;
    urls.push(url);
    auth.push(init.headers?.["Authorization"]);
    if (world.hold) await world.hold;
    if (world.failWith) {
      const failure = world.failWith();
      return failure instanceof Error ? Promise.reject(failure) : Promise.resolve(failure);
    }
    return json(200, treeBody(world.cpu));
  };
  const service = new LhmService({
    loadLogin: async () => {
      if (options.loginError) throw options.loginError;
      return login;
    },
    fetchFn,
    onCard: (card) => cards.push(LhmCardSchema.parse(card)),
    log: { info: () => undefined, notice: (m) => notices.push(m), warn: (m) => warnings.push(m) },
    now: () => Date.now(),
  });
  return {
    service,
    world,
    cards,
    warnings,
    notices,
    auth,
    urls,
    requests: () => requests,
    setLogin: (value: string | null) => {
      login = value;
    },
    last: (): LhmBody => {
      const card = cards.at(-1);
      if (!card) throw new Error("no card yet");
      return card.body;
    },
  };
}

const status = (body: LhmBody): LhmStatusCard => {
  if (body.kind !== "status") throw new Error(`expected a status card, got ${JSON.stringify(body)}`);
  return body;
};
const reason = (body: LhmBody): string | null => (body.kind === "message" ? body.reason : null);

/**
 * The headline and the explanation of a message card.
 * @param body the card body
 * @returns the two texts
 */
function texts(body: LhmBody): string[] {
  if (body.kind !== "message") throw new Error(`expected a message card, got ${JSON.stringify(body)}`);
  return [body.title, body.detail];
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const refused = () => new TypeError("fetch failed");

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("LhmService polling", () => {
  it("publishes the first card right away and polls every two seconds", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(s.requests()).toBe(1);
    expect(s.urls[0]).toBe(`${ORIGIN}/data.json`);
    expect(s.cards[0]?.style).toEqual(DARK);
    expect(status(s.last()).cpu?.percent).toBe(40);
    expect(status(s.last()).stale).toBe(false);

    s.world.cpu = 55;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(s.requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(2);
    expect(status(s.last()).cpu?.percent).toBe(55);
    s.service.stop();
  });

  it("does not publish an unchanged card again", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.requests()).toBe(4);
    expect(s.cards).toHaveLength(1);
    s.service.stop();
  });

  it("sends the stored login, and none without one", async () => {
    const s = setup({ login: LOGIN });
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(s.auth[0]).toMatch(/^Basic /);
    s.setLogin(null);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.auth[1]).toBeUndefined();
    s.service.stop();
  });

  it("stop() cancels the timer, aborts and ignores a response still in flight", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.service.stop();
    gate.release();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(s.cards).toHaveLength(0);
    expect(s.requests()).toBe(1);
  });

  it("ignores a failure of a run that was stopped meanwhile", async () => {
    const s = setup();
    const gate = deferred();
    s.world.hold = gate.promise;
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.service.stop();
    gate.release();
    await settle();
    expect(s.cards).toHaveLength(0);
    expect(s.warnings).toHaveLength(0);
  });

  it("ignores a login that arrives after a stop, and stop()/restart are harmless", async () => {
    const s = setup();
    s.service.stop();
    s.service.start("http://one:1", DARK, ALL, false);
    s.service.start("http://two:2", DARK, ALL, false);
    await settle();
    expect(s.urls).toEqual(["http://two:2/data.json"]);
    s.service.stop();

    let releaseLogin!: (value: string | null) => void;
    const service = new LhmService({
      loadLogin: () => new Promise((resolve) => (releaseLogin = resolve)),
      fetchFn: () => Promise.reject(new Error("must not be called")),
      onCard: () => {
        throw new Error("must not publish");
      },
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN, DARK, ALL, false);
    await settle();
    service.stop();
    releaseLogin(null);
    await settle();
  });

  it("works with the real clock when none is injected", async () => {
    const cards: LhmCard[] = [];
    const service = new LhmService({
      loadLogin: () => Promise.resolve(null),
      fetchFn: () => Promise.resolve(json(200, treeBody(1))),
      onCard: (card) => cards.push(card),
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(cards).toHaveLength(1);
    service.stop();
  });
});

describe("LhmService colours", () => {
  it("republishes the card on screen with new colours, without a request", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.service.setStyle({ hue: 10, hue2: 40, theme: "light" });
    expect(s.requests()).toBe(1);
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]?.style).toEqual({ hue: 10, hue2: 40, theme: "light" });
    expect(s.cards[1]?.body).toEqual(s.cards[0]?.body);
    // The same colours again change nothing.
    s.service.setStyle({ hue: 10, hue2: 40, theme: "light" });
    expect(s.cards).toHaveLength(2);
    s.service.stop();
  });

  it("keeps the colours for later when nothing is shown yet", async () => {
    const s = setup();
    s.service.setStyle({ hue: 1, hue2: 40, theme: "light" });
    expect(s.cards).toHaveLength(0);
    const gate = deferred();
    s.world.hold = gate.promise;
    s.service.start(ORIGIN, DARK, ALL, false);
    s.service.setStyle({ hue: 2, hue2: 40, theme: "dark" });
    gate.release();
    await settle();
    expect(s.cards[0]?.style).toEqual({ hue: 2, hue2: 40, theme: "dark" });
    s.service.stop();
  });
});

describe("LhmService cards", () => {
  it("rebuilds the card on screen for a new layout, without a request", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(s.cards[0]?.layout).toEqual(ALL);
    expect(status(s.last()).cpu).not.toBeNull();
    s.service.setLayout(["gpu", "ram"]);
    expect(s.requests()).toBe(1);
    expect(s.cards).toHaveLength(2);
    expect(s.cards[1]?.layout).toEqual(["gpu", "ram"]);
    // A card that is not on the screen stays empty.
    expect(status(s.last()).cpu).toBeNull();
    // The same layout again changes nothing; the old one brings the values back.
    s.service.setLayout(["gpu", "ram"]);
    expect(s.cards).toHaveLength(2);
    s.service.setLayout(ALL);
    expect(s.cards).toHaveLength(3);
    expect(status(s.last()).cpu?.percent).toBe(40);
    s.service.stop();
  });

  it("keeps the stale mark when the layout changes on numbers of the last good answer", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.world.failWith = refused;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS + WAIT_RETRY_MS * (STALE_AFTER_FAILURES - 1));
    expect(status(s.last()).stale).toBe(true);
    s.service.setLayout(["cpu"]);
    expect(status(s.last()).stale).toBe(true);
    expect(s.cards.at(-1)?.layout).toEqual(["cpu"]);
    s.service.stop();
  });

  it("puts the layout on a message card and keeps it for the next card", async () => {
    const s = setup();
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reason(s.last())).toBe("offline");
    s.service.setLayout(["ram", "cpu"]);
    expect(s.cards.at(-1)?.layout).toEqual(["ram", "cpu"]);
    expect(reason(s.last())).toBe("offline");
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    expect(s.cards.at(-1)?.layout).toEqual(["ram", "cpu"]);
    expect(status(s.last()).cpu).not.toBeNull();
    s.service.stop();
  });

  it("shows a message again after the last numbers were lost, with the new layout", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.world.failWith = refused;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS + LOST_AFTER_MS + WAIT_RETRY_MS);
    expect(reason(s.last())).toBe("offline");
    s.service.setLayout(["drives"]);
    expect(reason(s.last())).toBe("offline");
    expect(s.cards.at(-1)?.layout).toEqual(["drives"]);
    s.service.stop();
  });

  it("ignores a new layout while nothing runs", () => {
    const s = setup();
    s.service.setLayout(["cpu"]);
    expect(s.cards).toHaveLength(0);
  });
});

describe("LhmService waiting for the server", () => {
  it("shows the waiting card while the server is not there and retries quickly, then slower", async () => {
    const s = setup();
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reason(s.last())).toBe("offline");
    expect(s.warnings).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    expect(s.requests()).toBe(2);
    expect(s.cards).toHaveLength(1);
    expect(s.warnings).toHaveLength(1);

    // After the fast period the pace drops: line up on a request, then measure the gap to the next.
    await vi.advanceTimersByTimeAsync(WAIT_FAST_PERIOD_MS + WAIT_SLOW_RETRY_MS);
    const counted = s.requests();
    while (s.requests() === counted) await vi.advanceTimersByTimeAsync(100);
    const before = s.requests();
    await vi.advanceTimersByTimeAsync(WAIT_SLOW_RETRY_MS - 1);
    expect(s.requests()).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(before + 1);

    // The server comes up: data replaces the waiting card and the recovery is logged.
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(WAIT_SLOW_RETRY_MS);
    expect(status(s.last()).cpu?.percent).toBe(40);
    expect(s.notices).toHaveLength(1);
    s.service.stop();
  });

  it("treats an HTTP error (web server still starting) like a missing server", async () => {
    const s = setup();
    s.world.failWith = () => json(503, {});
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reason(s.last())).toBe("offline");
    s.service.stop();
  });

  it("names the proxy in the waiting card of an https:// address", async () => {
    const s = setup();
    s.world.failWith = refused;
    s.service.start("https://lhm.example.lan", DARK, ALL, false);
    await settle();
    expect(s.urls[0]).toBe("https://lhm.example.lan/data.json");
    expect(s.last()).toEqual(WAITING_PROXY_CARD);
    s.service.stop();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(s.last()).toEqual(WAITING_CARD);
    s.service.stop();
  });

  it("keeps the last numbers, marks them stale, then returns to the waiting card", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.world.failWith = refused;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS * (STALE_AFTER_FAILURES - 1));
    expect(status(s.last()).stale).toBe(true);
    expect(status(s.last()).cpu?.percent).toBe(40);
    await vi.advanceTimersByTimeAsync(LOST_AFTER_MS);
    expect(reason(s.last())).toBe("offline");

    // Coming back gives live data again.
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    expect(status(s.last()).stale).toBe(false);
    s.service.stop();
  });

  it("refreshes soon after the system resumed, with the fast pace again", async () => {
    const s = setup();
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    await vi.advanceTimersByTimeAsync(WAIT_FAST_PERIOD_MS + WAIT_SLOW_RETRY_MS);
    const before = s.requests();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(before + 1);
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    expect(s.requests()).toBe(before + 2);
    s.service.stop();
  });

  it("refreshSoon() keeps a data run's pace and does nothing while busy or stopped", async () => {
    const s = setup();
    s.service.refreshSoon();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(2);

    const gate = deferred();
    s.world.hold = gate.promise;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    s.service.refreshSoon();
    gate.release();
    await settle();
    expect(s.requests()).toBe(3);
    s.service.stop();
  });
});

describe("LhmService failures", () => {
  it("stops at a refused login and says whether one was sent", async () => {
    const s = setup({ login: LOGIN });
    s.world.failWith = () => json(401, {});
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reason(s.last())).toBe("unauthorized");
    const rejected = s.last();
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 2);
    expect(s.requests()).toBe(1);

    const t = setup();
    t.world.failWith = () => json(401, {});
    t.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reason(t.last())).toBe("unauthorized");
    // Not the other way round: the one asks for another login, the other for the first one.
    expect(JSON.stringify([rejected, t.last()])).toMatch(/rejected.*required/);
  });

  it("ends the run at a refused login: a resume or a new layout starts no request and shows no card", async () => {
    const s = setup({ login: LOGIN });
    s.world.failWith = () => json(401, {});
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    const cards = s.cards.length;
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS + POLL_INTERVAL_MS);
    expect(s.requests()).toBe(1);
    s.service.setStyle({ ...DARK, hue: 10 });
    s.service.setLayout(["cpu"]);
    expect(s.cards).toHaveLength(cards);
  });

  it("gives every message card a headline and an explanation, each a different one", async () => {
    const wordings = new Set<string>();
    const check = (body: LhmBody): void => {
      const [title, detail] = texts(body);
      expect(title?.trim()).not.toBe("");
      expect(detail?.trim()).not.toBe("");
      wordings.add(String(title));
    };
    check(WAITING_CARD);
    check(WAITING_PROXY_CARD);
    for (const [login, answer] of [
      [LOGIN, () => json(401, {})],
      [null, () => json(401, {})],
      [null, () => json(200, { not: "lhm" })],
    ] as const) {
      const s = setup({ login });
      s.world.failWith = answer;
      s.service.start(ORIGIN, DARK, ALL, false);
      await settle();
      check(s.last());
      s.service.stop();
    }
    // Waiting (server and proxy), login rejected, login needed, foreign answer.
    expect(wordings.size).toBe(4);
  });

  it("reports the same failure again after a success in between", async () => {
    const s = setup();
    s.world.failWith = () => new Error("offline");
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(s.warnings).toHaveLength(1);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    s.world.failWith = () => new Error("offline");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.warnings).toHaveLength(2);
    s.service.stop();
  });

  it("backs off on a foreign answer up to the maximum", async () => {
    const s = setup();
    s.world.failWith = () => json(200, { not: "lhm" });
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reason(s.last())).toBe("internal");
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.requests()).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2);
    expect(s.requests()).toBe(3);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 10);
    const before = s.requests();
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(s.requests()).toBe(before + 1);
    s.service.stop();
  });

  it("starts the waits and the count of failures over after a success", async () => {
    const s = setup();
    s.world.failWith = () => json(200, { not: "lhm" });
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS * 2);
    expect(status(s.last()).stale).toBe(false);
    s.world.failWith = () => json(200, { not: "lhm" });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    const before = s.requests();
    // One failure alone does not make the numbers old, and the next try comes after the first wait again.
    expect(status(s.last()).stale).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(s.requests()).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(before + 1);
    s.service.stop();
  });

  it("keeps showing numbers through a short run of foreign answers", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.world.failWith = () => json(200, "garbage");
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS + RETRY_BASE_MS * 2);
    expect(status(s.last()).stale).toBe(true);
    s.service.stop();
  });

  it("logs local errors by name without paths, once per kind", async () => {
    const s = setup({ loginError: new Error("cannot read C:\\Users\\me\\lhm-login.bin") });
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reason(s.last())).toBe("internal");
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).not.toContain("Users\\me");
    await vi.advanceTimersByTimeAsync(RETRY_BASE_MS);
    expect(s.warnings).toHaveLength(1);
    s.service.stop();

    const t = setup({ loginError: "plain" });
    t.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(t.warnings[0]).toContain("string");
    t.service.stop();
  });

  it("never logs the host or the login", async () => {
    const s = setup({ login: LOGIN });
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    for (const line of [...s.warnings, ...s.notices]) {
      expect(line).not.toContain("localhost");
      expect(line).not.toContain("secret");
    }
    s.service.stop();
  });
});

/**
 * The text inside the parentheses of a log line.
 * @param line the log line
 * @returns the text between "(" and the last ")", "" when there is none
 */
function parenthesized(line: string | undefined): string {
  return /\((.*)\)/.exec(line ?? "")?.[1] ?? "";
}

/**
 * A service whose requests never answer and whose network function and login reader are recorded.
 * @returns the service, the signals of the requests and how often the login was read
 */
function hangingService(): { service: LhmService; signals: AbortSignal[]; loginReads: () => number } {
  const signals: AbortSignal[] = [];
  let reads = 0;
  const service = new LhmService({
    loadLogin: () => {
      reads += 1;
      return Promise.resolve(null);
    },
    fetchFn: (_url, init) => {
      signals.push(init.signal);
      return new Promise<FetchResponse>(() => undefined);
    },
    onCard: () => undefined,
    log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
  });
  return { service, signals, loginReads: () => reads };
}

describe("LhmService: cancelling", () => {
  it("aborts the request of a run that is replaced by a new start", async () => {
    const { service, signals } = hangingService();
    service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(signals.length).toBe(1);
    expect(signals[0]?.aborted).toBe(false);
    service.start("http://other:2", DARK, ALL, false);
    expect(signals[0]?.aborted).toBe(true);
    service.stop();
  });

  it("aborts the request that is running when the service stops", async () => {
    const { service, signals } = hangingService();
    service.start(ORIGIN, DARK, ALL, false);
    await settle();
    service.stop();
    expect(signals[0]?.aborted).toBe(true);
  });

  it("cancels the timer of the next poll when it stops", async () => {
    let reads = 0;
    const service = new LhmService({
      loadLogin: () => {
        reads += 1;
        return Promise.resolve(null);
      },
      fetchFn: () => Promise.resolve(json(200, treeBody(1))),
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(reads).toBe(1);
    service.stop();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(reads).toBe(1);
  });

  it("does not ask the server when the login arrives after the stop", async () => {
    const fetchFn = vi.fn<FetchLike>(() => Promise.reject(new Error("must not be called")));
    let releaseLogin!: (value: string | null) => void;
    const service = new LhmService({
      loadLogin: () => new Promise((resolve) => (releaseLogin = resolve)),
      fetchFn,
      onCard: () => undefined,
      log: { info: () => undefined, notice: () => undefined, warn: () => undefined },
    });
    service.start(ORIGIN, DARK, ALL, false);
    await settle();
    service.stop();
    releaseLogin(null);
    await settle();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("LhmService: resume", () => {
  it("moves the first request to the resume delay when the system resumes right after the start", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    s.service.refreshSoon();
    await settle();
    expect(s.requests()).toBe(0);
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(s.requests()).toBe(1);
    s.service.stop();
  });

  it("starts no second request while a request is still running", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    const gate = deferred();
    s.world.hold = gate.promise;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.requests()).toBe(2);
    s.service.refreshSoon();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS * 2);
    expect(s.requests()).toBe(2);
    gate.release();
    await settle();
    s.service.stop();
  });
});

describe("LhmService: how long it waits", () => {
  it("switches to the slow pace once the fast period is over, also at its exact end", async () => {
    const s = setup();
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    await vi.advanceTimersByTimeAsync(WAIT_FAST_PERIOD_MS);
    const atEnd = s.requests();
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    expect(s.requests()).toBe(atEnd);
    await vi.advanceTimersByTimeAsync(WAIT_SLOW_RETRY_MS - WAIT_RETRY_MS);
    expect(s.requests()).toBe(atEnd + 1);
    s.service.stop();
  });

  it("counts the fast period from the moment the waiting card appears, not from a resume or a first failure", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.world.failWith = refused;
    await vi.advanceTimersByTimeAsync(1000);
    // A resume while numbers are still shown must not start the waiting period.
    s.service.refreshSoon();
    // The waiting card appears LOST_AFTER_MS after the last good answer; its fast period ends WAIT_FAST_PERIOD_MS later.
    const windowStart = LOST_AFTER_MS + WAIT_FAST_PERIOD_MS - 25_000;
    await vi.advanceTimersByTimeAsync(windowStart - 1000);
    const before = s.requests();
    await vi.advanceTimersByTimeAsync(22_000);
    expect(s.requests() - before).toBeGreaterThanOrEqual(5);
    s.service.stop();
  });

  it("shows the waiting card at exactly LOST_AFTER_MS without an answer, and not a millisecond earlier", async () => {
    for (const [elapsed, expected] of [
      [LOST_AFTER_MS, "offline"],
      [LOST_AFTER_MS - 1, null],
    ] as const) {
      const s = setup();
      s.service.start(ORIGIN, DARK, ALL, false);
      await settle();
      s.world.failWith = refused;
      vi.setSystemTime(Date.now() + elapsed - POLL_INTERVAL_MS);
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      expect(s.requests()).toBe(2);
      expect(reason(s.last())).toBe(expected);
      s.service.stop();
    }
  });
});

describe("LhmService: logs", () => {
  it("reports an outage once over several starts, and anew for another server or login", async () => {
    const s = setup();
    s.world.failWith = refused;
    const start = async (origin: string): Promise<void> => {
      s.service.start(origin, DARK, ALL, false);
      await settle();
    };
    await start(ORIGIN);
    await start(ORIGIN);
    expect(s.warnings).toHaveLength(1);
    await start("http://localhost:8086");
    expect(s.warnings).toHaveLength(2);
    s.service.secretChanged();
    await start("http://localhost:8086");
    expect(s.warnings).toHaveLength(3);
    s.service.stop();
  });

  it("logs nothing while every poll succeeds, and the recovery once", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(s.notices).toHaveLength(0);
    s.world.failWith = refused;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    s.world.failWith = null;
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    expect(s.notices).toHaveLength(1);
    expect(s.notices[0]).not.toBe("");
    s.service.stop();
  });

  it("logs a failure by its kind and its HTTP status only", async () => {
    const s = setup();
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(parenthesized(s.warnings[0])).toBe("network TypeError");
    s.world.failWith = () => json(500, {});
    await vi.advanceTimersByTimeAsync(WAIT_RETRY_MS);
    expect(s.warnings).toHaveLength(2);
    expect(parenthesized(s.warnings[1])).toBe("server 500");
    expect(digitGroups(s.warnings[1] ?? "")).toEqual(["500"]);
    s.service.stop();
  });

  it("logs a local error with its kind, name and message, cut to a short length", async () => {
    const s = setup({ loginError: new Error("boom") });
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect(parenthesized(s.warnings[0]).startsWith("internal")).toBe(true);
    expect(s.warnings[0]).toContain("boom");
    s.service.stop();

    const long = setup({ loginError: new Error("y".repeat(500)) });
    long.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    expect((long.warnings[0] ?? "").length).toBeLessThan(400);
    long.service.stop();
  });
});

describe("LhmService: load history", () => {
  it("adds a point per poll while the CPU card has a graph, also in a larger layout", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ["cpu"], true);
    await settle();
    expect(status(s.last()).history).toEqual({
      cpu: { load: [40], temp: [null] },
      gpu: null,
      ram: null,
      network: null,
    });
    s.world.cpu = 55;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(status(s.last()).history.cpu).toEqual({ load: [40, 55], temp: [null, null] });
    // An unchanged load still moves the graph: the card is published again.
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(s.cards).toHaveLength(3);
    expect(status(s.last()).history.cpu?.load).toEqual([40, 55, 55]);

    // Every card of the layout carries its history: the page decides where there is room.
    s.service.setLayout(["cpu", "ram", "drives"]);
    expect(status(s.last()).history.cpu?.load).toEqual([40, 55, 55]);
    expect(status(s.last()).history.ram).not.toBeNull();
    expect(status(s.last()).history.gpu).toBeNull();
    // Without a card that draws one there is no history, but the log goes on in this run.
    s.service.setLayout(["drives"]);
    expect(status(s.last()).history).toEqual({ cpu: null, gpu: null, ram: null, network: null });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    s.service.setLayout(["cpu"]);
    // That poll is an unknown point for the card that was not on the screen.
    expect(status(s.last()).history.cpu?.load).toEqual([40, 55, 55, null]);
    s.service.stop();
  });

  it("keeps the history on a stale card without adding points, and starts empty after a restart", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ["cpu"], true);
    await settle();
    s.world.failWith = refused;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS + WAIT_RETRY_MS * (STALE_AFTER_FAILURES - 1));
    expect(status(s.last()).stale).toBe(true);
    expect(status(s.last()).history.cpu?.load).toEqual([40]);

    s.world.failWith = null;
    s.world.cpu = 70;
    s.service.start(ORIGIN, DARK, ["cpu"], true);
    await settle();
    expect(status(s.last()).history.cpu?.load).toEqual([70]);
    s.service.stop();
  });
});

describe("LhmService: history switch", () => {
  const NO_HISTORY = { cpu: null, gpu: null, ram: null, network: null };

  it("records and carries nothing while the history is off, and starts empty when it is turned on", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ["cpu"], false);
    await settle();
    expect(status(s.last()).history).toEqual(NO_HISTORY);
    s.world.cpu = 55;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(status(s.last()).history).toEqual(NO_HISTORY);

    // The polls above were not recorded: the graph begins with the next one.
    s.service.setHistory(true);
    expect(status(s.last()).history.cpu).toEqual({ load: [], temp: [] });
    s.world.cpu = 60;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(status(s.last()).history.cpu?.load).toEqual([60]);
    s.service.stop();
  });

  it("drops the recorded points when the history is turned off", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ["cpu"], true);
    await settle();
    expect(status(s.last()).history.cpu?.load).toEqual([40]);

    s.service.setHistory(false);
    expect(status(s.last()).history).toEqual(NO_HISTORY);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(status(s.last()).history).toEqual(NO_HISTORY);

    s.service.setHistory(true);
    expect(status(s.last()).history.cpu?.load).toEqual([]);
    s.service.stop();
  });

  it("keeps the recorded points when the switch is set to the state it already has", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ["cpu"], true);
    await settle();
    s.world.cpu = 55;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(status(s.last()).history.cpu?.load).toEqual([40, 55]);
    s.service.setHistory(true);
    expect(status(s.last()).history.cpu?.load).toEqual([40, 55]);
    s.service.stop();
  });

  it("changes nothing when the switch keeps its state, and is harmless without a run or a card", async () => {
    const s = setup();
    s.service.setHistory(true);
    s.service.setHistory(false);
    s.service.start(ORIGIN, DARK, ["cpu"], false);
    s.service.setHistory(true);
    expect(s.cards).toHaveLength(0);
    s.service.setHistory(false);
    await settle();
    const published = s.cards.length;
    s.service.setHistory(false);
    expect(s.cards).toHaveLength(published);
    s.service.stop();
  });
});

describe("LhmService after the system clock was set back", () => {
  const HOUR = 60 * 60_000;

  it("does not keep showing lost numbers until the clock has caught up", async () => {
    const s = setup();
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    s.world.failWith = refused;
    vi.setSystemTime(Date.now() - HOUR);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS + LOST_AFTER_MS + WAIT_RETRY_MS);
    expect(reason(s.last())).toBe("offline");
    s.service.stop();
  });

  it("slows the waiting pace after the fast period, not an hour later", async () => {
    const s = setup();
    s.world.failWith = refused;
    s.service.start(ORIGIN, DARK, ALL, false);
    await settle();
    vi.setSystemTime(Date.now() - HOUR);
    await vi.advanceTimersByTimeAsync(WAIT_FAST_PERIOD_MS + WAIT_SLOW_RETRY_MS);
    const counted = s.requests();
    while (s.requests() === counted) await vi.advanceTimersByTimeAsync(100);
    const before = s.requests();
    await vi.advanceTimersByTimeAsync(WAIT_SLOW_RETRY_MS - 1);
    expect(s.requests()).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.requests()).toBe(before + 1);
    s.service.stop();
  });
});
