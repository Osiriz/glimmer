import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, env, shared, service, api } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return {
    handlers: registry,
    env: {
      ipc: { handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)) },
      fetchFn: vi.fn(),
    },
    shared: {
      authorize: vi.fn(),
      publishCard: vi.fn(),
      start: vi.fn(),
      register: vi.fn(() => ({ refreshSoon: vi.fn(), stop: vi.fn() })),
      args: [] as unknown[],
    },
    service: { options: null as Record<string, unknown> | null, start: vi.fn() },
    api: { findPlaces: vi.fn() },
  };
});

// The real registration of the channels (sender and argument checks) around fake flows.
vi.mock("../../../sourcekit/host/templateSourceIpc", async (importOriginal) => ({
  TemplateSourceIpc: class
    extends (await importOriginal<typeof TemplateSourceIpcModule>()).TemplateSourceIpc
  {
    override authorize = shared.authorize;
    override publishCard = shared.publishCard;
    override start = shared.start;
    override register = shared.register;
    constructor(...args: ConstructorParameters<typeof TemplateSourceIpcModule.TemplateSourceIpc>) {
      super(...args);
      shared.args = args;
    }
  },
}));
vi.mock("./service", () => ({
  WeatherService: class {
    start = service.start;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));
vi.mock("./api", () => ({ findPlaces: api.findPlaces }));

import { registerWeatherIpc } from "./ipc";

const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const options = { host: {}, log, isMainRenderer: () => true, getMainWindow: () => null };
const place = [52.52, 13.41, "Europe/Berlin", "Berlin"] as const;
let handle: unknown;

/**
 * Call a registered handler.
 * @param channel the IPC channel
 * @param args the arguments after the event
 * @returns the handler's result
 */
function call(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
}

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  handle = registerWeatherIpc(options as never, env as never);
});

describe("registerWeatherIpc", () => {
  it("shares the common wiring under the weather prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("weather");
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("registers search and start", () => {
    expect([...handlers.keys()].toSorted()).toEqual(["weather:search", "weather:start"]);
  });

  it.each([
    ["weather:search", ["Berlin"]],
    ["weather:start", [...place]],
  ])("%s authorizes its sender first", async (channel, args) => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call(channel, ...args)).rejects.toThrow("Unauthorized");
    expect(api.findPlaces).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it.each([
    ["weather:search", ["B"]],
    ["weather:search", []],
    ["weather:start", [100, 13.41, "Europe/Berlin", "Berlin"]],
    ["weather:start", [52.52, 13.41, "Not/AZone", "Berlin"]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
  });
});

describe("weather:search", () => {
  it("looks the term up with the environment's fetch function", async () => {
    api.findPlaces.mockResolvedValue({ ok: true, places: [{ name: "Berlin" }] });
    await expect(call("weather:search", "Berlin")).resolves.toEqual({
      ok: true,
      places: [{ name: "Berlin" }],
    });
    const [fetchFn, query] = api.findPlaces.mock.calls[0]!;
    expect(query).toBe("Berlin");
    (fetchFn as (url: string, init: unknown) => unknown)("https://x", { method: "GET" });
    expect(env.fetchFn).toHaveBeenCalledWith("https://x", { method: "GET" });
  });

  it("logs why a search failed, but not the search term", async () => {
    api.findPlaces.mockImplementation(async (_fetch, _query, onFailure: (report: string) => void) => {
      onFailure("server 503");
      return { ok: false, reason: "error" };
    });
    await call("weather:search", "Secretville");
    expect(JSON.stringify([log.info.mock.calls, log.warn.mock.calls])).not.toContain("Secretville");
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("(server 503)");
  });
});

describe("weather:start", () => {
  it("starts without a precondition, for the checked place", async () => {
    await call("weather:start", ...place);
    const [precondition, run] = shared.start.mock.calls[0] as [unknown, () => unknown];
    expect(precondition).toBeNull();
    await run();
    expect(service.start).toHaveBeenCalledWith({
      latitude: 52.52,
      longitude: 13.41,
      timeZone: "Europe/Berlin",
      name: "Berlin",
    });
  });
});

describe("the service", () => {
  it("shows the Connected badge only for fresh forecast data", () => {
    const onCard = service.options!["onCard"] as (card: { kind: string; stale?: boolean }) => void;
    onCard({ kind: "forecast" });
    onCard({ kind: "forecast", stale: true });
    onCard({ kind: "error" });
    expect(shared.publishCard.mock.calls.map((entry) => entry[1])).toEqual([true, false, false]);
  });

  it("fetches with the environment's fetch function and logs through the source's logger", () => {
    (service.options!["fetchFn"] as (url: string, init: unknown) => unknown)("https://y", {});
    expect(env.fetchFn).toHaveBeenCalledWith("https://y", {});
    expect(service.options!["log"]).toBe(log);
  });
});
