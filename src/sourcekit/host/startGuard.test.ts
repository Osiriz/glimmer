import { describe, expect, it } from "vitest";
import { StartGuard } from "./startGuard";

describe("StartGuard", () => {
  it("does not flag a start as aborted without a stop", () => {
    const ticket = new StartGuard().begin();
    expect(ticket.aborted()).toBe(false);
    expect(ticket.isLatest()).toBe(true);
  });

  it("aborts every start that began before a stop", () => {
    const guard = new StartGuard();
    const first = guard.begin();
    const second = guard.begin();
    guard.cancel();
    expect(first.aborted()).toBe(true);
    expect(second.aborted()).toBe(true);
  });

  it("does not abort a start that began after the stop", () => {
    const guard = new StartGuard();
    const old = guard.begin();
    guard.cancel();
    const fresh = guard.begin();
    expect(old.aborted()).toBe(true);
    expect(old.isLatest()).toBe(false);
    expect(fresh.aborted()).toBe(false);
    expect(fresh.isLatest()).toBe(true);
  });
});
