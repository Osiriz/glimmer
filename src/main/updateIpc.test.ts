import { describe, expect, it, vi } from "vitest";
import { registerUpdateIpc } from "./updateIpc";

/**
 * Register the channels with fakes.
 * @param available the version that was found
 * @param authorized whether the sender is the main window
 * @returns a caller of the channels and the fakes
 */
function channels(available: string | null, authorized = true) {
  const handlers = new Map<string, (event: never, ...args: unknown[]) => unknown>();
  const status = { automatic: true, available };
  const updates = {
    status,
    setAutomatic: vi.fn(),
    check: vi.fn(() => Promise.resolve("current" as const)),
  };
  const openExternal = vi.fn(() => Promise.resolve());
  registerUpdateIpc({
    ipc: { handle: (channel, listener) => handlers.set(channel, listener) },
    isMainRenderer: () => authorized,
    updates,
    openExternal,
  });
  const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({} as never, ...args);
  return { call, updates, openExternal };
}

describe("registerUpdateIpc", () => {
  it("answers with the status and passes the choice and a check on", async () => {
    const { call, updates } = channels("2.0.0");
    await expect(call("update:status")).resolves.toEqual({ automatic: true, available: "2.0.0" });
    await call("update:setAutomatic", false);
    expect(updates.setAutomatic).toHaveBeenCalledWith(false);
    await expect(call("update:check")).resolves.toBe("current");
  });

  it("opens the page of the found version, and nothing without one", async () => {
    const found = channels("2.0.0");
    await found.call("update:openRelease");
    expect(found.openExternal).toHaveBeenCalledWith("https://github.com/Osiriz/glimmer/releases/tag/v2.0.0");
    const none = channels(null);
    await none.call("update:openRelease");
    expect(none.openExternal).not.toHaveBeenCalled();
  });

  it.each([
    ["update:status", []],
    ["update:setAutomatic", [true]],
    ["update:check", []],
    ["update:openRelease", []],
  ])("%s refuses a foreign sender and wrong arguments", async (channel, args) => {
    const foreign = channels("2.0.0", false);
    await expect(foreign.call(channel, ...args)).rejects.toThrow(/\S/);
    const own = channels("2.0.0");
    await expect(own.call(channel, "wrong", "arguments")).rejects.toThrow();
    for (const { updates, openExternal } of [foreign, own]) {
      expect(updates.setAutomatic).not.toHaveBeenCalled();
      expect(updates.check).not.toHaveBeenCalled();
      expect(openExternal).not.toHaveBeenCalled();
    }
  });
});
