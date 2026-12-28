import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCKED_RETRY_MS, retryLocked } from "./lockedFile";

const failure = (code: string): Error => Object.assign(new Error(code), { code });
const TOTAL_MS = LOCKED_RETRY_MS.reduce((sum, wait) => sum + wait, 0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("retryLocked", () => {
  it("answers at once when nothing holds the file", async () => {
    expect(await retryLocked(() => Promise.resolve(5))).toBe(5);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["EBUSY", "EPERM", "EACCES"])("tries again after a moment for %s", async (code) => {
    const run = vi.fn(() => Promise.resolve("read")).mockRejectedValueOnce(failure(code));
    const result = retryLocked(run);
    await vi.advanceTimersByTimeAsync(LOCKED_RETRY_MS[0]);
    expect(await result).toBe("read");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("gives up in less than a second, with the last failure", async () => {
    const run = vi.fn(() => Promise.reject(failure("EBUSY")));
    const result = expect(retryLocked(run)).rejects.toThrow("EBUSY");
    expect(TOTAL_MS).toBeLessThan(1000);
    await vi.advanceTimersByTimeAsync(TOTAL_MS);
    await result;
    expect(run).toHaveBeenCalledTimes(LOCKED_RETRY_MS.length + 1);
  });

  it("does not try again for any other failure", async () => {
    const run = vi.fn(() => Promise.reject(failure("ENOSPC")));
    await expect(retryLocked(run)).rejects.toThrow("ENOSPC");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
