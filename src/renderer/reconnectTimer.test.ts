import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReconnectTimer } from "./reconnectTimer";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("waits once, and is no longer pending when the retry runs", () => {
  const timer = new ReconnectTimer();
  expect(timer.isPending).toBe(false);
  const pending: boolean[] = [];
  timer.start(100, () => pending.push(timer.isPending));
  expect(timer.isPending).toBe(true);
  vi.advanceTimersByTime(99);
  expect(pending).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect(pending).toEqual([false]);
});

it("replaces the retry that is waiting", () => {
  const timer = new ReconnectTimer();
  const [first, second] = [vi.fn(), vi.fn()];
  timer.start(100, first);
  timer.start(200, second);
  vi.advanceTimersByTime(1000);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

it("forgets a cancelled retry, and cancels nothing without one", () => {
  const timer = new ReconnectTimer();
  const retry = vi.fn();
  timer.start(100, retry);
  timer.cancel();
  timer.cancel();
  expect(timer.isPending).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(retry).not.toHaveBeenCalled();
});
