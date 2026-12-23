import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, listeners, env, shared, service, api } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const onRegistry = new Map<string, (event: unknown, ...args: unknown[]) => void>();
  return {
    handlers: registry,
    listeners: onRegistry,
    env: {
      ipc: {
        handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)),
        on: vi.fn((channel: string, listener: never) => onRegistry.set(channel, listener)),
      },
      fetchFn: vi.fn(),
    },
    shared: {
      authorize: vi.fn(),
      publishCard: vi.fn(),
      start: vi.fn(),
      register: vi.fn(() => ({ refreshSoon: vi.fn(), stop: vi.fn() })),
      args: [] as unknown[],
    },
    service: {
      options: null as Record<string, unknown> | null,
      start: vi.fn(),
      setStyle: vi.fn(),
      setPageSeconds: vi.fn(),
    },
    api: { checkFeed: vi.fn() },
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
  RssService: class {
    start = service.start;
    setStyle = service.setStyle;
    setPageSeconds = service.setPageSeconds;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));
vi.mock("./api", () => ({ checkFeed: api.checkFeed }));

import { registerRssIpc } from "./ipc";

const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const isMainRenderer = vi.fn(() => true);
const options = { host: {}, log, isMainRenderer, getMainWindow: () => null };
let handle: unknown;

// Call a registered handler.
function call(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
}

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  listeners.clear();
  isMainRenderer.mockReturnValue(true);
  handle = registerRssIpc(options as never, env as never);
});

describe("registerRssIpc", () => {
  it("shares the common wiring under the rss prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("rss");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("registers its channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual(["rss:check", "rss:start"]);
    expect([...listeners.keys()].toSorted()).toEqual(["rss:setPageSeconds", "rss:setStyle"]);
  });

  it.each([
    ["rss:check", ["https://a.example/feed"]],
    ["rss:start", [["https://a.example/feed"], 0, 7, "dark", 30]],
  ])("%s authorizes its sender first", async (channel, args) => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call(channel, ...args)).rejects.toThrow("Unauthorized");
    expect(api.checkFeed).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it.each([
    ["rss:check", []],
    ["rss:check", [42]],
    ["rss:check", ["x".repeat(3000)]],
    ["rss:start", [[], 0, 7, "dark", 30]],
    ["rss:start", [["https://a.example/feed"], 999, 7, "dark", 30]],
    ["rss:start", [["https://a.example/feed"], 0, 999, "dark", 30]],
    ["rss:start", [["https://a.example/feed"], 0, 7, "blue", 30]],
    ["rss:start", [["https://a.example/feed"], 0, 7, "dark", 45]],
    ["rss:start", [Array.from({ length: 9 }, (_, i) => `https://a.example/${i}`), 0, 7, "dark", 30]],
    ["rss:start", [["https://a.example/feed"], 0, 7, "dark"]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
    expect(api.checkFeed).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
  });
});

describe("rss:check", () => {
  it("hands the typed address to the check and returns its answer", async () => {
    api.checkFeed.mockResolvedValue({ ok: true, title: "News", entries: 3 });
    await expect(call("rss:check", "https://a.example/feed")).resolves.toEqual({
      ok: true,
      title: "News",
      entries: 3,
    });
    expect(api.checkFeed).toHaveBeenCalledWith(
      expect.any(Function),
      "https://a.example/feed",
      expect.any(Function),
    );
  });

  it("logs why a check failed, without the address", async () => {
    api.checkFeed.mockImplementation(async (_fetch, _text, onFailure: (report: string) => void) => {
      onFailure("network ENOTFOUND");
      return { ok: false, reason: "unreachable" };
    });
    await call("rss:check", "https://a.example/feed");
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    const line = String(options.log.warn.mock.calls[0]?.[0]);
    expect(line).toContain("(network ENOTFOUND)");
    expect(line).not.toContain("a.example");
  });
});

describe("rss:start", () => {
  it("starts the service with normalized, unique addresses and the colours, without a precondition", async () => {
    await call(
      "rss:start",
      [" https://a.example/feed#x ", "https://b.example/rss", "https://a.example/feed"],
      10,
      70,
      "light",
      60,
    );
    const [precondition, run] = shared.start.mock.calls[0] as [unknown, () => unknown];
    expect(precondition).toBeNull();
    run();
    expect(service.start).toHaveBeenCalledWith(
      ["https://a.example/feed", "https://b.example/rss"],
      { hue: 10, hue2: 70, theme: "light" },
      60,
    );
  });

  it("refuses an address that is no usable feed address", async () => {
    await expect(
      call("rss:start", ["https://a.example/feed", "file:///x"], 0, 7, "dark", 30),
    ).rejects.toThrow();
    expect(shared.start).not.toHaveBeenCalled();
  });
});

describe("rss:setPageSeconds", () => {
  it("changes the time per page for the main renderer only, with valid values only", () => {
    const setPageSeconds = listeners.get("rss:setPageSeconds")!;
    setPageSeconds({}, 100);
    expect(service.setPageSeconds).toHaveBeenCalledWith(100);
    setPageSeconds({}, 45);
    setPageSeconds({}, "100");
    expect(service.setPageSeconds).toHaveBeenCalledTimes(1);
    isMainRenderer.mockReturnValueOnce(false);
    setPageSeconds({}, 60);
    expect(service.setPageSeconds).toHaveBeenCalledTimes(1);
  });
});

describe("rss:setStyle", () => {
  it("recolours the card for the main renderer only, with valid values only", () => {
    const setStyle = listeners.get("rss:setStyle")!;
    setStyle({}, 20, 90, "light");
    expect(service.setStyle).toHaveBeenCalledWith({ hue: 20, hue2: 90, theme: "light" });
    setStyle({}, 999, 90, "light");
    setStyle({}, 20, 999, "light");
    isMainRenderer.mockReturnValueOnce(false);
    setStyle({}, 21, 7, "dark");
    expect(service.setStyle).toHaveBeenCalledTimes(1);
  });
});

describe("the network", () => {
  it("goes through Electron's network stack for the service and for the check", async () => {
    const init = { signal: new AbortController().signal, redirect: "follow" as const };
    const viaService = service.options!["fetchFn"] as (url: string, init: unknown) => unknown;
    viaService("https://a.example/feed", init);
    expect(env.fetchFn).toHaveBeenLastCalledWith("https://a.example/feed", init);

    api.checkFeed.mockResolvedValue({ ok: false, reason: "not-feed" });
    await call("rss:check", "https://b.example/feed");
    const viaCheck = api.checkFeed.mock.calls[0]![0] as (url: string, init: unknown) => unknown;
    viaCheck("https://b.example/feed", init);
    expect(env.fetchFn).toHaveBeenLastCalledWith("https://b.example/feed", init);
  });
});

describe("the service", () => {
  it("shows a feed card as connected, a stale one and a message as not", () => {
    const onCard = service.options!["onCard"] as (card: unknown) => void;
    const style = { hue: 0, hue2: 40, theme: "dark" };
    onCard({ style, body: { kind: "feed", feeds: 1, entries: [], stale: false } });
    onCard({ style, body: { kind: "feed", feeds: 1, entries: [], stale: true } });
    onCard({ style, body: { kind: "message", reason: "offline", title: "t", detail: "d" } });
    expect(shared.publishCard.mock.calls.map((published) => published[1])).toEqual([true, false, false]);
  });
});

describe("rssIpc: details", () => {
  it("explains why a feed address was refused", async () => {
    await expect(
      call("rss:start", ["https://a.example/feed", "file:///x"], 0, 7, "dark", 30),
    ).rejects.toThrow(/[a-z]/i);
  });
});
