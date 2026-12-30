import { describe, expect, it } from "vitest";
import { areaPath, roundMeterStrokes, roundRowTop } from "./roundMeter";
import type { RoundOverview, RoundSingle } from "./roundMeter";

const OVERVIEW: RoundOverview = {
  kind: "overview",
  rows: [
    { name: "a", percent: 42, note: "" },
    { name: "b", percent: null, note: "" },
    { name: "c", percent: 130, note: "" },
  ],
  issuesText: "",
  stateText: "",
};
const SINGLE: RoundSingle = {
  kind: "single",
  name: "CPU",
  percent: 42,
  tempC: 51,
  tempText: "",
  clockText: "",
  graph: null,
  stateText: "",
};

describe("roundMeterStrokes", () => {
  it("draws a track per row and a lit part for a known value", () => {
    const strokes = roundMeterStrokes(OVERVIEW);
    expect(strokes).toHaveLength(5);
    expect(new Set(strokes.map((stroke) => stroke.color)).size).toBe(3);
    for (const stroke of strokes) expect(stroke.d).not.toBe("");
  });

  it("makes room for the line below the rows", () => {
    const [wide] = roundMeterStrokes(OVERVIEW);
    const [narrow] = roundMeterStrokes({ ...OVERVIEW, issuesText: "x" });
    expect(narrow?.width).toBeLessThan(wide?.width ?? 0);
  });

  it("draws the load and the temperature of one card, the temperature only when known", () => {
    expect(roundMeterStrokes(SINGLE)).toHaveLength(4);
    expect(roundMeterStrokes({ ...SINGLE, tempC: null, percent: null })).toHaveLength(1);
  });
});

describe("roundRowTop", () => {
  it("centres fewer rows as a block", () => {
    for (const compact of [false, true]) {
      expect(roundRowTop(0, 1, compact)).toBe(roundRowTop(1, 3, compact));
    }
  });
});

describe("areaPath", () => {
  it("closes every piece of a broken line to the bottom", () => {
    expect(areaPath("M1 50L2 40M5 30")).toBe("M1 50L2 40L2 100L1 100ZM5 30L5 100L5 100Z");
    expect(areaPath("")).toBe("");
  });
});

describe("an overview with fewer values", () => {
  it("draws rings only for what there is", () => {
    expect(roundMeterStrokes({ ...OVERVIEW, rows: OVERVIEW.rows.slice(0, 1) })).toHaveLength(2);
  });
});
