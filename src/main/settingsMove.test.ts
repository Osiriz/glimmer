import * as vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { FakeWindow, windows, page } = vi.hoisted(() => {
  const shared = {
    /** What localStorage has per address. */
    stores: { old: new Map<string, string>(), current: new Map<string, string>() },
    loadFile: () => Promise.resolve(),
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
      executeJavaScript: (code: string): Promise<unknown> => {
        const { shown } = this;
        const localStorage = {
          getItem: (key: string) => shown.get(key) ?? null,
          setItem: (key: string, value: string) => void shown.set(key, value),
        };
        return Promise.resolve(vm.runInNewContext(code, { localStorage }) as unknown);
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

import { readStartupConfig, updateStartupConfig } from "../core/startupConfig";
import { DEFAULT_STARTUP_CONFIG } from "../shared/app/startupConfig";
import { SETTINGS_KEY } from "../shared/settings";
import { LEGACY_ORIGIN_PAGE, SETUP_FRAME_URL } from "./appInfo";
import { moveSettings, SETTINGS_MOVE_MAX_MS, SETTINGS_MOVED_KEY } from "./settingsMove";

const FILE = "startup.json";
const SAVED = JSON.stringify({ websiteUrl: `https://example.com/?a="b'\\\u2028\`\${x}` });
const flush = vi.fn();
const log = { notice: vi.fn(), warn: vi.fn() };
const run = (): Promise<void> => moveSettings({ file: FILE, flush, log });

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(readStartupConfig).mockReturnValue(DEFAULT_STARTUP_CONFIG);
  vi.mocked(updateStartupConfig).mockReset();
  windows.length = 0;
  page.stores.old.clear();
  page.stores.current.clear();
  page.loadFile = () => Promise.resolve();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("moveSettings", () => {
  it("copies the settings of the old address, keeps them there and remembers it", async () => {
    page.stores.old.set(SETTINGS_KEY, SAVED);
    await run();
    expect(page.stores.current.get(SETTINGS_KEY)).toBe(SAVED);
    expect(page.stores.old.get(SETTINGS_KEY)).toBe(SAVED);
    const window = windows[0]!;
    expect(window.loadFile).toHaveBeenCalledWith(LEGACY_ORIGIN_PAGE);
    expect(window.loadURL).toHaveBeenCalledWith(SETUP_FRAME_URL);
    expect(window.options).toMatchObject({
      show: false,
      // Without this a packaged app cannot read the storage of file:// (tried in a packaged build).
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: false },
    });
    expect(flush).toHaveBeenCalledTimes(1);
    expect(updateStartupConfig).toHaveBeenCalledWith(FILE, { settingsMoved: true });
    expect(log.notice).toHaveBeenCalledTimes(1);
    expect(window.destroy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("replaces the defaults the app saved after a failed try", async () => {
    page.stores.old.set(SETTINGS_KEY, SAVED);
    page.stores.current.set(SETTINGS_KEY, "defaults");
    await run();
    expect(page.stores.current.get(SETTINGS_KEY)).toBe(SAVED);
  });

  it("does not copy twice when only the start-up file could not be written", async () => {
    page.stores.old.set(SETTINGS_KEY, SAVED);
    await run();
    page.stores.current.set(SETTINGS_KEY, "changed since");
    log.notice.mockClear();
    await run();
    expect(page.stores.current.get(SETTINGS_KEY)).toBe("changed since");
    // The name is written on the computers of the users: another one would copy the old settings over the new ones.
    expect(SETTINGS_MOVED_KEY).toBe("glimmer-settings-moved");
    expect(page.stores.current.has(SETTINGS_MOVED_KEY)).toBe(true);
    expect(log.notice).not.toHaveBeenCalled();
  });

  it("does not look again after a first start without old settings", async () => {
    await run();
    expect(page.stores.current.size).toBe(0);
    expect(log.notice).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(updateStartupConfig).toHaveBeenCalledWith(FILE, { settingsMoved: true });
  });

  it("opens no window once it is done", async () => {
    vi.mocked(readStartupConfig).mockReturnValue({ ...DEFAULT_STARTUP_CONFIG, settingsMoved: true });
    await run();
    expect(windows).toHaveLength(0);
  });

  it("tries again at the next start after a failure, and names no path in the log", async () => {
    page.loadFile = () => Promise.reject(new Error("loading 'file:///C:/Users/someone/index.html'"));
    await run();
    expect(updateStartupConfig).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]![0]).not.toContain("someone");
    expect(windows[0]!.destroy).toHaveBeenCalledTimes(1);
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
