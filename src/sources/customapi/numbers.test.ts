import { describe, expect, it } from "vitest";
import type { Alert, NumberFormat } from "./model";
import {
  axisOf,
  chartScale,
  durationText,
  figureOf,
  filledFrom,
  isPercent,
  levelOf,
  scaled,
} from "./numbers";

const plain = (unit = "", factor = 1, decimals: number | null = null): NumberFormat => ({
  type: "plain",
  unit,
  factor,
  decimals,
});
const BYTES: NumberFormat = { type: "bytes", unit: "B", perSecond: false };
const RATE: NumberFormat = { type: "bytes", unit: "B", perSecond: true };
const SECONDS: NumberFormat = { type: "duration", unit: "s" };

describe("scaled", () => {
  it("applies the factor and turns a duration into seconds, and leaves data in its unit", () => {
    expect(scaled(2840, plain("kW", 0.001))).toBeCloseTo(2.84);
    expect(scaled(1500, { type: "duration", unit: "ms" })).toBe(1.5);
    expect(scaled(2, { type: "duration", unit: "h" })).toBe(7200);
    expect(scaled(2048, BYTES)).toBe(2048);
    expect(scaled(1.5, { ...BYTES, unit: "KB" })).toBe(1.5);
    expect(scaled(2, { ...RATE, unit: "MB" })).toBe(2);
  });
});

describe("figureOf", () => {
  it.each<[number | null, NumberFormat, string, string]>([
    [2.844, plain("kW"), "2.84", "kW"],
    [230.44, plain("V"), "230.4", "V"],
    [11_420.6, plain(), "11,421", ""],
    [5, plain("", 1, 2), "5.00", ""],
    // Where the way of writing changes.
    [99.994, plain(), "99.99", ""],
    [100.04, plain(), "100", ""],
    [999.94, plain(), "999.9", ""],
    [1000.4, plain(), "1,000", ""],
    [9_999_999, plain(), "9,999,999", ""],
    [10_000_000, plain(), "10M", ""],
    [1e15, plain(), "1.00e+15", ""],
    [-1234.5678, plain("", 1, 1), "-1,234.6", ""],
    [1023, BYTES, "1,023", "B"],
    [1023.5, BYTES, "1.0", "KB"],
    [99.9 * 1024, BYTES, "99.9", "KB"],
    [100 * 1024, BYTES, "100", "KB"],
    [-2048, BYTES, "-2.0", "KB"],
    [-0.001, plain(), "0", ""],
    [12_345_678, plain(), "12.3M", ""],
    [1.5e18, plain(), "1.50e+18", ""],
    [null, plain("kW"), "—", ""],
    [512, BYTES, "512", "B"],
    [12.4, RATE, "12", "B/s"],
    [1536, BYTES, "1.5", "KB"],
    [1_048_200, BYTES, "1.0", "MB"],
    [150 * 1024 ** 2, RATE, "150", "MB/s"],
    [5e18, BYTES, "4,441", "PB"],
    [0.5, { ...BYTES, unit: "KB" }, "512", "B"],
    [1536, { ...BYTES, unit: "KB" }, "1.5", "MB"],
    [2048, { ...RATE, unit: "MB" }, "2.0", "GB/s"],
    [1536, { ...BYTES, unit: "GB" }, "1.5", "TB"],
    [90, SECONDS, "1 min", ""],
  ])("writes %j", (value, format, text, unit) => {
    expect(figureOf(value, format)).toEqual({ text, unit });
  });
});

describe("durationText", () => {
  it.each([
    [0.25, "0.25 s"],
    [9.99, "9.99 s"],
    [10.9, "10 s"],
    [45.9, "45 s"],
    [59.9, "59 s"],
    [60, "1 min"],
    [3599, "59 min"],
    [86_399, "23 h 59 min"],
    [86_400, "1 d"],
    [0, "0 s"],
    [720, "12 min"],
    [3600, "1 h"],
    [11_520, "3 h 12 min"],
    [172_800, "2 d"],
    [442_800, "5 d 3 h"],
    [-720, "-12 min"],
  ])("writes %j as %s", (seconds, text) => {
    expect(durationText(seconds)).toBe(text);
  });
});

describe("levelOf", () => {
  const disk: Alert = { when: "above", warn: 80, critical: 90 };
  const battery: Alert = { when: "below", warn: 30, critical: 15 };

  it("reaches a limit from below or from above", () => {
    expect([79, 80, 90].map((value) => levelOf(value, disk))).toEqual(["normal", "warn", "critical"]);
    expect([31, 30, 15].map((value) => levelOf(value, battery))).toEqual(["normal", "warn", "critical"]);
  });

  it("is normal without a value or a limit", () => {
    expect(levelOf(null, battery)).toBe("normal");
    expect(levelOf(5, { when: "above", warn: null, critical: null })).toBe("normal");
  });
});

const axis = (values: number[], format = plain(), min: number | null = null, max: number | null = null) =>
  axisOf(values, format, min, max);

describe("axisOf", () => {
  it("writes the ends of a huge axis in short", () => {
    const { labels } = axisOf(
      [1e300, -1e299],
      { type: "plain", unit: "", factor: 1, decimals: null },
      null,
      null,
    );
    for (const label of labels) expect(label.length).toBeLessThanOrEqual(9);
  });

  it.each<[number[], [string, string, string]]>([
    [[], ["1", "0.5", "0"]],
    [[0], ["0.2", "0.1", "0"]],
    [
      [5, 5],
      ["6", "5.5", "5"],
    ],
    [
      [20.1, 20.9],
      ["21", "20.5", "20"],
    ],
    // Up to 60 % of the highest value the lowest one is far enough away from zero to start there.
    [
      [59, 100],
      ["100", "50", "0"],
    ],
    [
      [60, 100],
      ["100", "80", "60"],
    ],
    [
      [-3, 4],
      ["5", "0", "-5"],
    ],
  ])("divides %j", (values, labels) => {
    expect(axis(values).labels).toEqual(labels);
  });

  it.each<[NumberFormat, number, [string, string, string]]>([
    [SECONDS, 118, ["118s", "59s", "0"]],
    [SECONDS, 120, ["2m", "1m", "0"]],
    [SECONDS, 7000, ["116.7m", "58.33m", "0"]],
    [SECONDS, 7200, ["2h", "1h", "0"]],
    [SECONDS, 172_000, ["47.78h", "23.89h", "0"]],
    [SECONDS, 172_800, ["2d", "1d", "0"]],
    [plain(), 9998, ["9,998", "4,999", "0"]],
    [plain(), 10_000, ["10K", "5K", "0"]],
    [plain(), 1e6, ["1M", "0.5M", "0"]],
    [plain(), 1e9, ["1G", "0.5G", "0"]],
    [plain(), 1e15, ["1.0e+15", "500,000G", "0"]],
    [BYTES, 1000, ["1,000", "500", "0"]],
    [BYTES, 2048, ["2K", "1K", "0"]],
    [{ ...BYTES, unit: "KB" }, 0.5, ["512", "256", "0"]],
    [{ ...BYTES, unit: "MB" }, 500, ["500M", "250M", "0"]],
    [{ ...RATE, unit: "MB" }, 2048, ["2G", "1G", "0"]],
  ])("writes the unit once it is worth it (%#)", (format, max, labels) => {
    expect(axis([1], format, 0, max).labels).toEqual(labels);
  });

  it("starts at zero with round labels", () => {
    expect(axis([600, 2900])).toMatchObject({ bottom: 0, top: 4000, labels: ["4,000", "2,000", "0"] });
  });

  it("starts near values that stay far above zero", () => {
    const { bottom, top } = axis([20.1, 20.9]);
    expect(bottom).toBeGreaterThan(19);
    expect(top).toBeLessThan(22);
  });

  it("takes a single end below zero and leaves room for the values", () => {
    const fromBelow = axis([-10, 5], plain(), -20);
    expect(fromBelow.bottom).toBeLessThanOrEqual(-20);
    expect(fromBelow.top).toBeGreaterThanOrEqual(5);
    const upTo = axis([-10, -3], plain(), null, -1);
    expect(upTo.bottom).toBeLessThanOrEqual(-10);
    expect(upTo.top).toBeGreaterThanOrEqual(-1);
  });

  it("gives a flat line and no values an axis", () => {
    for (const values of [[], [0], [5, 5], [-3, -3]]) {
      const { bottom, top } = axis(values);
      expect(top).toBeGreaterThan(bottom);
      for (const value of values) {
        expect(value).toBeGreaterThanOrEqual(bottom);
        expect(value).toBeLessThanOrEqual(top);
      }
    }
  });

  it("keeps the ends the user set", () => {
    expect(axis([20], plain(), 10, 30)).toMatchObject({ bottom: 10, top: 30, labels: ["30", "20", "10"] });
    expect(axis([60, 70], plain(), 0).bottom).toBe(0);
    expect(axis([10], plain(), null, 90).top).toBeGreaterThanOrEqual(90);
  });

  it("does not trust ends in the wrong order", () => {
    expect(axis([20], plain(), 50, 40)).toMatchObject({ bottom: 20, top: 40 });
    const { bottom, top } = axis([20], plain(), 10, 10);
    expect(top).toBeGreaterThan(bottom);
  });

  it("has round labels in the unit of the end that is further from zero", () => {
    expect(axis([-3 * 3600, 60], SECONDS).labels).toEqual(["5h", "0", "-5h"]);
  });

  it("holds every value, whatever its size", () => {
    for (const low of [-7e6, -31, 0, 0.0004, 19.7, 997, 1e6]) {
      for (const span of [0.0003, 0.7, 13, 999, 4.2e7]) {
        const { bottom, top } = axis([low, low + span]);
        expect(bottom).toBeLessThanOrEqual(low + span * 1e-6);
        expect(top).toBeGreaterThanOrEqual(low + span - span * 1e-6);
      }
    }
  });

  it("writes the labels in short", () => {
    expect(axis([25_000]).labels[0]).toMatch(/K$/);
    expect(axis([2.5e7]).labels[0]).toMatch(/M$/);
    expect(axis([2.5e10]).labels[0]).toMatch(/G$/);
    expect(axis([500], BYTES).labels[0]).toMatch(/^\d+$/);
    expect(axis([48e6], RATE).labels[0]).toMatch(/M$/);
    expect(axis([30], SECONDS).labels[0]).toMatch(/s$/);
    expect(axis([1800], SECONDS).labels[0]).toMatch(/m$/);
    expect(axis([36_000], SECONDS).labels[0]).toMatch(/h$/);
    expect(axis([864_000], SECONDS).labels[0]).toMatch(/d$/);
  });
});

const typedAxis = (values: number[], min: number | null, max: number | null) =>
  axisOf(values, plain(), min, max);

describe("axisOf with one typed end", () => {
  it("ends exactly there and picks a round number for the other end", () => {
    expect(typedAxis([50, 70], 45, null)).toMatchObject({
      bottom: 45,
      top: 80,
      labels: ["80", "62.5", "45"],
    });
    expect(typedAxis([60, 70], null, 87)).toMatchObject({ bottom: 60, top: 87 });
    expect(typedAxis([10, 20], null, 45)).toMatchObject({ bottom: 0, top: 45, labels: ["45", "22.5", "0"] });
  });

  it("starts below a typed top at 0 only when the values are not far above it or below", () => {
    expect(typedAxis([], null, 100).bottom).toBe(0);
    expect(typedAxis([55], null, 100).bottom).toBe(0);
    expect(typedAxis([60], null, 100).bottom).toBe(60);
    expect(typedAxis([65], null, 100).bottom).toBeGreaterThan(0);
    expect(typedAxis([-5, 50], null, 100).bottom).toBeLessThanOrEqual(-5);
  });

  it("has round ends in the unit of its labels, whichever end is the larger one", () => {
    expect(axisOf([3 * 3600], SECONDS, 0, null).top).toBe(4 * 3600);
    expect(axisOf([-3 * 3600], SECONDS, null, -60).bottom).toBe(-4 * 3600);
    expect(typedAxis([31_000], 10_000, null).top).toBe(40_000);
  });

  it("leaves values beyond the typed end outside of the axis", () => {
    expect(typedAxis([10, 70], 45, null).bottom).toBe(45);
    expect(typedAxis([10, 70], null, 45).top).toBe(45);
  });

  it.each<[number[], number | null, number | null]>([
    [[1, 2], 45, null],
    [[45], 45, null],
    [[50, 60], null, 45],
    [[45], null, 45],
    [[], 0, null],
    [[], 45, null],
    [[], null, 0],
    [[], null, -5],
    [[1], -3, null],
    [[1e17 + 16], 1e17, null],
    [[1e17], null, 1e17 + 16],
    [[0.0000001], null, 0],
  ])("is upright with %j from %s to %s", (values, min, max) => {
    const { bottom, top, labels } = typedAxis(values, min, max);
    expect(top).toBeGreaterThan(bottom);
    if (min !== null) expect(bottom).toBe(min);
    if (max !== null) expect(top).toBe(max);
    expect(labels.join(" ")).not.toMatch(/NaN|∞/);
  });
});

describe("the axis of bars", () => {
  const open = { min: null, max: null };

  it("starts at 0 unless a number or the top is not above it", () => {
    expect(filledFrom([0, 5], open)).toBe(0);
    expect(filledFrom([1], { min: null, max: 100 })).toBe(0);
    expect(filledFrom([-1], open)).toBeNull();
    expect(filledFrom([1], { min: null, max: 0 })).toBeNull();
    expect(filledFrom([-1], { min: 3, max: null })).toBe(3);
  });

  it("knows that only a plain number has the unit %", () => {
    expect(isPercent({ type: "bytes", unit: "B", perSecond: false })).toBe(false);
    expect(isPercent({ type: "plain", unit: " % ", factor: 1, decimals: null })).toBe(true);
  });
});

const unitOnly = (unit: string): NumberFormat => ({ type: "plain", unit, factor: 1, decimals: null });

/**
 * The columns of a list.
 * @param numbers their numbers
 * @param unit the unit
 * @param min the lower end the user set
 * @returns the axis and the heights
 */
const chart = (numbers: (number | null)[], unit = "", min: number | null = null) =>
  chartScale({ numbers, format: unitOnly(unit), min, max: null }, numbers.length);

describe("the columns of a list", () => {
  it("leaves unknown numbers out of the axis", () => {
    expect(chart([null, -500, -510]).axis).toEqual(chart([-500, -510]).axis);
  });

  it("ends at 100 only when all percentages are within it", () => {
    // From far below 0 the round top would be above 100.
    expect(chart([100], "%", -200).axis[0]).toBe("100");
    expect(chart([50, 250], "%").axis[0]).not.toBe("100");
  });
});
