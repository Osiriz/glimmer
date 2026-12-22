import { beforeEach, describe, expect, it, vi } from "vitest";

const { electron, state } = vi.hoisted(() => ({
  electron: {
    ipcMain: { handle: vi.fn() },
    systemPreferences: { getAccentColor: vi.fn((): unknown => "0078D4FF"), on: vi.fn() },
  },
  state: { authorized: true },
}));

vi.mock("electron", () => electron);

import { readAccentColor, registerSystemColors } from "./systemColors";

const send = vi.fn();
const log = { warn: vi.fn() };

/**
 * Call the registered handler the way ipcMain does.
 * @param args the IPC arguments after the event
 * @returns what the handler returns
 */
function call(...args: unknown[]): unknown {
  const handler = electron.ipcMain.handle.mock.calls.find(
    ([channel]) => channel === "app:getAccentColor",
  )?.[1] as (...handlerArgs: unknown[]) => unknown;
  return handler({}, ...args);
}

/** Let Windows announce a new accent colour. */
function changeAccent(): void {
  const listener = electron.systemPreferences.on.mock.calls.find(
    ([event]) => event === "accent-color-changed",
  )?.[1] as () => void;
  listener();
}

beforeEach(() => {
  vi.clearAllMocks();
  state.authorized = true;
  electron.systemPreferences.getAccentColor.mockReturnValue("0078D4FF");
  registerSystemColors({ isMainRenderer: () => state.authorized, send, log });
});

describe("readAccentColor", () => {
  it("returns the colour Windows reports", () => {
    expect(readAccentColor(log)).toBe("0078D4FF");
  });

  it("returns null for anything that is not an RGBA colour", () => {
    for (const bad of ["", "#0078D4", "0078D4", 12, null, undefined, false]) {
      electron.systemPreferences.getAccentColor.mockReturnValue(bad);
      expect(readAccentColor(log)).toBeNull();
    }
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("returns null and logs when Windows cannot be asked", () => {
    electron.systemPreferences.getAccentColor.mockImplementation(() => {
      throw new Error("no registry");
    });
    expect(readAccentColor(log)).toBeNull();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});

describe("app:getAccentColor", () => {
  it("answers with the accent colour", () => {
    expect(call()).toBe("0078D4FF");
  });

  it("answers null when there is no usable accent colour", () => {
    electron.systemPreferences.getAccentColor.mockReturnValue("");
    expect(call()).toBeNull();
  });

  it("refuses extra arguments", () => {
    expect(() => call("extra")).toThrow();
  });

  it("refuses an unauthorized sender", () => {
    state.authorized = false;
    expect(() => call()).toThrow("Unauthorized");
    expect(electron.systemPreferences.getAccentColor).not.toHaveBeenCalled();
  });
});

describe("accent-color-changed", () => {
  it("tells the renderer the new colour after it was read and checked again", () => {
    electron.systemPreferences.getAccentColor.mockReturnValue("FF8800FF");
    changeAccent();
    expect(send).toHaveBeenCalledWith("system:accentColor", "FF8800FF");
  });

  it("tells the renderer null when the new colour is unusable", () => {
    electron.systemPreferences.getAccentColor.mockReturnValue("broken");
    changeAccent();
    expect(send).toHaveBeenCalledWith("system:accentColor", null);
  });
});

describe("readAccentColor log", () => {
  it("names the reason in the log", () => {
    electron.systemPreferences.getAccentColor.mockImplementation(() => {
      throw new Error("no registry");
    });
    readAccentColor(log);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("no registry");
  });
});
