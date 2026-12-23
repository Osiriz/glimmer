import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerProcessHealth, REPEAT_LOG_MS } from "./processHealth";
import type { GoneProcess } from "./processHealth";

const log = { warn: vi.fn() };
let gone: (details: GoneProcess) => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  const app = {
    on: vi.fn((_event: string, listener: (event: unknown, details: GoneProcess) => void) => {
      gone = (details) => listener({}, details);
    }),
  };
  registerProcessHealth(app, log);
  expect(app.on).toHaveBeenCalledWith("child-process-gone", expect.any(Function));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("registerProcessHealth", () => {
  it("logs a lost process with its type, reason and exit code", () => {
    gone({ type: "GPU", reason: "crashed", exitCode: 34 });
    expect(log.warn).toHaveBeenCalledTimes(1);
    for (const part of ["GPU", "crashed", "34"]) expect(log.warn.mock.calls[0]![0]).toContain(part);
  });

  it("ignores a process that ended normally", () => {
    gone({ type: "Utility", reason: "clean-exit", exitCode: 0 });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("does not fill the log with a process that keeps crashing", () => {
    vi.advanceTimersByTime(1000); // the app has run for a while
    gone({ type: "GPU", reason: "crashed", exitCode: 1 });
    vi.advanceTimersByTime(REPEAT_LOG_MS - 1);
    gone({ type: "GPU", reason: "crashed", exitCode: 1 });
    expect(log.warn).toHaveBeenCalledTimes(1);
    gone({ type: "GPU", reason: "oom", exitCode: 1 });
    expect(log.warn).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    gone({ type: "GPU", reason: "crashed", exitCode: 1 });
    expect(log.warn).toHaveBeenCalledTimes(3);
  });
});
