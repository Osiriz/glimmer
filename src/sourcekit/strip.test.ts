import { describe, expect, it } from "vitest";
import { cellCount, MOST_CELLS, stripCells } from "./strip";

describe("cellCount", () => {
  it("takes as many cells as fit, up to a limit", () => {
    expect(cellCount(70, 7)).toBe(10);
    expect(cellCount(100_000, 7)).toBe(MOST_CELLS);
    expect(cellCount(3, 7)).toBe(1);
  });

  it("takes a few less when they divide the strip into whole pixels", () => {
    // 39 cells of 7 pixels fit and leave one pixel, 40 would not fit.
    expect(cellCount(274, 7)).toBe(39);
    // 11 fit and leave 3 pixels; 10 leave none.
    expect(cellCount(80, 7)).toBe(10);
    // 13 fit and leave 6 pixels, 12 leave one; 8 would leave one as well, but are too few.
    expect(cellCount(97, 7)).toBe(12);
  });
});

describe("stripCells", () => {
  it("counts in pixels of the display", () => {
    expect(stripCells(68, 1)).toEqual({ count: 10, gap: 2 });
    // The gap is 3 whole pixels. Of 105 pixels, 10 cells of 10.5 would leave 5, but 8 only one.
    expect(stripCells(68, 1.5)).toEqual({ count: 8, gap: 2 });
    expect(stripCells(68, 1.2)).toMatchObject({ gap: 2 / 1.2 });
  });
});
