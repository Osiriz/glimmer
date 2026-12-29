import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./elements", () => ({ logger: {} }));

import { NoAnswerError } from "../shared/display/serialErrors";
import { ConnectionOutage } from "./connectionOutage";

const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() };
let outage = new ConnectionOutage(log);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  outage = new ConnectionOutage(log);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ConnectionOutage", () => {
  it("says nothing about a connect without a failure before it", () => {
    outage.once("warn", "no flow control");
    outage.connected();
    expect(log.notice).not.toHaveBeenCalled();
  });

  it("keeps each different failure once and sends the repeats to the console only", () => {
    for (const reason of ["busy", "busy", "timeout", "busy"]) outage.failed(new Error(reason));
    expect(log.error).toHaveBeenCalledTimes(2);
    expect(log.info).toHaveBeenCalledTimes(2);
  });

  it("sums the outage up when the display is back, then starts anew", () => {
    outage.lost("unplugged");
    vi.advanceTimersByTime(30_000);
    outage.noDevice();
    outage.failed(new Error("busy"));
    outage.failed(new Error("busy"));
    outage.resetSent();
    vi.advanceTimersByTime(30_000);
    outage.connected();
    expect(log.notice).toHaveBeenCalledTimes(1);
    const line = String(log.notice.mock.calls[0]?.[0]);
    expect(line).toContain("60 s");
    expect(line).toContain("attempts: 2");
    expect(line).toContain("reset: yes");
    outage.connected();
    expect(log.notice).toHaveBeenCalledTimes(1);
    outage.failed(new Error("busy"));
    expect(log.error).toHaveBeenCalledTimes(2);
    outage.connected();
    expect(String(log.notice.mock.calls[1]?.[0])).toContain("reset: no");
  });

  it("counts a missing device as an outage, and claims no reset that was not sent", () => {
    outage.noDevice();
    vi.advanceTimersByTime(45_000);
    outage.connected();
    expect(log.notice).toHaveBeenCalledTimes(1);
    const line = String(log.notice.mock.calls[0]?.[0]);
    expect(line).toContain("45 s");
    expect(line).toContain("reset: no");
  });

  it("forgets the outage when the user gives up", () => {
    outage.lost("unplugged");
    outage.clear();
    outage.connected();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.notice).not.toHaveBeenCalled();
  });
});

describe("ConnectionOutage, the context of a line", () => {
  it("is written with the line, and does not make a repeat a new cause", () => {
    outage.failed(new Error("busy"), "revA, step open");
    outage.failed(new Error("busy"), "revA, step init");
    outage.failed(new NoAnswerError("01"), "revB, step greeting");
    outage.failed(new NoAnswerError("02"), "revB, step greeting");
    outage.lost("unplugged", "revA, step running");
    expect(log.error.mock.calls.map(([line]) => line)).toEqual([
      "Connection failed: Error: busy [revA, step open]",
      expect.stringContaining("(01). [revB, step greeting]"),
    ]);
    expect(log.info).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("[revA, step running]"));
  });
});
