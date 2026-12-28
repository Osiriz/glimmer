import { beforeEach, describe, expect, it, vi } from "vitest";

const { hosts, registrations } = vi.hoisted(() => ({
  hosts: [] as Array<{ options: Record<string, unknown>; invalidate: unknown }>,
  registrations: new Map<
    string,
    { options: Record<string, unknown>; env: unknown; refreshSoon: () => void; stop: () => Promise<void> }
  >(),
}));

vi.mock("./templateView", () => ({
  TemplateHost: class {
    invalidate = vi.fn();
    options: Record<string, unknown>;
    constructor(options: Record<string, unknown>) {
      this.options = options;
      hosts.push(this);
    }
  },
}));
for (const [name, module] of [
  ["steam", "../sources/steam/host/ipc"],
  ["openrouter", "../sources/openrouter/host/ipc"],
  ["unraid", "../sources/unraid/host/ipc"],
  ["weather", "../sources/weather/host/ipc"],
  ["lhm", "../sources/lhm/host/ipc"],
  ["rss", "../sources/rss/host/ipc"],
  ["calendar", "../sources/calendar/host/ipc"],
  ["discord", "../sources/discord/host/ipc"],
  ["pihole", "../sources/pihole/host/ipc"],
  ["adguardhome", "../sources/adguardhome/host/ipc"],
  ["uptimekuma", "../sources/uptimekuma/host/ipc"],
  ["beszel", "../sources/beszel/host/ipc"],
  ["customapi", "../sources/customapi/host/ipc"],
  ["mediaplayer", "../sources/mediaplayer/hostWindows/ipc"],
  ["clock", "../sources/clock/host/ipc"],
] as const) {
  vi.doMock(module, () => ({
    [`register${name[0]!.toUpperCase()}${name.slice(1)}Ipc`]: (
      options: Record<string, unknown>,
      environment: unknown,
    ) => {
      // The Pi-hole stop fails here: the others must still be stopped and stopAll must still resolve.
      const handle = {
        refreshSoon: vi.fn(),
        stop: vi.fn(() => (name === "pihole" ? Promise.reject(new Error("logout")) : Promise.resolve())),
      };
      registrations.set(name, { options, env: environment, ...handle });
      return handle;
    },
  }));
}

const { registerContentSources } = await import("./contentSources");

const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const window = { id: "main" };
const env = { kind: "environment" };
const options = { isMainRenderer: () => true, getMainWindow: () => window as never, log, env: env as never };

beforeEach(() => {
  vi.clearAllMocks();
  hosts.length = 0;
  registrations.clear();
});

describe("registerContentSources", () => {
  it("creates one template host per source, each on its own template page", () => {
    registerContentSources(options);
    expect(hosts).toHaveLength(15);
    const pages = hosts.map((host) => String(host.options["pageUrl"]));
    expect(pages.map((page) => page.split("/").at(-2))).toEqual([
      "clock",
      "steam",
      "openrouter",
      "unraid",
      "weather",
      "lhm",
      "rss",
      "calendar",
      "discord",
      "pihole",
      "adguardhome",
      "uptimekuma",
      "beszel",
      "customapi",
      "mediaplayer",
    ]);
  });

  it("gives every host the template preload and a validating card schema, but not the main window", () => {
    registerContentSources(options);
    for (const host of hosts) {
      expect(host.options).not.toHaveProperty("getMainWindow");
      expect(String(host.options["preloadPath"])).toContain("templatePreload");
      expect(host.options["cardSchema"]).toBeDefined();
    }
  });

  it("logs host messages as warnings that name the source", () => {
    registerContentSources(options);
    (hosts[0]!.options["log"] as (message: string) => void)("oops");
    expect(log.warn).toHaveBeenCalledWith("clock: oops");
  });

  it("registers the IPC of every source with its host and page", () => {
    registerContentSources(options);
    expect([...registrations.keys()]).toEqual([
      "clock",
      "steam",
      "openrouter",
      "unraid",
      "weather",
      "lhm",
      "rss",
      "calendar",
      "discord",
      "pihole",
      "adguardhome",
      "uptimekuma",
      "beszel",
      "customapi",
      "mediaplayer",
    ]);
    for (const [index, registration] of [...registrations.values()].entries()) {
      expect(registration.options["host"]).toBe(hosts[index]);
      expect(registration.options["pageUrl"]).toBe(hosts[index]!.options["pageUrl"]);
      expect(registration.options["isMainRenderer"]).toBe(options.isMainRenderer);
    }
  });

  it("hands the platform environment to every source, but not inside the source options", () => {
    registerContentSources(options);
    for (const registration of registrations.values()) {
      expect(registration.env).toBe(env);
      expect(registration.options).not.toHaveProperty("env");
    }
  });

  it("invalidates and refreshes all sources together", () => {
    const sources = registerContentSources(options);
    sources.invalidate();
    sources.refreshSoon();
    for (const host of hosts) {
      expect(host.invalidate).toHaveBeenCalledTimes(1);
    }
    for (const registration of registrations.values()) {
      expect(registration.refreshSoon).toHaveBeenCalledTimes(1);
    }
  });

  it("names no cause when a source fails to stop with something that is no error", async () => {
    const sources = registerContentSources(options);
    vi.mocked(registrations.get("pihole")!.stop).mockReturnValueOnce(Promise.reject("https://secret"));
    await sources.stopAll();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.not.stringContaining("secret"));
  });

  it("stops all sources before a quit, even when one of them fails", async () => {
    const sources = registerContentSources(options);
    await expect(sources.stopAll()).resolves.toBeUndefined();
    for (const registration of registrations.values()) {
      expect(registration.stop).toHaveBeenCalledTimes(1);
    }
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("pihole"));
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("(Error)"));
  });
});
