import { describe, expect, it, vi } from "vitest";
import { OutageLog } from "./outageLog";

/**
 * An outage log on a clock that the test sets.
 * @returns the log, its lines and the clock
 */
function setup() {
  const log = { notice: vi.fn<(line: string) => void>(), warn: vi.fn<(line: string) => void>() };
  const clock = { now: 1_000_000 };
  return { log, clock, outage: new OutageLog(log, "Test", () => clock.now) };
}

describe("OutageLog", () => {
  it("writes the first failure and every change of its kind", () => {
    const { log, outage } = setup();
    outage.failed("network", "network ECONNREFUSED");
    outage.failed("network", "network TIMEOUT");
    outage.failed("auth", "auth 401", "stopped");
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.warn.mock.calls[0]![0]).toBe("Test: request failed (network ECONNREFUSED).");
    expect(log.warn.mock.calls[1]![0]).toBe("Test: request failed (auth 401); stopped.");
  });

  it("writes the end of an outage once, with its failures and its length", () => {
    const { log, clock, outage } = setup();
    outage.answered();
    expect(log.notice).not.toHaveBeenCalled();
    outage.failed("network", "network");
    clock.now += 30_000;
    outage.failed("server", "server 503");
    clock.now += 30_000;
    outage.answered();
    outage.answered();
    expect(log.notice).toHaveBeenCalledTimes(1);
    expect(log.notice.mock.calls[0]![0]).toContain("failed requests: 2, first one 60 s ago");
    outage.failed("server", "server 503");
    expect(log.warn).toHaveBeenCalledTimes(3);
    outage.answered();
    expect(log.notice.mock.calls[1]![0]).toContain("failed requests: 1, first one 0 s ago");
  });

  it("starts anew after a reset", () => {
    const { log, outage } = setup();
    outage.failed("network", "network");
    outage.reset();
    outage.answered();
    expect(log.notice).not.toHaveBeenCalled();
    outage.failed("network", "network");
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});
