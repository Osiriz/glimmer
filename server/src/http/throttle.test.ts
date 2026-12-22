import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { throttle } from "./throttle";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("throttle", () => {
  it("runs the first call at once and folds the calls of the interval into one more", () => {
    const run = vi.fn();
    const throttled = throttle(run, 500);
    throttled();
    throttled();
    throttled();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not run again when nothing was called during the interval", () => {
    const run = vi.fn();
    const throttled = throttle(run, 500);
    throttled();
    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(1);
    throttled();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("runs a folded call once, not again at every later interval", () => {
    const run = vi.fn();
    const throttled = throttle(run, 500);
    throttled();
    throttled();
    vi.advanceTimersByTime(5000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps the interval between the folded call and the next one", () => {
    const run = vi.fn();
    const throttled = throttle(run, 500);
    throttled();
    throttled();
    vi.advanceTimersByTime(500);
    throttled();
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(500);
    expect(run).toHaveBeenCalledTimes(3);
  });
});
