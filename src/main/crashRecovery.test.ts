import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { digitGroups } from "../testUtils";
import { attachCrashRecovery } from "./crashRecovery";
import type { RecoverableContents } from "./crashRecovery";

type Listener = (event: unknown, details: { reason: string }) => void;

function fakeContents(): {
  contents: RecoverableContents;
  fire: (reason: string) => void;
  reload: ReturnType<typeof vi.fn>;
  state: { destroyed: boolean; crashed: boolean };
} {
  let listener: Listener | null = null;
  const reload = vi.fn();
  const state = { destroyed: false, crashed: true };
  const contents: RecoverableContents = {
    on: (_event, l) => {
      listener = l;
    },
    isDestroyed: () => state.destroyed,
    isCrashed: () => state.crashed,
    reload,
  };
  return { contents, fire: (reason) => listener?.({}, { reason }), reload, state };
}

describe("attachCrashRecovery", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reloads a crashed view after the delay and reports it", () => {
    const f = fakeContents();
    const log = vi.fn();
    const onGone = vi.fn();
    attachCrashRecovery(f.contents, { label: "View", log, onGone });
    f.fire("crashed");
    expect(onGone).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
    expect(f.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(f.reload).toHaveBeenCalledOnce();
  });

  it("ignores a clean exit", () => {
    const f = fakeContents();
    const log = vi.fn();
    attachCrashRecovery(f.contents, { label: "View", log });
    f.fire("clean-exit");
    vi.advanceTimersByTime(1000);
    expect(log).not.toHaveBeenCalled();
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("does not reload a view that was destroyed meanwhile", () => {
    const f = fakeContents();
    attachCrashRecovery(f.contents, { label: "View", log: () => undefined });
    f.fire("oom");
    f.state.destroyed = true;
    vi.advanceTimersByTime(500);
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("does not reload a view that already recovered", () => {
    const f = fakeContents();
    attachCrashRecovery(f.contents, { label: "View", log: () => undefined });
    f.fire("killed");
    f.state.crashed = false;
    vi.advanceTimersByTime(500);
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("stops a crash loop: a second loss inside the interval is not reloaded", () => {
    let clock = 100_000;
    const f = fakeContents();
    const log = vi.fn();
    attachCrashRecovery(f.contents, { label: "View", log, now: () => clock });
    f.fire("crashed");
    vi.advanceTimersByTime(500);
    expect(f.reload).toHaveBeenCalledOnce();

    clock += 1000;
    f.fire("crashed");
    vi.advanceTimersByTime(500);
    expect(f.reload).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledTimes(2);

    clock += 10_000;
    f.fire("crashed");
    vi.advanceTimersByTime(500);
    expect(f.reload).toHaveBeenCalledTimes(2);
  });
});

describe("attachCrashRecovery timing and messages", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("listens for the render process being gone", () => {
    const events: string[] = [];
    const contents: RecoverableContents = {
      on: (event) => {
        events.push(event);
      },
      isDestroyed: () => false,
      isCrashed: () => true,
      reload: vi.fn(),
    };
    attachCrashRecovery(contents, { label: "View", log: () => undefined });
    expect(events).toEqual(["render-process-gone"]);
  });

  it("waits half a second by default and the configured time when one is given", () => {
    const slow = fakeContents();
    attachCrashRecovery(slow.contents, { label: "View", log: () => undefined });
    slow.fire("crashed");
    vi.advanceTimersByTime(499);
    expect(slow.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(slow.reload).toHaveBeenCalledOnce();

    const quick = fakeContents();
    attachCrashRecovery(quick.contents, { label: "View", log: () => undefined, delayMs: 100 });
    quick.fire("crashed");
    vi.advanceTimersByTime(100);
    expect(quick.reload).toHaveBeenCalledOnce();
  });

  it("reloads again when the next loss comes exactly one interval later", () => {
    let clock = 100_000;
    const f = fakeContents();
    attachCrashRecovery(f.contents, { label: "View", log: () => undefined, now: () => clock });
    f.fire("crashed");
    vi.advanceTimersByTime(500);
    clock += 5000;
    f.fire("crashed");
    vi.advanceTimersByTime(500);
    expect(f.reload).toHaveBeenCalledTimes(2);
  });

  it("names the view and the reason in both log lines, and the interval in seconds in the second", () => {
    let clock = 100_000;
    const f = fakeContents();
    const log = vi.fn();
    attachCrashRecovery(f.contents, { label: "Probe view", log, now: () => clock });
    f.fire("oom");
    clock += 1000;
    f.fire("oom");
    const [first, second] = log.mock.calls.map((call) => String(call[0]));
    for (const message of [first, second]) {
      expect(message).toContain("Probe view");
      expect(message).toContain("oom");
    }
    expect(digitGroups(second!)).toEqual(["5"]);
  });
});
