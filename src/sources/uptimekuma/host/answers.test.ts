import { describe, expect, it } from "vitest";
import {
  UPTIMEKUMA_MAX_CHECKS,
  UPTIMEKUMA_MAX_MONITORS,
  UPTIMEKUMA_NAME_MAX_LENGTH,
  UptimekumaStatusSchema,
} from "../model";
import type { Monitor, UptimekumaStatus } from "../model";
import {
  buildStatus,
  CACHE_MS,
  HeartbeatResponseSchema,
  MAX_READ_MONITORS,
  MIN_SILENCE_MS,
  PageResponseSchema,
} from "./answers";

const NOW = Date.UTC(2026, 11, 25, 12);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const [DOWN, UP, PENDING, MAINTENANCE] = [0, 1, 2, 3];

const time = (agoMs: number) => new Date(NOW - agoMs).toISOString().replace("T", " ").replace("Z", "");
const beat = (code: unknown, agoMs: number, ping: unknown = null) => ({
  status: code,
  time: time(agoMs),
  msg: "",
  ping,
});
// One check a minute, the last one right now.
const beats = (...states: (number | undefined)[]) =>
  states.map((code, index) => beat(code, (states.length - 1 - index) * MINUTE));

// Five checks at a steady pace.
const every = (gapMs: number, agoMs: number, state = UP) =>
  [4, 3, 2, 1, 0].map((index) => beat(state, agoMs + index * gapMs));

const page = (...groups: unknown[]) => ({
  config: { slug: "home" },
  incident: null,
  publicGroupList: groups,
  maintenanceList: [],
});
const group = (...monitorList: unknown[]) => ({ id: 1, name: "All", weight: 1, monitorList });
const entry = (id: number, name: unknown = `M${id}`) => ({ id, name, sendUrl: 1, type: "http" });

function status(
  monitors: unknown[],
  heartbeatList: Record<string, unknown>,
  uptimeList: unknown = {},
  now = NOW,
): UptimekumaStatus {
  const built = buildStatus(
    {
      monitors: PageResponseSchema.parse(page(group(...monitors))),
      checks: HeartbeatResponseSchema.parse({ heartbeatList, uptimeList }),
    },
    now,
    false,
  );
  return UptimekumaStatusSchema.parse(built);
}
function monitor(checks: unknown, uptime: unknown = 1, now = NOW): Monitor {
  const only = status([entry(1)], { 1: checks }, { "1_24": uptime }, now).monitors[0];
  if (!only) throw new Error("no monitor");
  return only;
}

describe("PageResponseSchema", () => {
  it("lists each monitor once, in the order of the page, and drops its address", () => {
    const answer = page(
      group({ ...entry(7, "NAS"), url: "http://nas.example" }, entry(2, "Router")),
      group(entry(7, "NAS"), entry(1, "Mail")),
    );
    expect(PageResponseSchema.parse(answer)).toEqual([
      { id: 7, name: "NAS" },
      { id: 2, name: "Router" },
      { id: 1, name: "Mail" },
    ]);
  });

  it("loses only what is broken", () => {
    const answer = page(
      null,
      { name: "without a list" },
      { monitorList: "x" },
      group(null, "x", {}, entry(0), entry(-1), entry(1.5), { id: "3", name: "x" }, entry(4)),
    );
    expect(PageResponseSchema.parse(answer)).toEqual([{ id: 4, name: "M4" }]);
  });

  it.each([[{}], [[]], [null], ["x"], [{ publicGroupList: {} }]])(
    "refuses a foreign answer: %j",
    (answer) => {
      expect(PageResponseSchema.safeParse(answer).success).toBe(false);
    },
  );

  it("reads a bounded number of monitors", () => {
    const many = Array.from({ length: MAX_READ_MONITORS + 5 }, (_, index) => entry(index + 1));
    expect(PageResponseSchema.parse(page(group(...many)))).toHaveLength(MAX_READ_MONITORS);
  });

  it.each([
    ["  Mail \r\n\t server ", "Mail server"],
    ["a\u0000b\u0007c", "abc"],
    ["\u202Egnp.exe\u2066\u200F\u061C", "gnp.exe"],
    ["half \uD83D pair", "half  pair"],
    ["👩‍💻 dev", "👩‍💻 dev"],
    ["<b>x</b>", "<b>x</b>"],
  ])("cleans the name %j", (raw, name) => {
    expect(PageResponseSchema.parse(page(group(entry(1, raw))))[0]?.name).toBe(name);
  });

  it.each([[undefined], [null], [42], [""], ["  \n"], ["\u202E"], ["\uDC00"]])(
    "names a monitor without a name by its id: %j",
    (raw) => {
      const name = PageResponseSchema.parse(page(group({ id: 12, name: raw })))[0]?.name;
      expect(name).toContain("12");
    },
  );

  it("cuts a long name without splitting a character", () => {
    const fits = "a".repeat(UPTIMEKUMA_NAME_MAX_LENGTH);
    const names = PageResponseSchema.parse(
      page(group(entry(1, fits), entry(2, `${fits}b`), entry(3, `${fits.slice(1)}😀`))),
    ).map(({ name }) => name);
    expect(names).toEqual([fits, fits, fits.slice(1)]);
    // White space around the name does not count, and the cut leaves none.
    const spaced = [`  ${fits}`, `${fits.slice(1)} b`].map((raw) => entry(1, raw));
    expect(spaced.map((raw) => PageResponseSchema.parse(page(group(raw)))[0]?.name)).toEqual([
      fits,
      fits.slice(1),
    ]);
  });
});

describe("HeartbeatResponseSchema", () => {
  it("reads the state, the time and the rounded response time of the checks", () => {
    const answer = {
      heartbeatList: {
        3: [beat(UP, 60_000, 12.6), beat(DOWN, 0), beat(PENDING, 0, 0), beat(MAINTENANCE, 0)],
      },
      uptimeList: { "3_24": 0.5 },
    };
    expect(HeartbeatResponseSchema.parse(answer).get(3)).toEqual({
      checks: [
        { state: "up", pingMs: 13, at: NOW - 60_000 },
        { state: "down", pingMs: null, at: NOW },
        { state: "pending", pingMs: 0, at: NOW },
        { state: "maintenance", pingMs: null, at: NOW },
      ],
      uptime: 0.5,
    });
  });

  it("keeps a check that cannot be read as an unknown one", () => {
    const list = [null, "x", {}, { status: "1", time: 5, ping: "7" }, beat(9, 0, -1), beat(UP, 0, 1e300)];
    const nothing = { state: "unknown", pingMs: null, at: null };
    expect(HeartbeatResponseSchema.parse({ heartbeatList: { 1: list } }).get(1)).toEqual({
      checks: [
        nothing,
        nothing,
        nothing,
        nothing,
        { state: "unknown", pingMs: null, at: NOW },
        { state: "up", pingMs: null, at: NOW },
      ],
      uptime: null,
    });
  });

  it.each([
    ["2026-12-25 12:00:00", NOW],
    ["2026-12-25T12:00:00.000Z", NOW],
    ["2026-12-25 12:00:00.250", NOW + 250],
    ["2026-13-25 12:00:00", null],
    ["2026-12-25 25:00:00", null],
    ["2026-12-25 12:00:00+02:00", null],
    ["at 2026-12-25 12:00:00", null],
    ["2026-12-25", null],
    ["", null],
  ])("reads the time %j as UTC", (text, at) => {
    const answer = { heartbeatList: { 1: [{ status: 1, time: text }] } };
    expect(HeartbeatResponseSchema.parse(answer).get(1)?.checks[0]?.at).toBe(at);
  });

  it("takes only ids and survives broken lists", () => {
    const answer = {
      heartbeatList: {
        1: "x",
        2: null,
        "03": [],
        "-4": [],
        name: [],
        "": [],
        "1e3": [],
        ["9".repeat(16)]: [],
      },
      uptimeList: [],
    };
    expect([...HeartbeatResponseSchema.parse(answer)]).toEqual([
      [1, { checks: [], uptime: null }],
      [2, { checks: [], uptime: null }],
    ]);
  });

  it("reads a bounded number of monitors", () => {
    const many = Array.from({ length: MAX_READ_MONITORS + 5 }, (_, index) => [index + 1, []] as const);
    expect(HeartbeatResponseSchema.parse({ heartbeatList: Object.fromEntries(many) }).size).toBe(
      MAX_READ_MONITORS,
    );
  });

  it.each([[{}], [null], [{ heartbeatList: [] }], [{ heartbeatList: "secret" }]])(
    "refuses a foreign answer: %j",
    (answer) => {
      expect(HeartbeatResponseSchema.safeParse(answer).success).toBe(false);
    },
  );
});

describe("buildStatus", () => {
  it("is nothing for a page without monitors", () => {
    expect(buildStatus({ monitors: [], checks: new Map() }, NOW, false)).toBeNull();
  });

  it("passes the mark for outdated data on", () => {
    const data = { monitors: [{ id: 1, name: "NAS" }], checks: new Map() };
    expect(buildStatus(data, NOW, true)?.stale).toBe(true);
    expect(buildStatus(data, NOW, false)?.stale).toBe(false);
  });

  it("puts problems first and keeps the order of the page within a state", () => {
    const built = status(
      [1, 2, 3, 4, 5, 6, 7].map((id) => entry(id)),
      {
        1: beats(UP),
        2: beats(MAINTENANCE),
        3: beats(DOWN),
        4: beats(PENDING),
        5: beats(UP),
        7: beats(DOWN),
      },
    );
    expect(built.monitors.map(({ name, state }) => [name, state])).toEqual([
      ["M3", "down"],
      ["M7", "down"],
      ["M4", "pending"],
      ["M6", "unknown"],
      ["M2", "maintenance"],
      ["M1", "up"],
      ["M5", "up"],
    ]);
    expect(built.counts).toEqual({ up: 2, down: 2, pending: 1, maintenance: 1, unknown: 1 });
  });

  it("counts and averages also the monitors the list has no room for", () => {
    const ids = Array.from({ length: UPTIMEKUMA_MAX_MONITORS + 40 }, (_, index) => index + 1);
    const built = status(
      ids.map((id) => entry(id)),
      Object.fromEntries(ids.map((id) => [id, [beat(id === 100 ? DOWN : UP, 0, id <= 60 ? 10 : 20)]])),
      Object.fromEntries(ids.map((id) => [`${id}_24`, id <= 50 ? 1 : 0.5])),
    );
    expect(built.monitors).toHaveLength(UPTIMEKUMA_MAX_MONITORS);
    expect(built.monitors[0]?.name).toBe("M100");
    expect(built.counts).toMatchObject({ up: 99, down: 1 });
    expect(built.uptime).toBe(75);
    // The mean over the 99 that are up: (60 * 10 + 39 * 20) / 99.
    expect(built.pingMs).toBe(14);
    // Both limits are those of monitors that are not in the list.
    expect(built).toMatchObject({ lowestUptime: 50, slowestPingMs: 20 });
    expect(built.monitors.slice(1).every(({ pingMs }) => pingMs === 10)).toBe(true);
  });

  it("has no averages when nothing is known", () => {
    expect(status([entry(1), entry(2)], { 2: beats(DOWN) })).toMatchObject({
      uptime: null,
      lowestUptime: null,
      pingMs: null,
      slowestPingMs: null,
    });
  });

  it("carries the latest checks only, without their time", () => {
    const { checks, pingMs } = monitor(
      Array.from({ length: 120 }, (_, index) => beat(UP, (119 - index) * MINUTE, index)),
    );
    expect(checks).toHaveLength(UPTIMEKUMA_MAX_CHECKS);
    expect(checks[0]).toEqual({ state: "up", pingMs: 70 });
    expect(checks.at(-1)).toEqual({ state: "up", pingMs: 119 });
    expect(pingMs).toBe(119);
  });
});

describe("the uptime", () => {
  it.each([
    [1, 100],
    [0.99996, 99.99],
    [0.9999, 99.99],
    [0.98765, 98.77],
    [0.5, 50],
    [0, 0],
    [1.5, 100],
    [-1, 0],
    [null, null],
    ["1", null],
  ])("shows the share %j as %j", (ratio, percent) => {
    expect(monitor(beats(UP), ratio).uptime).toBe(percent);
  });

  it("does not round the mean up to 100 either", () => {
    const ids = [1, 2, 3, 4, 5];
    const built = status(
      ids.map((id) => entry(id)),
      Object.fromEntries(ids.map((id) => [id, beats(UP)])),
      { "1_24": 0.9999, "2_24": 1, "3_24": 1, "4_24": 1, "5_24": 1 },
    );
    expect(built.uptime).toBe(99.99);
  });

  it("is unknown without a check in the last 24 hours: Uptime Kuma says 0 then", () => {
    expect(monitor([], 0).uptime).toBeNull();
    expect(monitor([beat(UP, DAY)], 0).uptime).toBe(0);
    expect(monitor([beat(UP, DAY + 1)], 0).uptime).toBeNull();
    expect(monitor([{ status: 1, time: "" }], 0).uptime).toBeNull();
  });
});

describe("a monitor that went silent", () => {
  it("is unknown once its latest check is much older than usual", () => {
    const minimum = MIN_SILENCE_MS + CACHE_MS;
    expect(monitor(every(20_000, minimum)).state).toBe("up");
    expect(monitor(every(20_000, minimum + 1))).toMatchObject({ state: "unknown", sinceMinutes: 6 });
    const slow = 3 * 10 * MINUTE + CACHE_MS;
    expect(monitor(every(10 * MINUTE, slow)).state).toBe("up");
    expect(monitor(every(10 * MINUTE, slow + 1)).state).toBe("unknown");
    expect(monitor(every(20_000, minimum + 1, DOWN)).state).toBe("unknown");
  });

  it("takes the median of the gaps, and of two middle ones the shorter", () => {
    const ago = MIN_SILENCE_MS + CACHE_MS + 1;
    // Paused for a day in between: that is not its rhythm.
    expect(monitor([beat(UP, DAY), beat(UP, ago + MINUTE), beat(UP, ago)]).state).toBe("unknown");
    // Gaps of 1, 10 and 10 minutes.
    const slow = [21, 20, 10, 0].map((minutes) => beat(UP, ago + minutes * MINUTE));
    expect(monitor(slow).state).toBe("up");
  });

  it("follows a changed interval after a few checks, however many old ones are known", () => {
    const hour = 60 * MINUTE;
    // Checked every minute before, then hourly; the latest check was 50 minutes ago.
    const raised = (hourly: number) => [
      ...Array.from({ length: 90 }, (_, index) =>
        beat(UP, 50 * MINUTE + hourly * hour + (89 - index) * MINUTE),
      ),
      ...Array.from({ length: hourly }, (_, index) => beat(UP, 50 * MINUTE + (hourly - 1 - index) * hour)),
    ];
    expect(monitor(raised(2)).state).toBe("unknown");
    expect(monitor(raised(3)).state).toBe("up");
  });

  it("does not take the retries before an outage for its rhythm", () => {
    const outage = [
      beat(UP, 80 * MINUTE),
      ...[50, 49, 48, 47, 46, 45].map((minutes) => beat(PENDING, minutes * MINUTE)),
      beat(DOWN, 44 * MINUTE),
    ];
    expect(monitor(outage)).toMatchObject({ state: "down", sinceMinutes: 44 });
  });

  it("ignores gaps that cannot be known", () => {
    const ago = MIN_SILENCE_MS + CACHE_MS + 1;
    const odd = [beat(UP, ago), { status: 1, time: "x" }, beat(UP, ago), beat(UP, ago + DAY), beat(UP, ago)];
    expect(monitor(odd.slice(0, 3)).state).toBe("unknown");
    expect(monitor([beat(UP, ago), beat(UP, ago)]).state).toBe("unknown");
    // Only the last gap counts, and it is a long one.
    expect(monitor(odd).state).toBe("up");
    // The same check listed twice is no gap: the rhythm stays the one of ten minutes.
    const twice = [beat(UP, ago + 10 * MINUTE), beat(UP, ago), beat(UP, ago), beat(UP, ago)];
    expect(monitor(twice).state).toBe("up");
  });

  it("may stay in maintenance", () => {
    expect(monitor([beat(MAINTENANCE, 90 * MINUTE)])).toMatchObject({
      state: "maintenance",
      sinceMinutes: 90,
      sinceAtLeast: true,
    });
  });

  it("is unknown when the time of the latest check is, and when there is none", () => {
    expect(monitor([beat(UP, MINUTE), { status: 1, time: "x" }])).toMatchObject({
      state: "unknown",
      sinceMinutes: null,
      sinceAtLeast: false,
    });
    expect(monitor([])).toEqual({
      name: "M1",
      state: "unknown",
      uptime: null,
      pingMs: null,
      sinceMinutes: null,
      sinceAtLeast: false,
      checks: [],
    });
  });

  it("is not silent when its check lies in the future", () => {
    expect(monitor([beat(UP, -60 * MINUTE)]).state).toBe("up");
    expect(monitor([beat(DOWN, -60 * MINUTE)]).sinceMinutes).toBe(0);
  });
});

describe("how long the state has lasted", () => {
  it("counts from the first check of the state", () => {
    expect(monitor(beats(DOWN, UP, DOWN, DOWN, DOWN))).toMatchObject({
      state: "down",
      sinceMinutes: 2,
      sinceAtLeast: false,
    });
    expect(monitor(beats(UP, DOWN, PENDING), 1, NOW + 59_999)).toMatchObject({
      state: "pending",
      sinceMinutes: 0,
      sinceAtLeast: false,
    });
  });

  it("is a lower limit when no other state is known", () => {
    expect(monitor(beats(DOWN, DOWN, DOWN))).toMatchObject({ sinceMinutes: 2, sinceAtLeast: true });
  });

  it("is not given while it is up: the card would change every minute", () => {
    expect(monitor(beats(DOWN, UP, UP))).toMatchObject({ sinceMinutes: null, sinceAtLeast: false });
  });

  it("is not known when the time of that first check is not", () => {
    expect(monitor([{ status: 0, time: "x" }, beat(DOWN, 0)])).toMatchObject({
      state: "down",
      sinceMinutes: null,
      sinceAtLeast: false,
    });
  });

  it("is the age of the latest check for an unknown state", () => {
    expect(monitor([beat(9, 5 * MINUTE), beat(9, 2 * MINUTE)])).toMatchObject({
      state: "unknown",
      sinceMinutes: 2,
      sinceAtLeast: false,
    });
    expect(monitor([beat(9, 2 * MINUTE)])).toMatchObject({ sinceMinutes: 2, sinceAtLeast: false });
  });
});
