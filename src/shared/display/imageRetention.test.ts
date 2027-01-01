import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RETENTION_DURATION_MS, RETENTION_TICK_MS, RetentionRun } from "./imageRetention";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** @returns a run over fakes */
function setup() {
  const panel = {
    busy: vi.fn(() => false),
    fill: vi.fn<(white: boolean) => void>(),
    onFinished: vi.fn(),
    onTick: vi.fn(),
  };
  return { ...panel, run: new RetentionRun(panel) };
}

describe("RetentionRun", () => {
  it("fills the panel with white and black in turn, white at once", () => {
    const { run, fill, onTick } = setup();
    expect(fill).not.toHaveBeenCalled();
    run.start();
    expect(run.remainingMs).toBe(RETENTION_DURATION_MS);
    vi.advanceTimersByTime(2 * RETENTION_TICK_MS);
    expect(fill.mock.calls).toEqual([[true], [false], [true]]);
    expect(onTick).toHaveBeenCalledTimes(3);
  });

  it("starts with white again after a run that was ended early", () => {
    const { run, fill } = setup();
    run.start();
    run.stop();
    fill.mockClear();
    run.start();
    expect(fill.mock.calls).toEqual([[true]]);
    expect(run.remainingMs).toBe(RETENTION_DURATION_MS);
  });

  it("skips no picture while the panel is busy", () => {
    const { run, busy, fill } = setup();
    run.start();
    busy.mockReturnValue(true);
    vi.advanceTimersByTime(3 * RETENTION_TICK_MS);
    busy.mockReturnValue(false);
    vi.advanceTimersByTime(RETENTION_TICK_MS);
    expect(fill.mock.calls).toEqual([[true], [false]]);
  });

  it("finishes once after a minute, without another picture", () => {
    const { run, fill, onFinished } = setup();
    run.start();
    vi.advanceTimersByTime(RETENTION_DURATION_MS - RETENTION_TICK_MS);
    expect(onFinished).not.toHaveBeenCalled();
    const sent = fill.mock.calls.length;
    vi.advanceTimersByTime(RETENTION_DURATION_MS);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(fill).toHaveBeenCalledTimes(sent);
    expect(run.remainingMs).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends nothing more when it is stopped, also from within a tick", () => {
    const { run, fill, onFinished, onTick } = setup();
    run.stop();
    onTick.mockImplementationOnce(() => run.stop());
    run.start();
    expect(fill).not.toHaveBeenCalled();
    run.start();
    run.stop();
    vi.advanceTimersByTime(2 * RETENTION_DURATION_MS);
    expect(fill).toHaveBeenCalledTimes(1);
    expect(onFinished).not.toHaveBeenCalled();
  });
});

describe("RetentionRun without a tick listener", () => {
  it("fills the panel all the same", () => {
    const { busy, fill, onFinished } = setup();
    new RetentionRun({ busy, fill, onFinished }).start();
    expect(fill).toHaveBeenCalledWith(true);
  });
});
