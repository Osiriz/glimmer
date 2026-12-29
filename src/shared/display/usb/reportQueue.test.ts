import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPORT_QUEUE_MAX, ReportQueue } from "./reportQueue";

describe("ReportQueue", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps the newest reports and drops the oldest", async () => {
    const queue = new ReportQueue();
    for (let i = 0; i <= REPORT_QUEUE_MAX; i++) queue.push(Uint8Array.of(i));
    expect(await queue.next(10)).toEqual(Uint8Array.of(1));
  });

  it("hands a report to who waits, and nothing after the timeout or a release", async () => {
    const queue = new ReportQueue();
    const first = queue.next(10);
    queue.push(Uint8Array.of(1));
    expect(await first).toEqual(Uint8Array.of(1));
    const late = queue.next(10);
    await vi.advanceTimersByTimeAsync(10);
    expect(await late).toBeNull();
    const released = queue.next(1000);
    queue.release();
    expect(await released).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
