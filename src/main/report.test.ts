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
    shell: { openExternal: vi.fn(() => Promise.resolve()) },
  },
  fsMock: { readFile: vi.fn() },
}));

vi.mock("electron", () => electron);
vi.mock("node:fs/promises", () => fsMock);

import { ConnectionFacts } from "../shared/diagnostics/connectionFacts";
import { DEFAULT_SETTINGS } from "../shared/settings";
import { registerReportIpc } from "./report";

let authorized = true;
const context = { mode: "clock", facts: new ConnectionFacts(() => 0).snapshot() };

/**
 * Call the registered handler the way ipcMain does.
 * @param args the IPC arguments after the event
 * @returns what the handler returns
 */
function call(...args: unknown[]): Promise<void> {
  return invoke("app:copyReport", ...args);
}

/**
 * Call the handler of a channel.
 * @param channel the channel
 * @param args the IPC arguments after the event
 * @returns what the handler returns
 */
function invoke(channel: string, ...args: unknown[]): Promise<void> {
  const handler = electron.ipcMain.handle.mock.calls.find(([name]) => name === channel)?.[1] as (
    ...handlerArgs: unknown[]
  ) => Promise<void>;
  return handler({}, ...args);
}

beforeEach(() => {
  vi.clearAllMocks();
  authorized = true;
  fsMock.readFile.mockResolvedValue("[t] [ERROR] something broke\n");
  registerReportIpc(() => authorized, { get: () => DEFAULT_SETTINGS });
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
    fsMock.readFile.mockRejectedValue(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
    await call(context);
    expect(electron.clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(String(electron.clipboard.writeText.mock.calls[0]?.[0])).not.toContain("something broke");
    expect(String(electron.clipboard.writeText.mock.calls[0]?.[0])).not.toContain("ENOENT");
  });

  it("refuses a wrong context, extra arguments and a missing one", async () => {
    await expect(call({ ...context, mode: "nope" })).rejects.toThrow();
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
  it("tells a packaged build from a development build", async () => {
    await call(context);
    electron.app.isPackaged = false;
    await call(context);
    electron.app.isPackaged = true;
    const [packaged, development] = electron.clipboard.writeText.mock.calls.map(
      ([text]) => /^App: 9\.8\.7 \((.+)\)$/m.exec(String(text))?.[1],
    );
    expect(packaged).toBeTruthy();
    expect(development).toBeTruthy();
    expect(development).not.toBe(packaged);
  });

  it("reads the log as utf8 from the logs folder and names the system", async () => {
    await call(context);
    expect(electron.app.getPath).toHaveBeenCalledWith("logs");
    expect(fsMock.readFile.mock.calls[0]?.[1]).toBe("utf8");
    const text = String(electron.clipboard.writeText.mock.calls[0]?.[0]);
    expect(text).toContain(process.platform);
    expect(text).toContain(process.arch);
    expect(text).toContain(`Node ${process.versions.node}`);
  });
});

const failure = (code: string) => Object.assign(new Error(`${code} C:\\Users\\someone`), { code });

/**
 * Copy a report with the given files.
 * @param current the current log, or its error
 * @param older the older log, or its error
 * @returns the report
 */
async function report(current: string | Error, older: string | Error): Promise<string> {
  fsMock.readFile.mockImplementation((file: string) => {
    const content = file.endsWith(".1") ? older : current;
    return typeof content === "string" ? Promise.resolve(content) : Promise.reject(content);
  });
  await call(context);
  return String(electron.clipboard.writeText.mock.calls[0]?.[0]);
}

describe("app:copyReport log files", () => {
  it("puts the older file in front of the current one", async () => {
    const text = await report("[t] [WARN] new\n", "[t] [WARN] old\n");
    expect(text.indexOf("[WARN] old")).toBeGreaterThan(0);
    expect(text.indexOf("[WARN] old")).toBeLessThan(text.indexOf("[WARN] new"));
  });

  it("starts the current file on a line of its own when the older one ends in the middle of a line", async () => {
    const text = await report("[t] [WARN] new\n", "[t] [WARN] old");
    expect(text).toMatch(/\[WARN\] old\r?\n/);
  });

  it("names the code when the current file cannot be read, without its path", async () => {
    const text = await report(failure("EACCES"), failure("ENOENT"));
    expect(text).toContain("EACCES");
    expect(text).not.toContain("someone");
  });

  it("does not mind an older file that cannot be read", async () => {
    const text = await report("[t] [WARN] new\n", failure("EBUSY"));
    expect(text).toContain("[WARN] new");
    expect(text).not.toContain("EBUSY");
  });
});

describe("app:openIssue", () => {
  it("opens the issue form with the variant and the display name, and nothing else", async () => {
    await invoke("app:openIssue", context);
    expect(electron.shell.openExternal).toHaveBeenCalledTimes(1);
    const url = new URL(String(electron.shell.openExternal.mock.calls[0]));
    expect(url.origin + url.pathname).toBe("https://github.com/Osiriz/glimmer/issues/new");
    expect([...url.searchParams.keys()]).toEqual(["template", "variant", "display"]);
    expect(url.searchParams.get("variant")).toBe("Windows app");
  });

  it("refuses a wrong context, free text and an unauthorized sender", async () => {
    await expect(invoke("app:openIssue", { ...context, display: "text" })).rejects.toThrow();
    await expect(invoke("app:openIssue", "https://example.org")).rejects.toThrow();
    authorized = false;
    await expect(invoke("app:openIssue", context)).rejects.toThrow("Unauthorized");
    expect(electron.shell.openExternal).not.toHaveBeenCalled();
  });
});
