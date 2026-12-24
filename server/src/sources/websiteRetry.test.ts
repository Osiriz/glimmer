import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WEBSITE_RETRY_BASE_MS, WEBSITE_RETRY_MAX_MS } from "../../../src/shared/content/websiteRetry";
import { WebsiteRetry } from "./websiteRetry";

let wanted = true;
const load = vi.fn<() => Promise<void>>();
const onLoaded = vi.fn();
const log = { notice: vi.fn(), warn: vi.fn() };
let retry: WebsiteRetry;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  wanted = true;
  load.mockReset().mockResolvedValue(undefined);
  retry = new WebsiteRetry({ load, wanted: () => wanted, onLoaded, wallClock: () => Date.now(), log });
});

afterEach(() => {
  vi.useRealTimers();
});

it("tries again after the first wait and says that the page loads", async () => {
  expect(retry.active).toBe(false);
  retry.begin(new Error("offline"));
  expect(retry.active).toBe(true);
  await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS - 1);
  expect(load).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(load).toHaveBeenCalledTimes(1);
  expect(onLoaded).toHaveBeenCalledTimes(1);
  expect(log.notice).toHaveBeenCalledTimes(1);
  expect(log.notice.mock.calls[0]?.[0]).toContain(`attempts: 1, first one ${WEBSITE_RETRY_BASE_MS / 1000} s`);
  expect(retry.active).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("waits longer after every failure and logs a cause once", async () => {
  load.mockRejectedValue(new Error("offline"));
  retry.begin(new Error("offline"));
  await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
  await vi.advanceTimersByTimeAsync(2 * WEBSITE_RETRY_BASE_MS - 1);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(load).toHaveBeenCalledTimes(2);
  expect(log.warn).not.toHaveBeenCalled();
  load.mockRejectedValue(new Error("refused"));
  await vi.advanceTimersByTimeAsync(3 * WEBSITE_RETRY_MAX_MS);
  expect(log.warn).toHaveBeenCalledTimes(1);
  expect(retry.active).toBe(true);
  expect(onLoaded).not.toHaveBeenCalled();
});

it("ends when the page is not wanted any more", async () => {
  retry.begin(new Error("offline"));
  wanted = false;
  expect(retry.active).toBe(false);
  await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_MAX_MS);
  expect(load).not.toHaveBeenCalled();
  wanted = true;
  expect(retry.active).toBe(false);
});

it("can be called off, and a second failure replaces the first", async () => {
  retry.begin(new Error("offline"));
  retry.begin(new Error("offline"));
  expect(vi.getTimerCount()).toBe(1);
  retry.cancel();
  expect(vi.getTimerCount()).toBe(0);
  expect(retry.active).toBe(false);
});

it.each([true, false])(
  "says nothing about a try that was called off while it ran (loaded: %s)",
  async (loads) => {
    let settle!: () => void;
    load.mockImplementation(
      () =>
        new Promise((resolve, reject) => (settle = () => (loads ? resolve() : reject(new Error("late"))))),
    );
    retry.begin(new Error("offline"));
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    retry.cancel();
    settle();
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_MAX_MS);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onLoaded).not.toHaveBeenCalled();
    expect(log.notice).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  },
);
