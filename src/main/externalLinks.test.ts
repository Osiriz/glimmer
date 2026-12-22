import { beforeEach, describe, expect, it, vi } from "vitest";

const { electron } = vi.hoisted(() => ({
  electron: {
    ipcMain: { handle: vi.fn() },
    shell: { openExternal: vi.fn(() => Promise.resolve()) },
  },
}));

vi.mock("electron", () => electron);

import { registerExternalLinksIpc } from "./externalLinks";

let authorized = true;

/**
 * Call the registered handler the way ipcMain does.
 * @param args the IPC arguments after the event
 * @returns what the handler returns
 */
function call(...args: unknown[]): Promise<void> {
  const handler = electron.ipcMain.handle.mock.calls.find(
    ([channel]) => channel === "app:openExternal",
  )?.[1] as (...handlerArgs: unknown[]) => Promise<void>;
  return handler({}, ...args);
}

beforeEach(() => {
  vi.clearAllMocks();
  authorized = true;
  registerExternalLinksIpc(() => authorized);
});

describe("app:openExternal", () => {
  it("opens an allowed address in the browser", async () => {
    await call("https://steamcommunity.com/dev/apikey");
    expect(electron.shell.openExternal).toHaveBeenCalledWith("https://steamcommunity.com/dev/apikey");
  });

  it("refuses any other address, extra arguments and a missing one", async () => {
    await expect(call("https://example.com/")).rejects.toThrow();
    await expect(call("file:///C:/Windows/System32/calc.exe")).rejects.toThrow();
    await expect(call("https://steamcommunity.com/dev/apikey", "extra")).rejects.toThrow();
    await expect(call()).rejects.toThrow();
    expect(electron.shell.openExternal).not.toHaveBeenCalled();
  });

  it("refuses an unauthorized sender", async () => {
    authorized = false;
    await expect(call("https://steamcommunity.com/dev/apikey")).rejects.toThrow("Unauthorized");
    expect(electron.shell.openExternal).not.toHaveBeenCalled();
  });
});
