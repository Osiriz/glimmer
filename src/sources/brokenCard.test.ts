/**
 * An answer that passes its schema but breaks the building of the card: a bug, not an outage. The sources have to keep
 * the card of the last good answer, mark it as outdated, go on asking, and say in the log that it is their own fault.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchLike, FetchResponse } from "../core/http";
import type { SourceLog } from "../sourcekit/host/polling/outageLog";
import { AdguardhomeService } from "./adguardhome/host/service";
import { BeszelService } from "./beszel/host/service";
import { BESZEL_DEFAULT_STYLE } from "./beszel/model";
import { CustomapiService } from "./customapi/host/service";
import { CUSTOMAPI_DEFAULT_STYLE } from "./customapi/model";
import { pathOf, valuesSetup } from "./customapi/testData";
import { LhmService } from "./lhm/host/service";
import { LHM_DEFAULT_LAYOUT, LHM_DEFAULT_STYLE } from "./lhm/model";
import { OpenrouterService } from "./openrouter/host/service";
import { PiholeService } from "./pihole/host/service";
import { UnraidService } from "./unraid/host/service";
import { UptimekumaService } from "./uptimekuma/host/service";
import { UPTIMEKUMA_DEFAULT_STYLE } from "./uptimekuma/model";
import { WeatherService } from "./weather/host/service";

const state = vi.hoisted(() => ({ broken: false }));

/**
 * Let a card builder fail for a fresh card while `state.broken` is set; an outdated card can always be built.
 * @param build the real builder
 * @param staleAt the position of its `stale` argument
 * @returns the builder to use
 */
const fragile = vi.hoisted(() => (build: unknown, staleAt: number) => (...args: unknown[]): unknown => {
  if (state.broken && args[staleAt] === false) throw new TypeError("no such field");
  return (build as (...rest: unknown[]) => unknown)(...args);
});

type Exports = Record<string, unknown>;
vi.mock("./unraid/model", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildStatusCard: fragile(real["buildStatusCard"], 1) };
});
vi.mock("./pihole/model", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildStatusCard: fragile(real["buildStatusCard"], 1) };
});
vi.mock("./adguardhome/model", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildStatusCard: fragile(real["buildStatusCard"], 1) };
});
vi.mock("./uptimekuma/host/answers", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildStatus: fragile(real["buildStatus"], 2) };
});
vi.mock("./beszel/host/status", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildBeszelStatus: fragile(real["buildBeszelStatus"], 1) };
});
vi.mock("./customapi/body", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildBody: fragile(real["buildBody"], 4) };
});
vi.mock("./weather/model", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildForecastCard: fragile(real["buildForecastCard"], 1) };
});
vi.mock("./openrouter/model", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildUsageCard: fragile(real["buildUsageCard"], 2) };
});
vi.mock("./lhm/model", async (original) => {
  const real = await original<Exports>();
  return { ...real, buildLhmStatus: fragile(real["buildLhmStatus"], 1) };
});

/** What every service gets. */
interface Environment {
  readonly fetchFn: FetchLike;
  readonly onCard: (card: unknown) => void;
  readonly log: SourceLog;
}

interface Case {
  readonly name: string;
  /** The answer of the server for an address. */
  readonly answer: (url: string, body: string) => unknown;
  /** Start the service. */
  readonly start: (environment: Environment) => { stop(): unknown };
}

const secret = () => Promise.resolve("secret");
const CASES: readonly Case[] = [
  {
    name: "Unraid",
    answer: () => ({ data: { info: { os: { hostname: "tower" } }, metrics: { cpu: { percentTotal: 40 } } } }),
    start: (environment) => {
      const service = new UnraidService({ ...environment, loadKey: secret });
      service.start("http://tower.local");
      return service;
    },
  },
  {
    name: "Pi-hole",
    answer: (url) =>
      url.endsWith("/auth")
        ? { session: { valid: true, sid: "sid" } }
        : {
            queries: {
              total: 9,
              blocked: 1,
              percent_blocked: 1,
              unique_domains: 1,
              cached: 0,
              frequency: 0,
            },
          },
    start: (environment) => {
      const service = new PiholeService({ ...environment, loadPassword: secret });
      service.start("http://pi.local");
      return service;
    },
  },
  {
    name: "AdGuard Home",
    answer: (url) =>
      url.endsWith("/status")
        ? { protection_enabled: true }
        : url.endsWith("/stats/config")
          ? { enabled: true }
          : { time_units: "hours", num_dns_queries: 9, num_blocked_filtering: 1, dns_queries: [4, 5] },
    start: (environment) => {
      const service = new AdguardhomeService({ ...environment, loadLogin: () => Promise.resolve(null) });
      service.start("http://adguard.local");
      return service;
    },
  },
  {
    name: "Uptime Kuma",
    // Each request takes its half.
    answer: () => ({
      publicGroupList: [{ monitorList: [{ id: 1, name: "NAS" }] }],
      heartbeatList: { 1: [] },
    }),
    start: (environment) => {
      const service = new UptimekumaService(environment);
      service.start({ origin: "http://kuma.local", slug: "home" }, UPTIMEKUMA_DEFAULT_STYLE);
      return service;
    },
  },
  {
    name: "Beszel",
    answer: (url) =>
      url.endsWith("/auth-with-password")
        ? { token: "token" }
        : url.includes("/systems/")
          ? { items: [{ id: "s1", name: "homelab", status: "up", updated: "1", info: {} }] }
          : { items: [{ created: "2026-06-17 12:34:00.000Z", stats: { cpu: 40 } }] },
    start: (environment) => {
      const service = new BeszelService({
        ...environment,
        loadLogin: () => Promise.resolve("me@example.test:pw"),
      });
      service.start({ origin: "http://hub.local", systemId: "s1" }, BESZEL_DEFAULT_STYLE, ["cpu"], true);
      return service;
    },
  },
  {
    name: "Custom API",
    answer: () => ({ power: 1 }),
    start: (environment) => {
      const service = new CustomapiService(environment);
      service.start(
        "main",
        { address: "http://api.local/", login: { type: "none" } },
        valuesSetup([{ label: "Power", path: pathOf("power"), display: { kind: "text" } }]),
        CUSTOMAPI_DEFAULT_STYLE,
        0,
      );
      return service;
    },
  },
  {
    name: "Weather",
    answer: () => ({
      utc_offset_seconds: 3600,
      current: {
        time: "2026-12-06T10:15",
        temperature_2m: 5,
        apparent_temperature: 2,
        weather_code: 3,
        is_day: 1,
        wind_gusts_10m: 10,
      },
    }),
    start: (environment) => {
      const service = new WeatherService(environment);
      service.start({ latitude: 52.52, longitude: 13.41, timeZone: "Europe/Berlin", name: "Berlin" });
      return service;
    },
  },
  {
    name: "OpenRouter",
    answer: (url) =>
      url.endsWith("/credits") ? { data: { total_credits: 9, total_usage: 4 } } : { data: { data: [] } },
    start: (environment) => {
      const service = new OpenrouterService({ ...environment, loadKey: secret });
      service.start(null);
      return service;
    },
  },
  {
    name: "LibreHardwareMonitor",
    answer: () => ({
      Text: "Sensor",
      Children: [
        {
          Text: "PC",
          Children: [
            {
              Text: "CPU",
              HardwareId: "/amdcpu/0",
              Children: [
                { Text: "CPU Total", SensorId: "/amdcpu/0/load/0", Type: "Load", RawValue: "40,0 %" },
              ],
            },
          ],
        },
      ],
    }),
    start: (environment) => {
      const service = new LhmService({ ...environment, loadLogin: () => Promise.resolve(null) });
      service.start("http://localhost:8085", LHM_DEFAULT_STYLE, LHM_DEFAULT_LAYOUT, false);
      return service;
    },
  },
];

function reply(body: unknown): FetchResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  state.broken = false;
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each(CASES)("$name with a card that cannot be built", ({ answer, start }) => {
  it("keeps the last good card, marks it as outdated, goes on asking and recovers", async () => {
    let requests = 0;
    const cards: unknown[] = [];
    const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
    const service = start({
      fetchFn: (url, init) => {
        requests += 1;
        return Promise.resolve(reply(answer(url, init.body ?? "")));
      },
      onCard: (card) => cards.push(card),
      log,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(cards).toHaveLength(1);
    expect(JSON.stringify(cards[0])).toContain('"stale":false');
    log.warn.mockClear();

    state.broken = true;
    await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    // LibreHardwareMonitor gives the old numbers up after a while; the others keep them.
    expect(JSON.stringify(cards[1])).toContain('"stale":true');
    expect(JSON.stringify(cards.at(-1))).not.toContain('"stale":false');
    const failures = log.warn.mock.calls.map(([line]) => String(line));
    expect(failures.filter((line) => line.includes("(internal"))).toHaveLength(1);
    const before = requests;
    await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    expect(requests).toBeGreaterThan(before);

    state.broken = false;
    await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    expect(JSON.stringify(cards.at(-1))).toContain('"stale":false');
    expect(log.notice).toHaveBeenCalledTimes(1);
    void service.stop();
  });
});
