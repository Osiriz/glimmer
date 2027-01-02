import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WEBSITE_RETRY_BASE_MS } from "../../../src/shared/content/websiteRetry";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import type { DisplayState } from "../engine/connectionLifecycle";
import { ContentRuntime } from "./contentRuntime";
import type { ManagedSource } from "./sourceManager";
import type { ServerScreenMode, ServerSource } from "./sourceTable";

// A source that records what is done with it.
function fakeSource(mode: ServerScreenMode) {
  return {
    show: vi.fn<ManagedSource["show"]>(async () => undefined),
    hide: vi.fn(async () => undefined),
    shutdown: vi.fn(async () => undefined),
    restyle: vi.fn(),
    usableModes: async (): Promise<readonly ServerScreenMode[]> => [mode],
  };
}

function setup(change: Partial<AppSettings> = {}) {
  let settings: AppSettings = { ...DEFAULT_SETTINGS, ...change };
  const sources = {
    clock: fakeSource("clock"),
    weather: fakeSource("weather"),
    website: fakeSource("website"),
  };
  const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const onSwitched = vi.fn();
  const display: { state: DisplayState; busy: boolean; applyLeds: () => Promise<void> } = {
    state: "connected",
    busy: false,
    applyLeds: vi.fn(async () => undefined),
  };
  const content = new ContentRuntime({
    onSwitched,
    settings: () => settings,
    display,
    wallClock: () => Date.now(),
    log,
  });
  return {
    content,
    onSwitched,
    display,
    sources,
    log,
    map: new Map<ServerSource, ManagedSource>(Object.entries(sources) as [ServerSource, ManagedSource][]),
    set: (next: Partial<AppSettings>) => {
      settings = { ...settings, ...next };
    },
  };
}

// Running content that asks for the webpage, which fails until `sources.website.show` is told otherwise.
async function failing(change: Partial<AppSettings> = {}) {
  const parts = setup({ screenMode: "website", ...change });
  parts.sources.website.show.mockRejectedValue(new Error("offline"));
  await parts.content.start(parts.map);
  parts.onSwitched.mockClear();
  return parts;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("before the sources exist", () => {
  it("shows nothing, offers nothing and refuses to show a source", async () => {
    const { content } = setup();
    expect(content.running).toBe(false);
    expect(content.current).toBeNull();
    expect(await content.usableModes()).toEqual([]);
    await expect(content.show("clock")).rejects.toThrow();
  });

  it("arms no rotation, and can be stopped", async () => {
    const { content } = setup({ switcherEnabled: true, switcherOrder: ["clock", "weather"] });
    content.restartSwitcher();
    expect(vi.getTimerCount()).toBe(0);
    await content.stop();
  });

  it("lets the colour cycle run without a source to recolour", async () => {
    const { content } = setup({ appColorCycleSince: Date.now() });
    content.restartColorCycle();
    await vi.advanceTimersByTimeAsync(3000);
    expect(vi.getTimerCount()).toBe(1);
    await content.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("redraw", () => {
  it("waits for the sources and ends with them", async () => {
    const { content, map, sources, log } = setup();
    await content.redraw();
    expect(log.warn).not.toHaveBeenCalled();
    await content.start(map);
    sources.clock.show.mockClear();
    await content.redraw();
    expect(sources.clock.show).toHaveBeenCalledTimes(1);
    await content.stop();
    await content.redraw();
    expect(sources.clock.show).toHaveBeenCalledTimes(1);
  });

  it("logs a source that cannot be taken off", async () => {
    const { content, map, sources, log } = setup();
    await content.start(map);
    sources.clock.hide.mockRejectedValueOnce(new Error("gone"));
    await content.redraw();
    expect(log.warn).toHaveBeenCalledTimes(1);
    await content.stop();
  });
});

describe("the running content", () => {
  it("shows the source of the settings", async () => {
    const { content, sources, map, onSwitched } = setup({ screenMode: "weather" });
    await content.start(map);
    // A page that was opened before the sources ran hears about them.
    expect(onSwitched).toHaveBeenCalledTimes(1);
    expect(content.running).toBe(true);
    expect(content.current).toBe("weather");
    expect(await content.usableModes()).toEqual(["clock", "weather", "website"]);
    expect(sources.clock.show).not.toHaveBeenCalled();
    await content.show("clock");
    expect(content.current).toBe("clock");
  });

  it("falls back to the clock when the source cannot start", async () => {
    const { content, sources, map, log } = setup({ screenMode: "weather" });
    sources.weather.show.mockRejectedValue(new Error("no place"));
    await content.start(map);
    expect(content.current).toBe("clock");
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it("falls back to the clock for a mode the server does not offer, which is no error", async () => {
    const { content, map, log } = setup({ screenMode: "mediaplayer" });
    await content.start(map);
    expect(content.current).toBe("clock");
    expect(log.error).not.toHaveBeenCalled();
  });

  it("fails when not even the clock can start", async () => {
    const { content, sources, map } = setup({ screenMode: "clock" });
    sources.clock.show.mockRejectedValue(new Error("no page"));
    await expect(content.start(map)).rejects.toThrow("no page");
  });

  it("has one timer for the rotation and one for the colours, however often they are restarted", async () => {
    const { content, map, set } = setup({
      switcherEnabled: true,
      switcherOrder: ["clock", "weather"],
      appColorCycleSince: Date.now(),
    });
    await content.start(map);
    expect(vi.getTimerCount()).toBe(2);
    content.restartSwitcher();
    content.restartColorCycle();
    expect(vi.getTimerCount()).toBe(2);
    set({ switcherEnabled: false, appColorCycleSince: null });
    content.restartSwitcher();
    content.restartColorCycle();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rotates and recolours the source on the display, until it is stopped", async () => {
    const { content, sources, map, onSwitched } = setup({
      screenMode: "clock",
      switcherEnabled: true,
      switcherIntervalMin: 1,
      switcherOrder: ["clock", "weather"],
      appColorCycleSince: Date.now(),
    });
    await content.start(map);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sources.clock.restyle).toHaveBeenCalled();
    onSwitched.mockClear();
    await vi.advanceTimersByTimeAsync(56_000);
    expect(content.current).toBe("weather");
    expect(onSwitched).toHaveBeenCalledTimes(1);
    await content.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(content.current).toBeNull();
    expect(sources.clock.shutdown).toHaveBeenCalledTimes(1);
    expect(sources.weather.shutdown).toHaveBeenCalledTimes(1);
  });

  it("does not rotate while the display is not connected", async () => {
    const { content, map, display } = setup({
      switcherEnabled: true,
      switcherIntervalMin: 1,
      switcherOrder: ["clock", "weather"],
    });
    await content.start(map);
    display.state = "missing";
    await vi.advanceTimersByTimeAsync(61_000);
    expect(content.current).toBe("clock");
    display.state = "connected";
    await vi.advanceTimersByTimeAsync(60_000);
    expect(content.current).toBe("weather");
    await content.stop();
  });

  it("starts nothing when it was stopped before the sources existed", async () => {
    const { content, sources, map } = setup();
    await content.stop();
    await content.start(map);
    expect(sources.clock.show).not.toHaveBeenCalled();
    expect(content.running).toBe(false);
  });

  it("starts no clock and no timer when it was stopped while the first source was starting", async () => {
    const { content, sources, map } = setup({
      screenMode: "weather",
      switcherEnabled: true,
      switcherOrder: ["clock", "weather"],
      appColorCycleSince: Date.now(),
    });
    let fail!: () => void;
    sources.weather.show.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = () => reject(new Error("no place")))),
    );
    const starting = content.start(map);
    await vi.advanceTimersByTimeAsync(0);
    const stopping = content.stop();
    fail();
    await Promise.all([starting, stopping]);
    expect(sources.clock.show).not.toHaveBeenCalled();
    expect(content.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a webpage that cannot be loaded", () => {
  it("is tried again after the start, with the clock on the display meanwhile", async () => {
    const { content, sources, onSwitched, log } = await failing();
    expect(content.current).toBe("clock");
    expect(content.websiteRetrying).toBe(true);
    sources.website.show.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    expect(content.current).toBe("website");
    expect(content.websiteRetrying).toBe(false);
    expect(onSwitched).toHaveBeenCalledTimes(1);
    expect(log.notice).toHaveBeenCalledTimes(1);
    await content.stop();
  });

  it("is tried again after it was picked by hand, which still reports the failure", async () => {
    const { content, set, map, sources } = setup();
    await content.start(map);
    sources.website.show.mockRejectedValue(new Error("offline"));
    set({ screenMode: "website" });
    await expect(content.show("website")).rejects.toThrow("offline");
    expect(content.websiteRetrying).toBe(true);
    await content.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("goes on when the clock in its place starts again, and ends with another source", async () => {
    const { content, set } = await failing();
    await content.show("clock");
    expect(content.websiteRetrying).toBe(true);
    set({ screenMode: "weather" });
    await content.show("weather");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is given up once the settings ask for another source", async () => {
    const { content, set, sources } = await failing();
    set({ screenMode: "weather" });
    expect(content.websiteRetrying).toBe(false);
    sources.website.show.mockClear();
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    expect(sources.website.show).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts from the beginning when it is loaded by hand again", async () => {
    const { content, sources } = await failing();
    sources.website.show.mockResolvedValue(undefined);
    await content.show("website");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is not tried again when its address is not valid", async () => {
    const { content, map, sources } = setup({ screenMode: "website" });
    sources.website.show.mockRejectedValue(new Error("invalid"));
    sources.website.usableModes = async () => [];
    await content.start(map);
    expect(content.websiteRetrying).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is tried again when it does not come back at another size of the display", async () => {
    const { content, map, sources } = setup({ screenMode: "website" });
    await content.start(map);
    await content.redraw();
    expect(content.websiteRetrying).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    sources.website.show.mockRejectedValueOnce(new Error("offline"));
    await content.redraw();
    expect(content.current).toBeNull();
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    expect(content.current).toBe("website");
    await content.stop();
  });

  it("leaves another source alone that does not come back at another size", async () => {
    const { content, map, sources } = setup({ screenMode: "weather" });
    await content.start(map);
    sources.weather.show.mockRejectedValueOnce(new Error("no place"));
    await content.redraw();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is not tried again when another source fails", async () => {
    const { content, map, sources } = setup({ screenMode: "weather" });
    sources.weather.show.mockRejectedValue(new Error("no place"));
    await content.start(map);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is left to the rotation once that has turned", async () => {
    const { content, onSwitched } = await failing({
      switcherEnabled: true,
      switcherIntervalMin: 1,
      switcherOrder: ["clock", "weather"],
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(content.current).toBe("weather");
    expect(onSwitched).toHaveBeenCalledTimes(1);
    expect(content.websiteRetrying).toBe(false);
    await content.stop();
  });

  it("gets a whole interval of the rotation once it loads", async () => {
    const { content, sources } = await failing({
      switcherEnabled: true,
      switcherIntervalMin: 1,
      switcherOrder: ["website", "weather"],
    });
    sources.website.show.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(content.current).toBe("website");
    await vi.advanceTimersByTimeAsync(1);
    expect(content.current).toBe("weather");
    await content.stop();
  });

  it("is not tried again when the server stopped while it was loading", async () => {
    const { content, map, sources } = setup({ screenMode: "website" });
    let fail!: () => void;
    sources.website.show.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = () => reject(new Error("offline")))),
    );
    const starting = content.start(map);
    await vi.advanceTimersByTimeAsync(0);
    const stopping = content.stop();
    fail();
    await Promise.all([starting, stopping]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the setup of the webpage", () => {
  it("gets the webpage while it is on the display", async () => {
    const { content, map, sources } = setup({ screenMode: "website" });
    const remote = {};
    Object.assign(sources.website, { remote });
    expect(content.websiteRemote).toBeNull();
    await content.start(map);
    expect(content.websiteRemote).toBe(remote);
    const loading = content.show("website");
    await vi.advanceTimersByTimeAsync(0);
    await loading;
    expect(content.websiteRemote).toBe(remote);
    const next = content.show("clock");
    await Promise.resolve();
    expect(content.websiteRemote).toBe("loading");
    await next;
    expect(content.websiteRemote).toBeNull();
    await content.stop();
  });

  it("keeps the rotation waiting until everyone who holds it lets go", async () => {
    const { content, map, onSwitched } = setup({
      screenMode: "website",
      switcherEnabled: true,
      switcherIntervalMin: 1,
      switcherOrder: ["website", "clock"],
    });
    await content.start(map);
    onSwitched.mockClear();
    content.holdRotation(true);
    content.holdRotation(true, "editor");
    content.holdRotation(false);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(onSwitched).not.toHaveBeenCalled();
    content.holdRotation(false, "editor");
    await vi.advanceTimersByTimeAsync(61_000);
    expect(content.current).toBe("clock");
    await content.stop();
  });

  it("keeps the rotation from going on until it ends, also after a change of the settings", async () => {
    const { content, map, onSwitched } = setup({
      screenMode: "website",
      switcherEnabled: true,
      switcherIntervalMin: 1,
      switcherOrder: ["website", "clock"],
    });
    await content.start(map);
    onSwitched.mockClear();
    content.holdRotation(true);
    content.restartSwitcher();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(onSwitched).not.toHaveBeenCalled();
    content.holdRotation(false);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(content.current).toBe("clock");
    await content.stop();
  });
});
