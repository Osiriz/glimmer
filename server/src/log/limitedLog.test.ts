import { describe, expect, it, vi } from "vitest";
import { LIMITED_LOG_MS, limitedLog } from "./limitedLog";

describe("limitedLog", () => {
  it("writes each kind once per hour", () => {
    let now = 1000;
    const write = vi.fn();
    const log = limitedLog(write, () => now);
    log("a", "first");
    log("a", "again");
    log("b", "other");
    expect(write.mock.calls).toEqual([["first"], ["other"]]);
    expect(LIMITED_LOG_MS).toBe(3_600_000);
    now += LIMITED_LOG_MS - 1;
    log("a", "too early");
    expect(write).toHaveBeenCalledTimes(2);
    now += 1;
    log("a", "later");
    expect(write).toHaveBeenLastCalledWith("later");
  });

  it("remembers a bounded number of kinds", () => {
    const write = vi.fn();
    const log = limitedLog(write);
    for (let kind = 0; kind < 101; kind++) log(String(kind), "x");
    log("100", "still silent");
    expect(write).toHaveBeenCalledTimes(101);
    log("0", "forgotten");
    expect(write).toHaveBeenCalledTimes(102);
  });
});
