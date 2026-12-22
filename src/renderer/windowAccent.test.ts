import { beforeEach, describe, expect, it, vi } from "vitest";

const { bridge, logger, listeners } = vi.hoisted(() => ({
  bridge: {
    getAccentColor: vi.fn((): Promise<unknown> => Promise.resolve("0078D4FF")),
    onAccentColorChanged: vi.fn(),
  },
  logger: { warn: vi.fn() },
  listeners: [] as Array<(color: unknown) => void>,
}));

vi.mock("./elements", () => ({ systemBridge: bridge, logger }));
vi.mock("./appThemeForm", () => ({ setWindowAccent: vi.fn() }));

import { setWindowAccent } from "./appThemeForm";
import { loadWindowAccent, wireWindowAccent } from "./windowAccent";

beforeEach(() => {
  vi.clearAllMocks();
  listeners.length = 0;
  bridge.getAccentColor.mockResolvedValue("0078D4FF");
  bridge.onAccentColorChanged.mockImplementation((callback: (color: unknown) => void) => {
    listeners.push(callback);
  });
});

describe("loadWindowAccent", () => {
  it("returns the accent colour the main process reports", async () => {
    await expect(loadWindowAccent()).resolves.toBe("0078D4FF");
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("returns null when Windows gave none", async () => {
    bridge.getAccentColor.mockResolvedValue(null);
    await expect(loadWindowAccent()).resolves.toBeNull();
  });

  it("treats an answer that is not a colour as none, without a warning", async () => {
    for (const bad of ["", "#0078D4", "0078D4", 7, {}, undefined]) {
      bridge.getAccentColor.mockResolvedValue(bad);
      await expect(loadWindowAccent()).resolves.toBeNull();
    }
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("returns null and warns when the main process cannot be asked", async () => {
    bridge.getAccentColor.mockRejectedValue(new Error("no handler"));
    await expect(loadWindowAccent()).resolves.toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });
});

describe("wireWindowAccent", () => {
  it("hands every new accent colour to the app window", () => {
    wireWindowAccent();
    expect(listeners).toHaveLength(1);
    listeners[0]!("FF8800FF");
    expect(setWindowAccent).toHaveBeenLastCalledWith("FF8800FF");
  });

  it("hands null on when the new colour is none or not a colour", () => {
    wireWindowAccent();
    for (const bad of [null, "broken", 12, undefined]) {
      listeners[0]!(bad);
      expect(setWindowAccent).toHaveBeenLastCalledWith(null);
    }
  });
});
