import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffDelay, BROKEN_CYCLE_RETRY_MS, PollLoop } from "./pollLoop";
import type { PollLoopOptions } from "./pollLoop";
import { SourceApiError } from "./sourceApiError";

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * A loop on the fake clock whose requests are counted.
 * @param options what differs from a request that ends at once
 * @returns the loop and its request
 */
function setup(options: Partial<PollLoopOptions> = {}) {
  const cycle = vi.fn(() => Promise.resolve());
  const loop = new PollLoop({ cycle, now: () => Date.now(), internalErrors: "message", ...options });
  return { loop, cycle };
}

describe("backoffDelay", () => {
  it("doubles from the base up to the maximum", () => {
    expect([1, 2, 3, 4].map((n) => backoffDelay(10, 50, n))).toEqual([10, 20, 40, 50]);
  });
});

describe("PollLoop timing", () => {
  it("runs the request after the wait, once", async () => {
    const { loop, cycle } = setup();
    loop.schedule(100);
    await vi.advanceTimersByTimeAsync(99);
    expect(cycle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(cycle).toHaveBeenCalledTimes(1);
  });

  it("replaces the planned request", async () => {
    const { loop, cycle } = setup();
    loop.schedule(100);
    loop.schedule(500);
    await vi.advanceTimersByTimeAsync(499);
    expect(cycle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(cycle).toHaveBeenCalledTimes(1);
  });

  it("plans an overdue request for now, not for the past", () => {
    const planned = vi.spyOn(globalThis, "setTimeout");
    const { loop } = setup();
    loop.resume({ ...loop.snapshot(), nextPollAt: Date.now() - 1000, pollDelayMs: 5000 });
    expect(planned).toHaveBeenLastCalledWith(expect.any(Function), 0);
    loop.stop();
    planned.mockRestore();
  });

  it("stop() drops the planned request, also when there is none", async () => {
    const { loop, cycle } = setup();
    loop.stop();
    loop.schedule(100);
    loop.stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(cycle).not.toHaveBeenCalled();
  });

  it("asks soon after a resume, but not inside a backoff", async () => {
    const { loop, cycle } = setup();
    loop.schedule(60_000);
    expect(loop.refreshSoon(50)).toBe(true);
    await vi.advanceTimersByTimeAsync(50);
    expect(cycle).toHaveBeenCalledTimes(1);

    loop.backOff(1000);
    await vi.advanceTimersByTimeAsync(400);
    loop.refreshSoon(50);
    await vi.advanceTimersByTimeAsync(599);
    expect(cycle).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(cycle).toHaveBeenCalledTimes(2);

    loop.backOff(1000);
    loop.succeeded();
    loop.refreshSoon(50);
    await vi.advanceTimersByTimeAsync(50);
    expect(cycle).toHaveBeenCalledTimes(3);
  });

  it("plans nothing on a resume while a request is under way", async () => {
    const answers: (() => void)[] = [];
    const cycle = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          answers.push(resolve);
        }),
    );
    const { loop } = setup({ cycle });
    loop.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(loop.refreshSoon(50)).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(cycle).toHaveBeenCalledTimes(1);

    answers[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(loop.refreshSoon(50)).toBe(true);
    await vi.advanceTimersByTimeAsync(50);
    expect(cycle).toHaveBeenCalledTimes(2);
  });

  it("goes on in a new loop with the failures and the time that is left", async () => {
    const first = setup();
    first.loop.noteFailure(new SourceApiError("Test request", "network", 0));
    first.loop.countFailure();
    first.loop.backOff(1000);
    first.loop.stop();
    await vi.advanceTimersByTimeAsync(300);

    const second = setup();
    second.loop.resume(first.loop.snapshot());
    expect(second.loop).toMatchObject({ failures: 1, kindFailures: 1, lastErrorKind: "network" });
    await vi.advanceTimersByTimeAsync(699);
    expect(second.cycle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(second.cycle).toHaveBeenCalledTimes(1);
    expect(first.cycle).not.toHaveBeenCalled();
  });

  it("starts without failures and with nothing planned", () => {
    expect(setup().loop.snapshot()).toEqual({
      failures: 0,
      kindFailures: 0,
      lastErrorKind: null,
      nextAllowedAt: Number.NEGATIVE_INFINITY,
      backoffMs: 0,
      nextPollAt: 1_000_000,
      pollDelayMs: 0,
    });
  });
});

describe("PollLoop failures", () => {
  it("counts a kind separately from the total", () => {
    const { loop } = setup();
    const server = new SourceApiError("Test request", "server", 503);
    expect(loop.noteFailure(server)).toEqual({ kind: "server", report: "server 503" });
    loop.countFailure();
    expect(loop.noteFailure(server)).toEqual({ kind: "server", report: "server 503" });
    loop.countFailure();
    expect(loop).toMatchObject({ failures: 2, kindFailures: 2 });

    const network = new SourceApiError("Test request", "network", 0);
    expect(loop.noteFailure(network)).toEqual({ kind: "network", report: "network" });
    loop.countFailure();
    expect(loop).toMatchObject({ failures: 3, kindFailures: 1, lastErrorKind: "network" });

    loop.succeeded();
    expect(loop).toMatchObject({ failures: 0, kindFailures: 0, lastErrorKind: null });
    expect(loop.noteFailure(network).report).toBe("network");
  });

  it("describes an unexpected error with masked paths and a limited length", () => {
    const report = setup().loop.noteFailure(new TypeError("cannot open C:\\Users\\someone\\key.bin")).report;
    expect(report).toMatch(/^internal: TypeError: cannot open /);
    expect(report).not.toContain("someone");
    expect(setup().loop.noteFailure(new Error("x".repeat(500))).report).toHaveLength(
      "internal: ".length + 200,
    );
  });

  it("leaves out the text of an unexpected error when it could hold a secret", () => {
    const { loop } = setup({ internalErrors: "name" });
    expect(loop.noteFailure(new TypeError("https://example.com/?key=abc"))).toEqual({
      kind: "internal",
      report: "internal: TypeError",
    });
  });

  it("adds the cause code of the request", () => {
    const refused = new SourceApiError("Test request", "network", 0, "ECONNREFUSED");
    expect(setup().loop.noteFailure(refused).report).toBe("network ECONNREFUSED");
  });

  it("names only the type of a thrown value that is no error", () => {
    expect(setup().loop.noteFailure("https://example.com").report).toBe("internal: string");
  });
});

describe("PollLoop with a cycle that throws", () => {
  const rejections: unknown[] = [];
  const keep = (reason: unknown) => void rejections.push(reason);
  beforeEach(() => {
    rejections.length = 0;
    process.on("unhandledRejection", keep);
  });
  afterEach(() => {
    process.off("unhandledRejection", keep);
  });

  it("tries again later and passes the error on", async () => {
    const bug = new Error("bug");
    const cycle = vi.fn(() => Promise.reject(bug));
    const { loop } = setup({ cycle });
    loop.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    await new Promise((resolve) => process.nextTick(resolve));
    await vi.advanceTimersByTimeAsync(BROKEN_CYCLE_RETRY_MS - 1);
    expect(cycle).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(cycle).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    await vi.waitFor(() => expect(rejections).toEqual([bug, bug]));
  });

  it("plans nothing when it was stopped meanwhile, and keeps a plan there is", async () => {
    const stopping = vi.fn(() => {
      stopped.loop.stop();
      return Promise.reject(new Error("bug"));
    });
    const stopped = setup({ cycle: stopping });
    stopped.loop.schedule(0);
    const planning = vi.fn(() => {
      planned.loop.schedule(100);
      return Promise.reject(new Error("bug"));
    });
    const planned = setup({ cycle: planning });
    planned.loop.schedule(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(planning).toHaveBeenCalledTimes(2);
    planned.loop.stop();
    await vi.advanceTimersByTimeAsync(2 * BROKEN_CYCLE_RETRY_MS);
    expect(stopping).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    await vi.waitFor(() => expect(rejections).toHaveLength(3));
  });
});
