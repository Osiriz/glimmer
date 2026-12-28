import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { app, ipcMain } = vi.hoisted(() => ({
  app: {
    isPackaged: true,
    getAppPath: vi.fn(() => "C:\\app"),
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: vi.fn((_options?: unknown) => ({ openAtLogin: false, wasOpenedAtLogin: false })),
  },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
}));

vi.mock("electron", () => ({ app, ipcMain }));

import { isAutostartEnabled, isAutostartLaunch, runAutostartFlow, setAutostart } from "./autostart";
import { StartupGate } from "./startupGate";

const originalArgv = process.argv;
const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform")!;

/**
 * Pretend to run on a platform.
 * @param platform the platform name
 */
function setPlatform(platform: string): void {
  Object.defineProperty(process, "platform", { value: platform });
}

beforeEach(() => {
  vi.clearAllMocks();
  app.isPackaged = true;
  app.getLoginItemSettings.mockReturnValue({ openAtLogin: false, wasOpenedAtLogin: false });
  process.argv = ["node"];
  // Not a portable run, whatever the environment of the test runner says.
  vi.stubEnv("PORTABLE_EXECUTABLE_FILE", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.argv = originalArgv;
  Object.defineProperty(process, "platform", originalPlatform);
});

describe("setAutostart", () => {
  it("registers the packaged exe with the start-minimized marker", () => {
    setAutostart(true);
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      path: process.execPath,
      args: ["--start-minimized"],
    });
  });

  it("passes the app path in dev, where the exe is the Electron runtime", () => {
    app.isPackaged = false;
    setAutostart(false);
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: false,
      path: process.execPath,
      args: ["C:\\app", "--start-minimized"],
    });
  });
});

describe("the portable build", () => {
  const portableFile = path.resolve("stick", "Glimmer 1.0.0.exe");

  beforeEach(() => {
    vi.stubEnv("PORTABLE_EXECUTABLE_FILE", portableFile);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // The executable of a portable run is a temporary copy that is deleted on exit (D58).
  it("registers the executable the user started, not the temporary copy", () => {
    setAutostart(true);
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      path: portableFile,
      args: ["--start-minimized"],
    });
  });

  it("asks about the same executable and arguments", () => {
    isAutostartEnabled();
    expect(app.getLoginItemSettings).toHaveBeenCalledWith({
      path: portableFile,
      args: ["--start-minimized"],
    });
  });
});

describe("isAutostartEnabled", () => {
  it("reports the login item", () => {
    expect(isAutostartEnabled()).toBe(false);
    app.getLoginItemSettings.mockReturnValue({ openAtLogin: true, wasOpenedAtLogin: false });
    expect(isAutostartEnabled()).toBe(true);
  });

  // Electron compares the executable and the arguments with what was registered.
  it("asks about the login item that setAutostart registers", () => {
    isAutostartEnabled();
    expect(app.getLoginItemSettings).toHaveBeenCalledWith({
      path: process.execPath,
      args: ["--start-minimized"],
    });
  });
});

describe("isAutostartLaunch", () => {
  it("recognises the marker argument", () => {
    process.argv = ["node", "--start-minimized"];
    expect(isAutostartLaunch()).toBe(true);
  });

  it("treats a plain start as manual", () => {
    setPlatform("win32");
    expect(isAutostartLaunch()).toBe(false);
  });

  it("also trusts the system on macOS", () => {
    setPlatform("darwin");
    expect(isAutostartLaunch()).toBe(false);
    app.getLoginItemSettings.mockReturnValue({ openAtLogin: true, wasOpenedAtLogin: true });
    expect(isAutostartLaunch()).toBe(true);
  });
});

describe("runAutostartFlow", () => {
  const hideWindow = vi.fn();
  const showWindow = vi.fn();
  const log = { warn: vi.fn() };
  let authorized = true;

  /**
   * Start the flow and return the listener for the page.
   * @param settingsComplete whether the app was set up before
   * @returns the gate and the registered listener
   */
  function start(settingsComplete = true) {
    vi.useFakeTimers();
    const gate = new StartupGate();
    runAutostartFlow({
      gate,
      isMainRenderer: () => authorized,
      settingsComplete,
      hideWindow,
      showWindow,
      log,
    });
    const listener = ipcMain.on.mock.calls[0]![1] as (event: unknown, ...args: unknown[]) => void;
    return { gate, listener };
  }

  beforeEach(() => {
    authorized = true;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the window hidden while it waits for the page", () => {
    const { gate } = start();
    expect(gate.onReadyToShow()).toBe(false);
    expect(ipcMain.on).toHaveBeenCalledWith("app:settings-ready", expect.any(Function));
  });

  it("hides the window when the settings are complete", () => {
    const { listener } = start();
    listener({});
    expect(hideWindow).toHaveBeenCalledTimes(1);
    expect(showWindow).not.toHaveBeenCalled();
    expect(ipcMain.removeListener).toHaveBeenCalledWith("app:settings-ready", listener);
    vi.advanceTimersByTime(20_000);
    expect(showWindow).not.toHaveBeenCalled();
  });

  it("shows the window at once when the settings are incomplete and it already painted", () => {
    const { gate, listener } = start(false);
    gate.onReadyToShow();
    listener({});
    expect(showWindow).toHaveBeenCalledTimes(1);
  });

  it("leaves the reveal to ready-to-show when nothing painted yet", () => {
    const { listener } = start(false);
    listener({});
    expect(showWindow).not.toHaveBeenCalled();
    expect(hideWindow).not.toHaveBeenCalled();
  });

  it("ignores an unauthorized sender and keeps listening", () => {
    authorized = false;
    const { listener } = start();
    listener({});
    expect(hideWindow).not.toHaveBeenCalled();
    expect(ipcMain.removeListener).not.toHaveBeenCalled();
  });

  it("ignores a malformed message and keeps listening", () => {
    const { listener } = start();
    listener({}, "yes");
    expect(hideWindow).not.toHaveBeenCalled();
    expect(ipcMain.removeListener).not.toHaveBeenCalled();
  });

  it("shows the window when the page never gets ready", () => {
    const { gate } = start();
    vi.advanceTimersByTime(9_999);
    expect(showWindow).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(showWindow).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(" 10 s"));
    expect(gate.onReadyToShow()).toBe(true);
  });
});

describe("isAutostartLaunch on other platforms", () => {
  it.each(["win32", "linux"])("does not trust the system's login flag on %s", (platform) => {
    setPlatform(platform);
    app.getLoginItemSettings.mockReturnValue({ openAtLogin: true, wasOpenedAtLogin: true });
    expect(isAutostartLaunch()).toBe(false);
  });
});
