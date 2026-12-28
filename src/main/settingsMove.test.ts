import * as vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { FakeWindow, windows, page } = vi.hoisted(() => {
  const shared = {
    /** What localStorage has per address. */
    stores: { old: new Map<string, string>(), current: new Map<string, string>() },
    loadFile: () => Promise.resolve(),
    run: (code: string) => Promise.resolve(code),
  };
  const created: InstanceType<typeof Fake>[] = [];
  /** A window that runs the scripts on the storage of the address it shows. */
  class Fake {
    readonly options: unknown;
    private shown = shared.stores.old;
    readonly destroy = vi.fn();
    readonly loadFile = vi.fn(async (_file: string) => {
      await shared.loadFile();
      this.shown = shared.stores.old;
    });
    readonly loadURL = vi.fn((_url: string) => {
      this.shown = shared.stores.current;
      return Promise.resolve();
    });
    readonly webContents = {
      executeJavaScript: async (code: string): Promise<unknown> => {
        await shared.run(code);
        const { shown } = this;
        const localStorage = {
          getItem: (key: string) => shown.get(key) ?? null,
          setItem: (key: string, value: string) => void shown.set(key, value),
        };
        // Like Electron, the answer is a copy without the objects of the page.
        return structuredClone(vm.runInNewContext(code, { localStorage }) as unknown);
      },
    };

    /** @param options the window options */
    constructor(options: unknown) {
      this.options = options;
      created.push(this);
    }
  }
  return { FakeWindow: Fake, windows: created, page: shared };
});
vi.mock("electron", () => ({ BrowserWindow: FakeWindow }));
vi.mock("../core/startupConfig", () => ({ readStartupConfig: vi.fn(), updateStartupConfig: vi.fn() }));

import { loadSettings } from "../core/settingsFile";
import type { SettingsWriteFs } from "../core/settingsFile";
import { readStartupConfig, updateStartupConfig } from "../core/startupConfig";
import { DEFAULT_STARTUP_CONFIG } from "../shared/app/startupConfig";
import { DEFAULT_SETTINGS } from "../shared/settings";
import { LEGACY_ORIGIN_PAGE, SETUP_FRAME_URL } from "./appInfo";
import {
  COPIED_KEY,
  IN_FILE_KEY,
  moveSettings,
  OLD_SETTINGS_KEY,
  SETTINGS_MOVE_MAX_MS,
} from "./settingsMove";

const FILE = "startup.json";
const files = { settingsFile: "settings.json", settingsBackupFile: "settings.json.bak" };
const OLD = JSON.stringify({ ...DEFAULT_SETTINGS, websiteUrl: `https://example.com/?a="b'\\\u2028\`\${x}` });
const NEWER = JSON.stringify({ ...DEFAULT_SETTINGS, brightness: 21 });
const disk = new Map<string, string>();
let failRename = false;
let failCopy = false;
const missing = (): Error => Object.assign(new Error("ENOENT"), { code: "ENOENT" });
const fs: SettingsWriteFs = {
  readFile: async (file) => {
    const text = disk.get(file);
    if (text === undefined) throw missing();
    return text;
  },
  open: async (file) => ({
    writeFile: async (data) => void disk.set(file, data),
    sync: async () => undefined,
    close: async () => undefined,
  }),
  copyFile: async (from, to) => {
    if (failCopy) throw Object.assign(new Error("held"), { code: "EIO" });
    const text = disk.get(from);
    if (text === undefined) throw missing();
    disk.set(to, text);
  },
  rename: async (from, to) => {
    if (failRename) throw Object.assign(new Error("full"), { code: "ENOSPC" });
    disk.set(to, disk.get(from) ?? "");
    disk.delete(from);
  },
};
const flush = vi.fn();
const log = { notice: vi.fn(), warn: vi.fn(), info: vi.fn() };
const run = (): Promise<void> => moveSettings({ startupFile: FILE, files, fs, flush, log });
/** @returns the settings the app starts with now */
const settings = async () => (await loadSettings({ files, fs, log })).settings;

/** The app wrote the start-up file: the next start reads what it holds. */
function rememberStartup(): void {
  vi.mocked(updateStartupConfig).mockImplementation((_file, change) => {
    vi.mocked(readStartupConfig).mockReturnValue({ ...DEFAULT_STARTUP_CONFIG, ...change });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.mocked(readStartupConfig).mockReturnValue(DEFAULT_STARTUP_CONFIG);
  vi.mocked(updateStartupConfig).mockReset();
  windows.length = 0;
  disk.clear();
  failRename = false;
  failCopy = false;
  page.stores.old.clear();
  page.stores.current.clear();
  page.loadFile = () => Promise.resolve();
  page.run = (code) => Promise.resolve(code);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("moveSettings", () => {
  it("takes the settings of 0.20.0 from the old address, keeps them there and remembers it", async () => {
    page.stores.old.set(OLD_SETTINGS_KEY, OLD);
    await run();
    expect(await settings()).toEqual(JSON.parse(OLD));
    expect(page.stores.old.get(OLD_SETTINGS_KEY)).toBe(OLD);
    const window = windows[0]!;
    expect(window.loadFile).toHaveBeenCalledWith(LEGACY_ORIGIN_PAGE);
    expect(window.loadURL).toHaveBeenCalledWith(SETUP_FRAME_URL);
    expect(window.options).toMatchObject({
      show: false,
      // Without this a packaged app cannot read the storage of file:// (tried in a packaged build).
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: false },
    });
    expect(page.stores.current.has(IN_FILE_KEY)).toBe(true);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(updateStartupConfig).toHaveBeenCalledWith(FILE, { settingsInFile: true });
    expect(log.notice).toHaveBeenCalledTimes(1);
    expect(window.destroy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("takes the settings of 0.21.0 from today's address, whichever of its marks is there", async () => {
    page.stores.old.set(OLD_SETTINGS_KEY, OLD);
    page.stores.current.set(OLD_SETTINGS_KEY, NEWER);
    page.stores.current.set(COPIED_KEY, "1");
    await run();
    expect(await settings()).toEqual(JSON.parse(NEWER));
    expect(page.stores.current.get(OLD_SETTINGS_KEY)).toBe(NEWER);

    disk.clear();
    page.stores.current.delete(COPIED_KEY);
    page.stores.current.delete(IN_FILE_KEY);
    vi.mocked(readStartupConfig).mockReturnValue({ ...DEFAULT_STARTUP_CONFIG, settingsMoved: true });
    await run();
    expect(await settings()).toEqual(JSON.parse(NEWER));
    expect(windows[1]!.loadFile).not.toHaveBeenCalled();
  });

  it("takes the first ones when 0.21.0 could not copy them and saved its defaults", async () => {
    page.stores.old.set(OLD_SETTINGS_KEY, OLD);
    page.stores.current.set(OLD_SETTINGS_KEY, JSON.stringify(DEFAULT_SETTINGS));
    await run();
    expect(await settings()).toEqual(JSON.parse(OLD));
  });

  it("keeps the names 0.21.0 and the versions before wrote", () => {
    // They are on the computers of the users: with other names the settings would be lost or taken over twice.
    expect([OLD_SETTINGS_KEY, COPIED_KEY, IN_FILE_KEY]).toEqual([
      "ts-turing-screen-settings",
      "glimmer-settings-moved",
      "glimmer-settings-in-file",
    ]);
  });

  it("does not put the old settings over the newer ones when one of its marks is lost", async () => {
    page.stores.old.set(OLD_SETTINGS_KEY, OLD);
    // The start-up file could not be written, or an older version dropped the mark from it.
    await run();
    disk.set(files.settingsFile, NEWER);
    await run();
    expect(await settings()).toEqual(JSON.parse(NEWER));
    // The mark at the page could not be written.
    page.stores.current.clear();
    disk.clear();
    rememberStartup();
    page.run = (code) =>
      code.includes("setItem") ? Promise.reject(new Error("quota")) : Promise.resolve(code);
    await run();
    expect(flush).toHaveBeenCalledTimes(2);
    expect(await settings()).toEqual(JSON.parse(OLD));
    disk.set(files.settingsFile, NEWER);
    await run();
    expect(await settings()).toEqual(JSON.parse(NEWER));
  });

  it("does not look again after a first start without old settings", async () => {
    await run();
    expect(disk.size).toBe(0);
    expect(log.notice).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
    expect(updateStartupConfig).toHaveBeenCalledWith(FILE, { settingsInFile: true });
  });

  it("opens no window once it is done", async () => {
    vi.mocked(readStartupConfig).mockReturnValue({ ...DEFAULT_STARTUP_CONFIG, settingsInFile: true });
    await run();
    expect(windows).toHaveLength(0);
  });

  it.each(["{broken", "[1]", "null", "5"])(
    "starts with the defaults for %s, once and without quoting it",
    async (text) => {
      page.stores.old.set(OLD_SETTINGS_KEY, text);
      await run();
      expect(disk.size).toBe(0);
      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(log.warn.mock.calls[0]![0]).not.toContain(text);
      expect(updateStartupConfig).toHaveBeenCalledTimes(1);
    },
  );

  it("tries again at the next start after a failure, and names no path in the log", async () => {
    page.stores.old.set(OLD_SETTINGS_KEY, OLD);
    page.loadFile = () => Promise.reject(new Error("loading 'file:///C:/Users/someone/index.html'"));
    await run();
    page.loadFile = () => Promise.resolve();
    failRename = true;
    await run();
    expect(updateStartupConfig).not.toHaveBeenCalled();
    expect(page.stores.current.has(IN_FILE_KEY)).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.warn.mock.calls[0]![0]).not.toContain("someone");
    expect(log.warn.mock.calls[1]![0]).toContain("ENOSPC");
    for (const window of windows) expect(window.destroy).toHaveBeenCalledTimes(1);
    failRename = false;
    // What was set up meanwhile is replaced, but not lost.
    disk.set(files.settingsFile, NEWER);
    failCopy = true;
    await run();
    expect(disk.get(files.settingsFile)).toBe(NEWER);
    failCopy = false;
    await run();
    expect(await settings()).toEqual(JSON.parse(OLD));
    expect(disk.get(`${files.settingsFile}.replaced`)).toBe(NEWER);
  });

  it("does not hold up the start for long", async () => {
    page.loadFile = () => new Promise(() => undefined);
    let done = false;
    void run().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(SETTINGS_MOVE_MAX_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(log.warn.mock.calls[0]![0]).toContain("ETIMEDOUT");
    expect(windows[0]!.destroy).toHaveBeenCalledTimes(1);
  });
});
