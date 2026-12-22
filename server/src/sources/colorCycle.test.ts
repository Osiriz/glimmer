import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLOR_CYCLE_COMPLEMENT, COLOR_CYCLE_STEP_MS } from "../../../src/shared/appearance/colorCycle";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { startColorCycle, withShownColors } from "./colorCycle";

const START = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("withShownColors", () => {
  const own: AppSettings = { ...DEFAULT_SETTINGS, appHuePrimary: 10, appHueSecondary: 99 };

  it("hands the settings back as they are while the cycle is off", () => {
    expect(withShownColors(own, START)).toBe(own);
  });

  it("puts the colours of the moment into a copy while the cycle is on", () => {
    const cycling = { ...own, appColorCycleSince: START - 5 * COLOR_CYCLE_STEP_MS };
    const shown = withShownColors(cycling, START);
    expect(shown.appHuePrimary).toBe(15);
    expect(shown.appHueSecondary).toBe(15 + COLOR_CYCLE_COMPLEMENT);
    expect(shown).toEqual({ ...cycling, appHuePrimary: 15, appHueSecondary: 15 + COLOR_CYCLE_COMPLEMENT });
    // The settings as saved are not touched.
    expect(cycling.appHuePrimary).toBe(10);
    expect(cycling.appHueSecondary).toBe(99);
  });
});

/**
 * A cycle over fakes.
 * @param since when the cycle started, null for off
 * @returns the running cycle and its fakes
 */
function setup(since: number | null = START) {
  const restyle = vi.fn();
  const running = startColorCycle({
    settings: () => ({ ...DEFAULT_SETTINGS, appColorCycleSince: since }),
    restyle,
    now: () => Date.now(),
  });
  return { running, restyle };
}

describe("startColorCycle", () => {
  it("arms nothing while it is off", () => {
    const { restyle } = setup(null);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10 * COLOR_CYCLE_STEP_MS);
    expect(restyle).not.toHaveBeenCalled();
  });

  it("recolours the source when each step begins, and not before", () => {
    const { restyle } = setup();
    vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS);
    expect(restyle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(restyle).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS);
    expect(restyle).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(8 * COLOR_CYCLE_STEP_MS);
    expect(restyle).toHaveBeenCalledTimes(10);
  });

  it("keeps one timer, never a pile of them", () => {
    setup();
    vi.advanceTimersByTime(5 * COLOR_CYCLE_STEP_MS);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("stops for good", () => {
    const { running, restyle } = setup();
    vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS + 1);
    running.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10 * COLOR_CYCLE_STEP_MS);
    expect(restyle).toHaveBeenCalledTimes(1);
  });

  it("can be stopped when it never ran", () => {
    const { running } = setup(null);
    expect(() => running.stop()).not.toThrow();
  });

  it("goes on after a step whose recolouring failed", () => {
    const { restyle } = setup();
    restyle.mockImplementationOnce(() => {
      throw new Error("boom");
    });
    expect(() => vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS + 1)).toThrow("boom");
    vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS);
    expect(restyle).toHaveBeenCalledTimes(2);
  });

  it("keeps the start it was started with, so the caller starts it again when the start changes", () => {
    const settings = { current: START };
    const restyle = vi.fn();
    startColorCycle({
      settings: () => ({ ...DEFAULT_SETTINGS, appColorCycleSince: settings.current }),
      restyle,
      now: () => Date.now(),
    });
    settings.current = START + 500;
    vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS + 1);
    expect(restyle).toHaveBeenCalledTimes(1);
  });
});
