import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { BESZEL_DEFAULT_STYLE, BeszelCardSchema } from "../model";
import type { BeszelCard, BeszelCardId, BeszelStatusCard } from "../model";
import {
  BeszelService,
  LOGIN_RETRY_BASE_MS,
  POLL_INTERVAL_MS,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  STALE_AFTER_FAILURES,
} from "./service";

const ORIGIN = "http://hub.example:8090";
const LOGIN = "me@example.test:s3cret";
const TARGET = { origin: ORIGIN, systemId: "s1" };
const DAY_MS = 86_400_000;

function reply(status: number, body: unknown = {}): FetchResponse {
  return {
    ok: status === 200,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer,
  };
}

/**
 * A service in front of a hub that can be changed while it runs.
 * @param loadLogin reads the stored login
 * @returns the service, the hub and what came out
 */
function setup(loadLogin: () => Promise<string | null> = async () => LOGIN) {
  const hub = {
    cpu: 40 as number | null,
    updated: "1",
    status: "up",
    ids: ["s1", "s2"],
    containers: [] as unknown[],
    /** Whether the display is round. */
    round: false,
    /** How long a token lasts. */
    tokenMs: 5 * DAY_MS,
    /** An older hub answers a token that is over with an empty list. */
    old: false,
    /** Answers in place of the hub, by a part of the address. */
    fail: null as ((path: string) => FetchResponse | Error | null) | null,
  };
  const cards: BeszelCard[] = [];
  const requests: string[] = [];
  const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
  const tokens = new Map<string, number>();
  const answer = (path: string, token: string): FetchResponse => {
    if (path.includes("auth-with-password")) {
      const next = `token-${tokens.size + 1}`;
      tokens.set(next, Date.now() + hub.tokenMs);
      return reply(200, { token: next });
    }
    const valid = (tokens.get(token) ?? 0) > Date.now();
    if (path.includes("auth-refresh")) return reply(valid ? 200 : 401);
    if (!valid) return hub.old ? reply(200, { items: [] }) : reply(401);
    if (path.includes("/systems/")) {
      const { status, updated } = hub;
      return reply(200, { items: hub.ids.map((id) => ({ id, name: id, status, updated })) });
    }
    if (path.includes("/system_stats/")) {
      const record = { created: "2026-06-17 12:34:00.000Z", stats: { cpu: hub.cpu } };
      return reply(200, { items: hub.cpu === null ? [] : [record] });
    }
    return reply(200, { items: path.includes("/containers/") ? hub.containers : [] });
  };
  const fetchFn: FetchLike = async (url, init) => {
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    requests.push(url);
    const result = hub.fail?.(path) ?? answer(path, init.headers?.["Authorization"] ?? "");
    if (result instanceof Error) throw result;
    return result;
  };
  const service = new BeszelService({
    isRound: () => hub.round,
    loadLogin,
    fetchFn,
    onCard: (card) => cards.push(BeszelCardSchema.parse(card)),
    log,
  });
  const count = (part: string) => requests.filter((url) => url.includes(part)).length;
  return {
    service,
    hub,
    cards,
    requests,
    log,
    logins: () => count("auth-with-password"),
    lists: () => count("/systems/"),
    details: () => count("/system_stats/"),
    count,
    start: (layout: BeszelCardId[] = ["cpu"], history = false) =>
      service.start(TARGET, BESZEL_DEFAULT_STYLE, layout, history),
    status: (): BeszelStatusCard => {
      const body = cards.at(-1)?.body;
      if (body?.kind !== "status") throw new Error(`expected numbers, got ${JSON.stringify(body)}`);
      return body;
    },
    reason: () => {
      const body = cards.at(-1)?.body;
      return body?.kind === "message" ? body.reason : null;
    },
  };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let s: ReturnType<typeof setup>;
beforeEach(() => {
  vi.useFakeTimers();
  s = setup();
});
afterEach(() => {
  s.service.stop();
  vi.useRealTimers();
});

describe("polling", () => {
  it("asks for the list every time and for the values only when they are new", async () => {
    s.start();
    await wait(0);
    expect(s.status().cpu!.percent).toBe(40);
    await wait(2 * POLL_INTERVAL_MS);
    expect([s.logins(), s.lists(), s.details()]).toEqual([1, 3, 1]);
    expect(s.cards).toHaveLength(1);
    s.hub.cpu = 50;
    s.hub.updated = "2";
    await wait(POLL_INTERVAL_MS);
    expect(s.details()).toBe(2);
    expect(s.status().cpu!.percent).toBe(50);
  });

  it("goes on for weeks without the user, whatever the hub says to a token that is over", async () => {
    for (const old of [false, true]) {
      const run = setup();
      run.hub.old = old;
      run.hub.tokenMs = 120_000;
      run.start();
      await wait(60 * 60_000);
      expect(run.logins()).toBeGreaterThan(20);
      expect(run.cards).toHaveLength(1);
      expect(run.log.warn).not.toHaveBeenCalled();
      run.service.stop();
    }
  });

  it("keeps the token over a stop, but not for another hub or a new login", async () => {
    s.start();
    await wait(0);
    s.start();
    await wait(0);
    expect(s.logins()).toBe(1);
    s.service.secretChanged();
    await wait(POLL_INTERVAL_MS);
    expect(s.logins()).toBe(2);
    s.service.start({ ...TARGET, origin: "http://other.example" }, BESZEL_DEFAULT_STYLE, ["cpu"], false);
    await wait(0);
    expect(s.logins()).toBe(3);
  });

  it("asks for the containers and drives of the round view only while the display is round", async () => {
    const extras = () => [s.count("/system_stats/"), s.count("/containers/"), s.count("/smart_devices/")];
    s.start(["ram"]);
    await wait(0);
    expect(extras()).toEqual([1, 0, 0]);
    s.hub.round = true;
    await wait(POLL_INTERVAL_MS);
    expect(extras()).toEqual([2, 1, 1]);
  });

  it("leaves out a part of the round view alone that fails, whatever the failure", async () => {
    s.hub.round = true;
    s.hub.fail = (path) => {
      if (path.includes("containers")) return reply(401);
      return path.includes("smart_devices") ? new Error("refused") : null;
    };
    s.start(["ram"]);
    await wait(0);
    await wait(POLL_INTERVAL_MS);
    expect(s.status()).toMatchObject({ stale: false, ram: expect.anything() });
    expect(s.log.warn).not.toHaveBeenCalled();
  });

  it("keeps showing the chosen containers on a round display of a server without values", async () => {
    s.hub.round = true;
    s.hub.cpu = null;
    s.start(["containers"]);
    await wait(0);
    expect(s.status().containers).toEqual([]);
  });

  it("asks only for the parts the cards need", async () => {
    s.start(["systems"]);
    await wait(0);
    expect(s.requests).toHaveLength(2);
    s.service.setLayout(["drives", "containers"]);
    await wait(0);
    expect(["/system_stats/", "/containers/", "/smart_devices/", "/system_details/"].map(s.count)).toEqual([
      1, 1, 1, 0,
    ]);
    s.service.setLayout(["cpu"]);
    await wait(0);
    expect([s.count("/system_stats/"), s.count("/system_details/")]).toEqual([2, 1]);
    s.service.setHistory(true);
    await wait(0);
    expect(s.count("/system_stats/")).toBe(4);
    s.service.setHistory(false);
    s.service.setLayout(["network"]);
    await wait(0);
    expect(s.count("/system_stats/")).toBe(6);
    s.service.setLayout(["temperatures"]);
    await wait(0);
    expect(s.status().temperatures).toEqual([]);
  });

  it("notes a part that is missing and shows the rest", async () => {
    s.hub.fail = (path) => (path.includes("/smart_devices/") ? reply(500) : null);
    s.start(["drives"]);
    await wait(0);
    expect(s.status().drives).toHaveLength(1);
    expect(s.log.warn).toHaveBeenCalledTimes(1);
  });

  it("asks again for a part that was missing, also when the server has no new values", async () => {
    s.hub.status = "down";
    s.hub.containers = [{ name: "db", status: "Up" }];
    s.hub.fail = (path) => (path.includes("/containers/") ? reply(500) : null);
    s.start(["cpu", "containers"]);
    await wait(0);
    expect(s.status().containers).toBeNull();
    s.hub.fail = null;
    await wait(POLL_INTERVAL_MS);
    expect(s.status().containers).toHaveLength(1);
    await wait(POLL_INTERVAL_MS);
    expect(s.count("/containers/")).toBe(2);
  });

  it("asks at once for what cards need that were changed while the hub answered", async () => {
    s.start(["containers"]);
    let changed = false;
    s.hub.fail = (path) => {
      if (path.includes("/containers/") && !changed) {
        changed = true;
        s.service.setLayout(["cpu"]);
      }
      return null;
    };
    await wait(0);
    await wait(1);
    expect(s.status().cpu!.percent).toBe(40);
    // Not even for a moment does it say that the hub has no values.
    expect(s.cards.every(({ body }) => body.kind === "status")).toBe(true);
  });

  it("refreshes soon after the computer woke up", async () => {
    s.service.refreshSoon();
    s.start();
    await wait(0);
    s.service.refreshSoon();
    await wait(RESUME_DELAY_MS);
    expect(s.lists()).toBe(2);
  });
});

describe("the look", () => {
  it("changes at once and without a request", async () => {
    s.service.setStyle({ hue: 1, hue2: 2, theme: "light" });
    s.service.setLayout(["ram"]);
    expect(s.cards).toEqual([]);
    s.start();
    s.service.setStyle({ hue: 1, hue2: 2, theme: "light" });
    expect(s.cards).toEqual([]);
    await wait(0);
    const before = s.requests.length;
    s.service.setStyle({ hue: 3, hue2: 4, theme: "dark" });
    expect(s.cards.at(-1)!.style).toEqual({ hue: 3, hue2: 4, theme: "dark" });
    expect(s.requests).toHaveLength(before);
  });

  it("changes under a message too", async () => {
    s.hub.ids = [];
    s.start();
    await wait(0);
    s.service.setLayout(["ram"]);
    expect(s.cards.at(-1)!.layout).toEqual(["ram"]);
    expect(s.reason()).toBe("not-found");
  });
});

describe("a server without values", () => {
  it.each([
    ["up", "idle"],
    ["pending", "idle"],
    ["paused", "idle"],
    ["down", "unresponsive"],
  ])("%s: %s", async (status, reason) => {
    s.hub.cpu = null;
    s.hub.status = status;
    s.start(["cpu", "containers"]);
    await wait(0);
    expect(s.reason()).toBe(reason);
  });

  it("still shows its containers, and the list of all servers", async () => {
    s.hub.cpu = null;
    s.hub.containers = [{ name: "db", status: "Up" }];
    s.start(["cpu", "containers"]);
    await wait(0);
    expect(s.status().containers).toHaveLength(1);
    s.service.setLayout(["cpu", "systems"]);
    await wait(0);
    expect(s.status().systems).toHaveLength(2);
  });

  it("keeps its last values and says that it is down", async () => {
    s.start();
    await wait(0);
    s.hub.status = "down";
    await wait(POLL_INTERVAL_MS);
    expect(s.status()).toMatchObject({ state: "down", cpu: { percent: 40 } });
  });

  it("is looked for again when it is not in the list", async () => {
    const titles = [];
    for (const ids of [[], ["s2"]]) {
      s.hub.ids = ids;
      s.start();
      await wait(0);
      expect(s.reason()).toBe("not-found");
      titles.push(JSON.stringify(s.cards.at(-1)!.body));
    }
    expect(titles[0]).not.toBe(titles[1]);
    s.hub.ids = ["s1"];
    await wait(POLL_INTERVAL_MS);
    expect(s.status().name).toBe("s1");
  });
});

describe("failures", () => {
  it("asks for a login without a request", async () => {
    s = setup(async () => null);
    s.start();
    await wait(DAY_MS);
    expect(s.reason()).toBe("no-credential");
    expect(s.requests).toEqual([]);
  });

  it("stops only when the hub refuses the login itself, until it is started again", async () => {
    s.hub.fail = () => reply(400, { message: "Failed to authenticate.", data: {} });
    s.start();
    await wait(DAY_MS);
    expect(s.reason()).toBe("unauthorized");
    expect(s.logins()).toBe(1);
    s.hub.fail = null;
    s.start();
    await wait(0);
    expect(s.status().stale).toBe(false);
  });

  it.each([
    [() => new Error("refused"), "offline", RETRY_BASE_MS],
    [() => Object.assign(new Error("x"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }), "offline", RETRY_BASE_MS],
    [() => reply(502), "unresponsive", RETRY_BASE_MS],
    [() => reply(200, { hello: "world" }), "internal", RETRY_BASE_MS],
    [() => reply(429), "rate-limited", LOGIN_RETRY_BASE_MS],
    [() => reply(403), "forbidden", LOGIN_RETRY_BASE_MS],
  ])("%s: says %s and tries again", async (fail, reason, retry) => {
    s.hub.fail = fail;
    s.start();
    await wait(0);
    expect(s.reason()).toBe(reason);
    await wait(retry - 1);
    expect(s.logins()).toBe(1);
    await wait(1);
    expect(s.logins()).toBe(2);
    // Days later it still tries, and finds the hub within the longest wait.
    await wait(3 * DAY_MS);
    s.hub.fail = null;
    await wait(RETRY_MAX_MS);
    expect(s.status().stale).toBe(false);
  });

  it("keeps the last values and marks them as outdated after some failures", async () => {
    s.start();
    await wait(0);
    s.hub.fail = () => reply(502);
    await wait(POLL_INTERVAL_MS);
    for (let failure = 1; failure < STALE_AFTER_FAILURES; failure += 1) {
      expect(s.status().stale).toBe(false);
      await wait(RETRY_BASE_MS * 2 ** (failure - 1));
    }
    expect(s.status()).toMatchObject({ stale: true, cpu: { percent: 40 } });
    s.service.setLayout(["ram"]);
    expect(s.status().stale).toBe(true);
    s.hub.fail = null;
    await wait(RETRY_MAX_MS);
    expect(s.status().stale).toBe(false);
  });

  it("says what is wrong, not that there are no values, when other cards are picked during an outage", async () => {
    s.start(["containers"]);
    await wait(0);
    s.hub.fail = () => new Error("refused");
    await wait(POLL_INTERVAL_MS);
    s.service.setLayout(["cpu"]);
    expect(s.reason()).toBe("offline");
    s.hub.fail = null;
    await wait(RETRY_MAX_MS);
    expect(s.status().cpu!.percent).toBe(40);
  });

  it("writes one line per outage, without the login, the token or an address", async () => {
    s.hub.fail = () => reply(502);
    s.start();
    await wait(60 * 60_000);
    expect(s.log.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(Object.values(s.log).map((each) => each.mock.calls))).not.toMatch(
      /s3cret|example|token-/,
    );
  });
});

describe("a stop", () => {
  it("is harmless without a run and cancels everything", async () => {
    s.service.stop();
    s.start();
    s.service.stop();
    await wait(DAY_MS);
    expect(s.requests).toEqual([]);
  });

  it("drops what is still loading: the login, the list, the values and a failure", async () => {
    const early = setup(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return LOGIN;
    });
    early.start();
    await wait(0);
    early.service.stop();
    await wait(1000);
    expect(early.requests).toEqual([]);

    for (const part of ["/systems/", "/system_stats/"]) {
      for (const failing of [false, true]) {
        const run = setup();
        run.hub.fail = (path) => {
          if (path.includes(part)) run.service.stop();
          return path.includes(part) && failing ? reply(502) : null;
        };
        run.start();
        await wait(DAY_MS);
        expect(run.cards).toEqual([]);
        expect(run.log.warn).not.toHaveBeenCalled();
      }
    }
  });
});
