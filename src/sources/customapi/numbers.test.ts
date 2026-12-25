import { describe, expect, it } from "vitest";
import type { Alert, NumberFormat } from "./model";
import { axisOf, durationText, figureOf, levelOf, scaled } from "./numbers";

const plain = (unit = "", factor = 1, decimals: number | null = null): NumberFormat => ({
  type: "plain",
  unit,
  factor,
  decimals,
});
const BYTES: NumberFormat = { type: "bytes", perSecond: false };
const RATE: NumberFormat = { type: "bytes", perSecond: true };
const SECONDS: NumberFormat = { type: "duration", unit: "s" };

describe("scaled", () => {
  it("applies the factor and turns a duration into seconds", () => {
    expect(scaled(2840, plain("kW", 0.001))).toBeCloseTo(2.84);
    expect(scaled(1500, { type: "duration", unit: "ms" })).toBe(1.5);
    expect(scaled(2, { type: "duration", unit: "h" })).toBe(7200);
    expect(scaled(2048, BYTES)).toBe(2048);
  });
});

describe("figureOf", () => {
  it.each<[number | null, NumberFormat, string, string]>([
    [2.844, plain("kW"), "2.84", "kW"],
    [230.44, plain("V"), "230.4", "V"],
    [11_420.6, plain(), "11,421", ""],
    [5, plain("", 1, 2), "5.00", ""],
    [-0.001, plain(), "0", ""],
    [12_345_678, plain(), "12.3M", ""],
    [1.5e18, plain(), "1.50e+18", ""],
    [null, plain("kW"), "—", ""],
    [512, BYTES, "512", "B"],
    [1536, BYTES, "1.5", "KB"],
    [1_048_200, BYTES, "1.0", "MB"],
    [150 * 1024 ** 2, RATE, "150", "MB/s"],
    [5e18, BYTES, "4,441", "PB"],
    [90, SECONDS, "1 min", ""],
  ])("writes %j", (value, format, text, unit) => {
    expect(figureOf(value, format)).toEqual({ text, unit });
  });
});

describe("durationText", () => {
  it.each([
    [0.25, "0.25 s"],
    [45.9, "45 s"],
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

  it("starts at zero with round labels", () => {
    expect(axis([600, 2900])).toMatchObject({ bottom: 0, top: 4000, labels: ["4,000", "2,000", "0"] });
  });

  it("starts near values that stay far above zero", () => {
    const { bottom, top } = axis([20.1, 20.9]);
    expect(bottom).toBeGreaterThan(19);
    expect(top).toBeLessThan(22);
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
    const { bottom, top } = axis([20], plain(), 30, 10);
    expect(top).toBeGreaterThan(bottom);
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
