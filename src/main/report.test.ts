import { beforeEach, describe, expect, it, vi } from "vitest";

const { electron, fsMock } = vi.hoisted(() => ({
  electron: {
    app: {
      getPath: vi.fn(() => "C:\\logs"),
      getVersion: vi.fn(() => "9.8.7"),
      isPackaged: true,
    },
    clipboard: { writeText: vi.fn() },
    ipcMain: { handle: vi.fn() },
  },
  fsMock: { readFile: vi.fn() },
}));

vi.mock("electron", () => electron);
vi.mock("node:fs/promises", () => fsMock);

import { registerReportIpc } from "./report";

let authorized = true;
const context = { mode: "clock", connected: true };

/**
 * Call the registered handler the way ipcMain does.
 * @param args the IPC arguments after the event
 * @returns what the handler returns
 */
function call(...args: unknown[]): Promise<void> {
  const handler = electron.ipcMain.handle.mock.calls.find(
    ([channel]) => channel === "app:copyReport",
  )?.[1] as (...handlerArgs: unknown[]) => Promise<void>;
  return handler({}, ...args);
}

beforeEach(() => {
  vi.clearAllMocks();
  authorized = true;
  fsMock.readFile.mockResolvedValue("[t] [ERROR] something broke\n");
  registerReportIpc(() => authorized);
});

describe("app:copyReport", () => {
  it("copies the report with the version, the context and the log to the clipboard", async () => {
    await call(context);
    expect(electron.clipboard.writeText).toHaveBeenCalledTimes(1);
    const text = String(electron.clipboard.writeText.mock.calls[0]?.[0]);
    expect(text).toContain("9.8.7");
    expect(text).toContain("clock");
    expect(text).toContain("something broke");
    expect(String(fsMock.readFile.mock.calls[0]?.[0])).toContain("C:\\logs");
  });

  it("still copies a report when the log cannot be read", async () => {
    fsMock.readFile.mockRejectedValue(new Error("ENOENT"));
    await call(context);
    expect(electron.clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(String(electron.clipboard.writeText.mock.calls[0]?.[0])).not.toContain("something broke");
  });

  it("refuses a wrong context, extra arguments and a missing one", async () => {
    await expect(call({ mode: "nope", connected: true })).rejects.toThrow();
    await expect(call(context, "extra")).rejects.toThrow();
    await expect(call()).rejects.toThrow();
    expect(electron.clipboard.writeText).not.toHaveBeenCalled();
  });

  it("refuses an unauthorized sender", async () => {
    authorized = false;
    await expect(call(context)).rejects.toThrow("Unauthorized");
    expect(electron.clipboard.writeText).not.toHaveBeenCalled();
  });
});

describe("app:copyReport sources", () => {
  it("reads the log as utf8 from the logs folder and names the system", async () => {
    await call(context);
    expect(electron.app.getPath).toHaveBeenCalledWith("logs");
    expect(fsMock.readFile.mock.calls[0]?.[1]).toBe("utf8");
    const text = String(electron.clipboard.writeText.mock.calls[0]?.[0]);
    expect(text).toContain(process.platform);
    expect(text).toContain(process.arch);
  });
});
