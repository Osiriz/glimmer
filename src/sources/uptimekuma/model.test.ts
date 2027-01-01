import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
  parseStatusPageUrl,
  UPTIMEKUMA_DEFAULT_STYLE,
  UPTIMEKUMA_MAX_CHECKS,
  UPTIMEKUMA_MAX_MONITORS,
  UPTIMEKUMA_NAME_MAX_LENGTH,
  UPTIMEKUMA_URL_MAX_LENGTH,
  UptimekumaCardSchema,
} from "./model";
import { uptimekumaSettings } from "./settings";

describe("parseStatusPageUrl", () => {
  it.each([
    ["http://192.168.1.10:3001/status/home", "http://192.168.1.10:3001", "home"],
    ["https://kuma.example/status/home", "https://kuma.example", "home"],
    ["  192.168.1.10:3001/status/home  ", "http://192.168.1.10:3001", "home"],
    ["kuma.example/status/home", "http://kuma.example", "home"],
    ["HTTP://KUMA.EXAMPLE/Status/My-Home2", "http://kuma.example", "my-home2"],
    ["http://[::1]:3001/status/home", "http://[::1]:3001", "home"],
    ["http://kuma.example/status/home///", "http://kuma.example", "home"],
    ["http://kuma.example/status/home?a=/status/evil", "http://kuma.example", "home"],
    ["http://kuma.example/status/home/?a=1\n#b", "http://kuma.example", "home"],
    ["http://kuma.example/status/home#/dashboard", "http://kuma.example", "home"],
  ])("takes the server and the page from %j", (input, origin, slug) => {
    expect(parseStatusPageUrl(input)).toEqual({ origin, slug });
  });

  it.each([
    "http://kuma.example",
    "http://kuma.example/",
    "kuma.example",
    "kuma.example?x=1",
    "kuma.example#/status/home",
    "http://kuma.example/status",
    "http://kuma.example/status/",
    "http://kuma.example/status-page",
  ])("means the default page with %j", (input) => {
    expect(parseStatusPageUrl(input)).toEqual({ origin: "http://kuma.example", slug: "default" });
  });

  it.each([
    "",
    "   ",
    "ftp://kuma.example/status/home",
    "file:///status/home",
    "javascript:alert(1)//status/home",
    "http:/kuma.example/status/home",
    "http://user:pass@kuma.example/status/home",
    "http://user@kuma.example/status/home",
    "http://kuma.example:99999/status/home",
    "http://kuma.example/dashboard",
    "http://kuma.example/dashboard/1",
    "http://kuma.example/manage-status-page",
    "http://kuma.example/api/status-page/home",
    "http://kuma.example/kuma/status/home",
    "http://kuma.example//status/home",
    "http://kuma.example/status//home",
    "http://kuma.example/status/home/rss",
    "http://kuma.example/status/..",
    "http://kuma.example/status/../dashboard",
    "http://kuma.example/status/./home",
    "http://kuma.example/status/home.json",
    "http://kuma.example/status/%2e%2e",
    "http://kuma.example/status/a%2Fb",
    "http://kuma.example/status/..%2f..%2fapi",
    "http://kuma.example/status/a\\b",
    "http://kuma.example/status/a b",
    "http://kuma.example/status/a\nb",
    "http://kuma.example/status/a_b",
    "kuma.example/status/a://b",
    "http://kuma.example/status/-home",
    "http://kuma.example/status/home-",
    "http://kuma.example/status/a--b",
    "http://kuma.example/status/häuser",
    "http://kuma.example/status/home;x=1",
    "http://kuma.example/status/@evil.example",
    // Without a server; the parser would take "status" for it.
    "/status/home",
    "http:///status/home",
    "kuma.example\\status\\home",
  ])("refuses %j", (input) => {
    expect(parseStatusPageUrl(input)).toBeNull();
  });

  it("refuses an address that is too long and takes one at the limit", () => {
    const start = "http://kuma.example/status/";
    const atLimit = start + "a".repeat(UPTIMEKUMA_URL_MAX_LENGTH - start.length);
    expect(parseStatusPageUrl(atLimit)?.slug).toHaveLength(UPTIMEKUMA_URL_MAX_LENGTH - start.length);
    expect(parseStatusPageUrl(`${atLimit}a`)).toBeNull();
  });
});

const times = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value);

describe("UptimekumaCardSchema", () => {
  const check = { state: "up", pingMs: 5 };
  const monitor = {
    name: "NAS",
    state: "up",
    uptime: 99.99,
    pingMs: 5,
    sinceMinutes: null,
    sinceAtLeast: false,
    checks: [check],
  };
  const body = {
    kind: "status",
    stale: false,
    counts: { up: 1, down: 0, pending: 0, maintenance: 0, unknown: 0 },
    uptime: 99.99,
    lowestUptime: 99.99,
    pingMs: 5,
    slowestPingMs: 5,
    monitors: [monitor],
  };
  const accepts = (patch: object) =>
    UptimekumaCardSchema.safeParse({ style: UPTIMEKUMA_DEFAULT_STYLE, body: { ...body, ...patch } }).success;
  const withMonitor = (patch: object) => accepts({ monitors: [{ ...monitor, ...patch }] });

  it("takes a status and a message", () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ uptime: null, lowestUptime: null, pingMs: null, slowestPingMs: null })).toBe(true);
    const message = { kind: "message", reason: "idle", title: "a", detail: "b" };
    expect(UptimekumaCardSchema.safeParse({ style: UPTIMEKUMA_DEFAULT_STYLE, body: message }).success).toBe(
      true,
    );
    expect(UptimekumaCardSchema.safeParse({ body }).success).toBe(false);
  });

  it("limits the monitors, their checks and their names", () => {
    expect(accepts({ monitors: [] })).toBe(false);
    expect(accepts({ monitors: times(UPTIMEKUMA_MAX_MONITORS, monitor) })).toBe(true);
    expect(accepts({ monitors: times(UPTIMEKUMA_MAX_MONITORS + 1, monitor) })).toBe(false);
    expect(withMonitor({ checks: times(UPTIMEKUMA_MAX_CHECKS, check) })).toBe(true);
    expect(withMonitor({ checks: times(UPTIMEKUMA_MAX_CHECKS + 1, check) })).toBe(false);
    expect(withMonitor({ name: "a".repeat(UPTIMEKUMA_NAME_MAX_LENGTH) })).toBe(true);
    expect(withMonitor({ name: "a".repeat(UPTIMEKUMA_NAME_MAX_LENGTH + 1) })).toBe(false);
  });

  it.each([
    { uptime: 100.01 },
    { uptime: -1 },
    { pingMs: 1.5 },
    { pingMs: -1 },
    { sinceMinutes: -1 },
    { sinceMinutes: 0.5 },
    { state: "ok" },
    { checks: [{ state: "up" }] },
  ])("refuses a monitor with %j", (patch) => {
    expect(withMonitor(patch)).toBe(false);
  });
});

it("starts without an address", () => {
  expect(z.object(uptimekumaSettings).parse({}).uptimekumaUrl).toBe("");
});
