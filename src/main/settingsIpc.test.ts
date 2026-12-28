import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsStore } from "../core/settingsStore";
import { DEFAULT_SETTINGS } from "../shared/settings";
import { registerSettingsIpc } from "./settingsIpc";

type Handler = (event: never, ...args: unknown[]) => Promise<unknown>;

const handlers = new Map<string, Handler>();
const log = { warn: vi.fn() };
const isMainRenderer = vi.fn(() => true);
let failWrite = false;
let store: SettingsStore;

const done = (): Promise<void> => Promise.resolve();
const call = (channel: string, ...args: unknown[]): Promise<unknown> =>
  handlers.get(channel)!({} as never, ...args);

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  isMainRenderer.mockReturnValue(true);
  failWrite = false;
  store = new SettingsStore({
    initial: { settings: DEFAULT_SETTINGS, kept: [] },
    files: { settingsFile: "a", settingsBackupFile: "b" },
    fs: {
      readFile: () => Promise.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" })),
      open: () =>
        failWrite
          ? Promise.reject(Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }))
          : Promise.resolve({ writeFile: done, sync: done, close: done }),
      copyFile: done,
      rename: done,
    },
    log,
    now: Date.now,
  });
  registerSettingsIpc({
    ipc: { handle: (channel, handler) => handlers.set(channel, handler as Handler) },
    isMainRenderer,
    store,
    log,
  });
});

describe("the settings of the window", () => {
  it("are given out with what was sent just before", async () => {
    expect(await call("settings:load")).toEqual(DEFAULT_SETTINGS);
    void call("settings:save", { brightness: 20 });
    expect(await call("settings:load")).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });

  it("are saved field by field", async () => {
    expect(await call("settings:save", { brightness: 20, screenMode: "rss" })).toBe(true);
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, brightness: 20, screenMode: "rss" });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("are saved without the fields that are not valid, which the log names without their values", async () => {
    const websiteUrl = "https://private.example/".padEnd(3000, "x");
    expect(await call("settings:save", { websiteUrl, brightness: 20 })).toBe(true);
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]![0]).toContain("websiteUrl");
    expect(log.warn.mock.calls[0]![0]).not.toContain("private");
  });

  it("are not saved when the file cannot be written", async () => {
    failWrite = true;
    expect(await call("settings:save", { brightness: 20 })).toBe(false);
    expect(await call("settings:save", { brightness: 20, orientation: "up" })).toBe(false);
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
  });

  it("have no own cards among the changes, and nothing unknown", async () => {
    for (const patch of [{ customapiCards: [] }, { nonsense: 1 }, null, [1], "text"]) {
      await expect(call("settings:save", patch)).rejects.toThrow();
    }
    await expect(call("settings:load", 1)).rejects.toThrow();
  });

  it("are only for the main window", async () => {
    isMainRenderer.mockReturnValue(false);
    await expect(call("settings:load")).rejects.toThrow();
    await expect(call("settings:save", { brightness: 20 })).rejects.toThrow();
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
  });
});
