import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { electron, fsMock, logFile } = vi.hoisted(() => ({
  electron: {
    app: { isPackaged: false, getPath: vi.fn(() => "C:\\logs"), getVersion: vi.fn(() => "1.2.3") },
    ipcMain: { on: vi.fn(), handle: vi.fn() },
  },
  fsMock: { mkdir: vi.fn(() => Promise.resolve()) },
  logFile: {
    append: vi.fn((_line: string) => Promise.resolve()),
    flush: vi.fn(() => Promise.resolve()),
    file: "",
  },
}));

vi.mock("electron", () => electron);
vi.mock("node:fs/promises", () => fsMock);
vi.mock("./logFile", () => ({
  RotatingLogFile: class {
    constructor(file: string) {
      logFile.file = file;
    }
    append = logFile.append;
    flush = logFile.flush;
  },
}));

import { setupLogging } from "./logging";
import { thrownMessage } from "../testUtils";
import type { LogRecord, Logger } from "../shared/diagnostics/logger";

/**
 * A logger that keeps the sink and the records written to it.
 * @returns the fake logger
 */
function fakeLogger() {
  const sinks: Array<(record: LogRecord) => void> = [];
  return {
    sinks,
    addSink: (sink: (record: LogRecord) => void) => sinks.push(sink),
    write: vi.fn(),
    error: vi.fn(),
  };
}

const record = (level: LogRecord["level"], message = "hello"): LogRecord => ({
  level,
  message,
  timestamp: "2026-01-01T00:00:00.000Z",
});

let logger: ReturnType<typeof fakeLogger>;
let authorized = true;
let consoleSpies: Record<"error" | "warn" | "info" | "debug", ReturnType<typeof vi.spyOn>>;
const streamHandlers: Array<(error: NodeJS.ErrnoException) => void> = [];

/** Wire the logging against the fakes. */
function setup(): void {
  setupLogging(logger as unknown as Logger, () => authorized);
}

/**
 * The listener registered for a channel.
 * @param mock the `on`/`handle` mock
 * @param channel the IPC channel
 * @returns the listener
 */
function listenerOf(mock: ReturnType<typeof vi.fn>, channel: string) {
  return mock.mock.calls.find((call) => call[0] === channel)![1] as (
    event: unknown,
    ...a: unknown[]
  ) => unknown;
}

beforeEach(() => {
  vi.clearAllMocks();
  logger = fakeLogger();
  authorized = true;
  electron.app.isPackaged = false;
  streamHandlers.length = 0;
  consoleSpies = {
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
    debug: vi.spyOn(console, "debug").mockImplementation(() => undefined),
  };
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, "on").mockImplementation(((event: string, handler: never) => {
      if (event === "error") streamHandlers.push(handler);
      return stream;
    }) as never);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the log file", () => {
  it("lives in the app's log folder under the product name", () => {
    setup();
    expect(fsMock.mkdir).toHaveBeenCalledWith("C:\\logs", { recursive: true });
    expect(logFile.file).toMatch(/\.log$/);
  });

  it.each(["notice", "warn", "error"] as const)("keeps %s records with their level", async (level) => {
    setup();
    logger.sinks[0]!(record(level));
    await vi.waitFor(() => expect(logFile.append).toHaveBeenCalledTimes(1));
    expect(logFile.append.mock.calls[0]![0]).toContain(`[${level.toUpperCase()}] hello`);
  });

  it("offers to wait until the records so far are written", async () => {
    const flush = setupLogging(logger as unknown as Logger, () => authorized);
    logger.sinks[0]!(record("error"));
    await flush();
    expect(logFile.append).toHaveBeenCalledTimes(1);
    expect(logFile.flush.mock.invocationCallOrder[0]).toBeGreaterThan(
      logFile.append.mock.invocationCallOrder[0]!,
    );
  });

  it("masks file paths, also in forwarded records", async () => {
    setup();
    logger.sinks[0]!(record("error", "EACCES: permission denied, open 'C:\\Users\\someone\\key.bin'"));
    await vi.waitFor(() => expect(logFile.append).toHaveBeenCalledTimes(1));
    expect(logFile.append.mock.calls[0]![0]).toContain("EACCES");
    expect(logFile.append.mock.calls[0]![0]).not.toContain("someone");
  });

  it("keeps a message with line breaks on one line, so it cannot fake further records", async () => {
    setup();
    logger.sinks[0]!(record("warn", "first\n[2026-01-01T00:00:00.000Z] [ERROR] fake\r\nlast\rend"));
    await vi.waitFor(() => expect(logFile.append).toHaveBeenCalledTimes(1));
    const line = logFile.append.mock.calls[0]![0];
    expect(line.split("\n")).toHaveLength(2);
    expect(line.endsWith("\n")).toBe(true);
    expect(line).not.toContain("\r");
    // The break stays visible.
    expect(line).toContain("first\\n[");
  });

  it("still logs when the folder cannot be created", async () => {
    fsMock.mkdir.mockRejectedValueOnce(new Error("EACCES"));
    setup();
    logger.sinks[0]!(record("error"));
    await vi.waitFor(() => expect(logFile.append).toHaveBeenCalledTimes(1));
  });
});

describe("the console", () => {
  it.each(["error", "warn", "info", "debug"] as const)("mirrors %s records in development", (level) => {
    setup();
    logger.sinks[0]!(record(level));
    expect(consoleSpies[level]).toHaveBeenCalledTimes(1);
  });

  it("shows a notice as information", () => {
    electron.app.isPackaged = true;
    setup();
    logger.sinks[0]!(record("notice"));
    expect(consoleSpies.info).toHaveBeenCalledTimes(1);
  });

  it("shows only warnings and errors in a packaged build", () => {
    electron.app.isPackaged = true;
    setup();
    logger.sinks[0]!(record("info"));
    logger.sinks[0]!(record("debug"));
    logger.sinks[0]!(record("warn"));
    logger.sinks[0]!(record("error"));
    expect(consoleSpies.info).not.toHaveBeenCalled();
    expect(consoleSpies.debug).not.toHaveBeenCalled();
    expect(consoleSpies.warn).toHaveBeenCalledTimes(1);
    expect(consoleSpies.error).toHaveBeenCalledTimes(1);
  });

  it("survives a closed console", () => {
    consoleSpies.info.mockImplementation(() => {
      throw new Error("EPIPE");
    });
    setup();
    expect(() => logger.sinks[0]!(record("info"))).not.toThrow();
  });
});

describe("console stream errors", () => {
  it.each(["EPIPE", "ECONNRESET"])("ignores %s", (code) => {
    setup();
    for (const handler of streamHandlers) handler(Object.assign(new Error("x"), { code }));
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("reports any other error", () => {
    setup();
    expect(streamHandlers).toHaveLength(2);
    streamHandlers[0]!(Object.assign(new Error("disk"), { code: "EIO" }));
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("stops writing to the console after such an error, so reporting it cannot loop", async () => {
    setup();
    streamHandlers[1]!(Object.assign(new Error("disk"), { code: "EIO" }));
    streamHandlers[0]!(Object.assign(new Error("disk"), { code: "EIO" }));
    expect(logger.error).toHaveBeenCalledTimes(1);
    logger.sinks[0]!(record("error"));
    expect(consoleSpies.error).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(logFile.append).toHaveBeenCalledTimes(1));
  });
});

describe("log:append", () => {
  it("writes a record forwarded by the main renderer", () => {
    setup();
    listenerOf(electron.ipcMain.on, "log:append")({}, "warn", "from renderer");
    expect(logger.write).toHaveBeenCalledWith(
      expect.objectContaining({ level: "warn", message: "from renderer" }),
    );
  });

  it("ignores an unauthorized sender", () => {
    authorized = false;
    setup();
    listenerOf(electron.ipcMain.on, "log:append")({}, "warn", "x");
    expect(logger.write).not.toHaveBeenCalled();
  });

  it("ignores a malformed record", () => {
    setup();
    listenerOf(electron.ipcMain.on, "log:append")({}, "loud", "x");
    listenerOf(electron.ipcMain.on, "log:append")({}, "warn");
    expect(logger.write).not.toHaveBeenCalled();
  });
});

describe("app:isPackaged", () => {
  it("tells the renderer whether this is a packaged build", () => {
    setup();
    electron.app.isPackaged = true;
    expect(listenerOf(electron.ipcMain.handle, "app:isPackaged")({})).toBe(true);
    electron.app.isPackaged = false;
    expect(listenerOf(electron.ipcMain.handle, "app:isPackaged")({})).toBe(false);
  });

  it("refuses an unauthorized sender and extra arguments", () => {
    setup();
    expect(() => listenerOf(electron.ipcMain.handle, "app:isPackaged")({}, "extra")).toThrow();
    authorized = false;
    expect(() => listenerOf(electron.ipcMain.handle, "app:isPackaged")({})).toThrow();
  });
});

describe("app:getVersion", () => {
  it("tells the renderer the version of the app", () => {
    setup();
    expect(listenerOf(electron.ipcMain.handle, "app:getVersion")({})).toBe("1.2.3");
  });

  it("refuses an unauthorized sender and extra arguments", () => {
    setup();
    expect(() => listenerOf(electron.ipcMain.handle, "app:getVersion")({}, "extra")).toThrow();
    authorized = false;
    expect(() => listenerOf(electron.ipcMain.handle, "app:getVersion")({})).toThrow();
  });
});

describe("log details", () => {
  it("asks Electron for the logs folder", () => {
    setup();
    expect(electron.app.getPath).toHaveBeenCalledWith("logs");
  });

  it.each(["info", "debug"] as const)(
    "writes no %s record to the file, however long one waits",
    async (level) => {
      setup();
      logger.sinks[0]!(record(level));
      for (let tick = 0; tick < 20; tick++) await Promise.resolve();
      expect(logFile.append).not.toHaveBeenCalled();
    },
  );

  it.each(["error", "warn", "info", "debug"] as const)(
    "shows the level in capitals and the message in the console for %s",
    (level) => {
      setup();
      logger.sinks[0]!(record(level));
      expect(String(consoleSpies[level].mock.calls[0]?.[0])).toContain(`[${level.toUpperCase()}] hello`);
    },
  );

  it("names the error of another console stream failure", () => {
    setup();
    streamHandlers[0]!(Object.assign(new Error("disk is gone"), { code: "EIO" }));
    expect(String(logger.error.mock.calls[0]?.[0])).toContain("disk is gone");
  });

  it("gives every refusal of an unauthorized sender a message", () => {
    setup();
    authorized = false;
    for (const channel of ["app:isPackaged", "app:getVersion"]) {
      expect(thrownMessage(() => listenerOf(electron.ipcMain.handle, channel)({}))).not.toBe("");
    }
  });
});
