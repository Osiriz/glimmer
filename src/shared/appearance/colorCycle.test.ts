import { describe, expect, it } from "vitest";
import {
  COLOR_CYCLE_COMPLEMENT,
  COLOR_CYCLE_STEP_MS,
  cycleStyle,
  msToNextStep,
  shownAppStyle,
} from "./colorCycle";
import { HUE_STEPS } from "./hue";

const START = 1_800_000_000_000;

describe("cycleStyle", () => {
  it("starts at the own primary colour with its complementary colour", () => {
    expect(cycleStyle(78, START, START)).toEqual({ primary: 78, secondary: 78 + COLOR_CYCLE_COMPLEMENT });
  });

  it("moves one step for every full second", () => {
    expect(cycleStyle(78, START, START + COLOR_CYCLE_STEP_MS - 1).primary).toBe(78);
    expect(cycleStyle(78, START, START + COLOR_CYCLE_STEP_MS).primary).toBe(79);
    expect(cycleStyle(78, START, START + 10 * COLOR_CYCLE_STEP_MS + 999).primary).toBe(88);
  });

  it("passes through all colours in 256 seconds and starts over", () => {
    const seen = new Set<number>();
    for (let second = 0; second < HUE_STEPS; second++) {
      seen.add(cycleStyle(200, START, START + second * COLOR_CYCLE_STEP_MS).primary);
    }
    expect(seen.size).toBe(HUE_STEPS);
    expect(cycleStyle(200, START, START + HUE_STEPS * COLOR_CYCLE_STEP_MS).primary).toBe(200);
  });

  it("wraps around at the end of the colour wheel", () => {
    expect(cycleStyle(255, START, START + COLOR_CYCLE_STEP_MS).primary).toBe(0);
  });

  it("keeps the secondary colour half a turn from the primary one, also when it wraps", () => {
    for (const second of [0, 1, 127, 128, 129, 255, 256, 1000]) {
      const style = cycleStyle(70, START, START + second * COLOR_CYCLE_STEP_MS);
      expect((style.secondary - style.primary + HUE_STEPS) % HUE_STEPS).toBe(COLOR_CYCLE_COMPLEMENT);
      expect(style.secondary).toBeGreaterThanOrEqual(0);
      expect(style.secondary).toBeLessThan(HUE_STEPS);
    }
  });

  it("treats a start in the future as now (a clock that was set back)", () => {
    expect(cycleStyle(40, START + 60_000, START)).toEqual(cycleStyle(40, START, START));
  });
});

describe("msToNextStep", () => {
  it("waits until just after the next step begins", () => {
    expect(msToNextStep(START, START)).toBe(COLOR_CYCLE_STEP_MS + 1);
    expect(msToNextStep(START, START + 250)).toBe(COLOR_CYCLE_STEP_MS - 250 + 1);
    expect(msToNextStep(START, START + 3 * COLOR_CYCLE_STEP_MS + 999)).toBe(2);
  });

  it("is always long enough for the next step to have begun", () => {
    for (const offset of [0, 1, 499, 998, 999, 1000, 1001, 12_345]) {
      const now = START + offset;
      const later = now + msToNextStep(START, now);
      expect(cycleStyle(10, START, later).primary).not.toBe(cycleStyle(10, START, now).primary);
    }
  });

  it("stays within one step for a start in the future", () => {
    expect(msToNextStep(START + 60_000, START)).toBe(COLOR_CYCLE_STEP_MS + 1);
  });
});

describe("shownAppStyle", () => {
  const own = { primary: 12, secondary: 34 };

  it("shows the own colours while the cycle is off", () => {
    expect(shownAppStyle(own, null, START)).toBe(own);
  });

  it("shows the cycle's colours while it is on, whatever the own secondary colour is", () => {
    expect(shownAppStyle(own, START, START + 5 * COLOR_CYCLE_STEP_MS)).toEqual({
      primary: 17,
      secondary: 17 + COLOR_CYCLE_COMPLEMENT,
    });
  });
});

describe("msToNextStep after a part of a step", () => {
  it("counts from the start of the cycle, not from 1970", () => {
    expect(msToNextStep(1000, 1500)).toBe(COLOR_CYCLE_STEP_MS - 500 + 1);
  });
});
