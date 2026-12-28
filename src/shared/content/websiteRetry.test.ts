import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errorMessage } from "../diagnostics/errorMessage";
import {
  WEBSITE_RETRY_BASE_MS,
  WEBSITE_RETRY_MAX_MS,
  WebsiteRetry,
  websiteRetryDelayMs,
} from "./websiteRetry";

describe("websiteRetryDelayMs", () => {
  it("doubles with every failure up to the limit", () => {
    expect([1, 2, 3, 4, 5, 6, 60].map(websiteRetryDelayMs)).toEqual([
      WEBSITE_RETRY_BASE_MS,
      30_000,
      60_000,
      120_000,
      240_000,
      WEBSITE_RETRY_MAX_MS,
      WEBSITE_RETRY_MAX_MS,
    ]);
  });
});

describe("WebsiteRetry", () => {
  const PAGE = "https://example.test/";
  let wanted = true;
  let postponed = false;
  const load = vi.fn<() => Promise<void>>();
  const onLoaded = vi.fn();
  const log = { notice: vi.fn(), warn: vi.fn() };
  let retry: WebsiteRetry;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    wanted = true;
    postponed = false;
    load.mockReset().mockResolvedValue(undefined);
    retry = new WebsiteRetry({
      load,
      wanted: () => wanted,
      postponed: () => postponed,
      onLoaded,
      describe: errorMessage,
      wallClock: () => Date.now(),
      log,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("tries again after the first wait and says that the page loads", async () => {
    expect(retry.active).toBe(false);
    expect(retry.begin(PAGE, new Error("offline"))).toBe(true);
    expect(retry.active).toBe(true);
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS - 1);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onLoaded).toHaveBeenCalledTimes(1);
    expect(log.notice).toHaveBeenCalledTimes(1);
    expect(log.notice.mock.calls[0]?.[0]).toMatch(/\b1\b.*\b15 s/);
    expect(retry.active).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does without someone to tell, and without a reason to wait", async () => {
    const plain = new WebsiteRetry({
      load,
      wanted: () => true,
      describe: errorMessage,
      wallClock: () => Date.now(),
      log,
    });
    plain.begin(PAGE, new Error("offline"));
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    expect(load).toHaveBeenCalledTimes(1);
    expect(log.notice).toHaveBeenCalledTimes(1);
  });

  it("waits longer after every failure and logs a cause once", async () => {
    load.mockRejectedValue(new Error("offline"));
    retry.begin(PAGE, new Error("offline"));
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    await vi.advanceTimersByTimeAsync(2 * WEBSITE_RETRY_BASE_MS - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(log.warn).not.toHaveBeenCalled();
    load.mockRejectedValue(new Error("refused"));
    await vi.advanceTimersByTimeAsync(3 * WEBSITE_RETRY_MAX_MS);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("refused"));
    expect(retry.active).toBe(true);
    expect(onLoaded).not.toHaveBeenCalled();
  });

  it("ends when the page is not wanted any more", async () => {
    retry.begin(PAGE, new Error("offline"));
    wanted = false;
    expect(retry.active).toBe(false);
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_MAX_MS);
    expect(load).not.toHaveBeenCalled();
    wanted = true;
    expect(retry.active).toBe(false);
  });

  it("puts a try off without counting it", async () => {
    retry.begin(PAGE, new Error("offline"));
    postponed = true;
    await vi.advanceTimersByTimeAsync(3 * WEBSITE_RETRY_BASE_MS);
    expect(load).not.toHaveBeenCalled();
    postponed = false;
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    expect(load).toHaveBeenCalledTimes(1);
    expect(log.notice.mock.calls[0]?.[0]).toMatch(/\b1\b/);
  });

  it("can be called off, and a second failure replaces the planned try", () => {
    retry.begin(PAGE, new Error("offline"));
    retry.begin(PAGE, new Error("offline"));
    expect(vi.getTimerCount()).toBe(1);
    retry.cancel();
    expect(vi.getTimerCount()).toBe(0);
    expect(retry.active).toBe(false);
  });

  it("remembers the failures of an address when it is called off, not when it is told to forget them", async () => {
    retry.begin(PAGE, new Error("offline"));
    retry.cancel();
    expect(retry.begin(PAGE, new Error("offline"))).toBe(false);
    expect(retry.begin(PAGE, new Error("refused"))).toBe(true);
    // Another address starts from the beginning.
    expect(retry.begin("https://example.org/", new Error("refused"))).toBe(true);
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    expect(load).toHaveBeenCalledTimes(1);
    retry.begin(PAGE, new Error("offline"));
    retry.forget();
    expect(vi.getTimerCount()).toBe(0);
    expect(retry.begin(PAGE, new Error("offline"))).toBe(true);
  });

  it("says that a page loads that was loaded in another way, but not for another address", () => {
    retry.loaded(PAGE);
    retry.begin(PAGE, new Error("offline"));
    retry.loaded("https://example.org/");
    expect(log.notice).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    retry.begin(PAGE, new Error("offline"));
    retry.loaded(PAGE);
    expect(log.notice).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    retry.loaded(PAGE);
    expect(log.notice).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])(
    "says nothing about a try that was called off while it ran (loaded: %s)",
    async (loads) => {
      let settle!: () => void;
      load.mockImplementation(
        () =>
          new Promise((resolve, reject) => (settle = () => (loads ? resolve() : reject(new Error("late"))))),
      );
      retry.begin(PAGE, new Error("offline"));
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
});
