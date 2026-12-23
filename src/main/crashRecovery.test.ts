import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachCrashRecovery } from "./crashRecovery";
import type { RecoverableContents } from "./crashRecovery";

type Listener = (event: unknown, details: { reason: string; exitCode?: number }) => void;

function fakeContents(): {
  contents: RecoverableContents;
  fire: (reason: string, exitCode?: number) => void;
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
  return {
    contents,
    fire: (reason, exitCode) => listener?.({}, { reason, ...(exitCode === undefined ? {} : { exitCode }) }),
    reload,
    state,
  };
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

  it("waits longer each time the view keeps crashing, up to 30 s, and never gives up", () => {
    const f = fakeContents();
    attachCrashRecovery(f.contents, { label: "View", log: () => undefined });
    for (const delay of [500, 1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
      f.reload.mockClear();
      f.fire("crashed");
      vi.advanceTimersByTime(delay - 1);
      expect(f.reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(f.reload).toHaveBeenCalledOnce();
    }
  });

  it("starts again at the short delay after a minute without a crash", () => {
    const f = fakeContents();
    const log = vi.fn();
    attachCrashRecovery(f.contents, { label: "View", log });
    f.fire("crashed");
    f.fire("crashed");
    vi.advanceTimersByTime(60_000);
    f.reload.mockClear();
    log.mockClear();
    f.fire("crashed");
    vi.advanceTimersByTime(500);
    expect(f.reload).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
  });

  it("does not take an old crash for a series when the system clock was set back", () => {
    const f = fakeContents();
    attachCrashRecovery(f.contents, { label: "View", log: () => undefined });
    f.fire("crashed");
    vi.advanceTimersByTime(60_000);
    vi.setSystemTime(Date.now() - 60 * 60_000);
    f.reload.mockClear();
    f.fire("crashed");
    vi.advanceTimersByTime(500);
    expect(f.reload).toHaveBeenCalledOnce();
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

  it("logs the first crash of a series and once that it goes on, with view, reason and exit code", () => {
    const f = fakeContents();
    const log = vi.fn();
    attachCrashRecovery(f.contents, { label: "Probe view", log });
    for (let i = 0; i < 5; i++) f.fire("oom", 139);
    expect(log).toHaveBeenCalledTimes(2);
    for (const [message] of log.mock.calls) {
      for (const part of ["Probe view", "oom", "139"]) expect(message).toContain(part);
    }
  });
});
