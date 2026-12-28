import { describe, expect, it } from "vitest";
import { historyCells, litSegments, segmentsIn } from "./cells";
import type { CellMark } from "./cells";
import type { HistoryTrack } from "./model";

const MINUTE = 60_000;
type Point = HistoryTrack["points"][number];
// Ten minutes that end at minute 20.
const track = (points: Point[], end = 20 * MINUTE, gapMs = 1): HistoryTrack => ({
  points,
  end,
  spanMs: 10 * MINUTE,
  gapMs,
});
const at = (minute: number, height: number | null, mark: CellMark): Point => [minute * MINUTE, height, mark];

describe("historyCells", () => {
  it("averages the numbers of a cell and takes the worst level", () => {
    const cells = historyCells(
      track([at(18, 200, "normal"), at(19, 600, "warn"), at(20, 1000, "normal")]),
      5,
    );
    expect(cells).toHaveLength(5);
    expect(cells.slice(3)).toEqual([
      { mark: "warn", fill: 40 },
      { mark: "normal", fill: 100 },
    ]);
  });

  it("tells no request, no value and a zero apart", () => {
    const cells = historyCells(track([at(18, null, "unknown"), at(20, 0, "normal")]), 5);
    expect(cells[2]).toEqual({ mark: "none", fill: 0 });
    expect(cells[3]).toEqual({ mark: "unknown", fill: 100 });
    expect(cells[4]?.mark).toBe("normal");
    expect(cells[4]?.fill).toBeGreaterThan(0);
  });

  it("leaves a number that is not known out beside others", () => {
    const cells = historyCells(track([at(20, null, "unknown"), at(20.5, 500, "normal")]), 5);
    expect(cells.at(-1)).toEqual({ mark: "normal", fill: 50 });
  });

  it.each<[CellMark, CellMark[]]>([
    ["bad", ["good", "unknown", "bad", "good"]],
    ["unknown", ["good", "unknown"]],
    ["on", ["off", "on", "unknown"]],
    ["unknown", ["off", "unknown"]],
    ["critical", ["normal", "critical", "warn"]],
    ["orange", ["yellow", "green", "orange", "gray"]],
    ["purple", ["blue", "purple"]],
    ["blue", ["gray", "blue", "unknown"]],
    ["unknown", ["gray", "unknown"]],
    ["gray", ["green", "gray"]],
  ])("shows %s for %j", (mark, marks) => {
    expect(historyCells(track(marks.map((each) => at(20, null, each))), 5).at(-1)?.mark).toBe(mark);
  });

  it("keeps the values of a cell together while the strip moves on", () => {
    const points = [at(14, 100, "normal"), at(15, 300, "normal"), at(16, 900, "normal")];
    const before = historyCells(track(points), 5);
    const later = historyCells(track(points, 22 * MINUTE), 5);
    expect(before.slice(1, 4).map(({ fill }) => fill)).toEqual([20, 90, 0]);
    expect(later.slice(0, 3)).toEqual(before.slice(1, 4));
  });

  it("has no gap where the answers only took longer than a cell", () => {
    const points = [at(12, 300, "normal"), at(17, 700, "warn"), at(17.5, null, "unknown")];
    const marksOf = (gap: number): string[] =>
      historyCells(track(points, 20 * MINUTE, gap * MINUTE), 5).map(({ mark }) => mark);
    // Cells of two minutes: 12, 14, 16, 18 and 20, the last one with the present.
    expect(marksOf(4)).toEqual(["normal", "none", "warn", "unknown", "unknown"]);
    expect(marksOf(5)).toEqual(["normal", "normal", "warn", "unknown", "unknown"]);
    expect(marksOf(1)).toEqual(["normal", "none", "warn", "none", "none"]);
    expect(historyCells(track([], 20 * MINUTE, 99 * MINUTE), 5).every(({ mark }) => mark === "none")).toBe(
      true,
    );
  });

  it("leaves out what is older than its first cell", () => {
    expect(historyCells(track([at(11, 500, "normal")]), 5).every(({ mark }) => mark === "none")).toBe(true);
  });
});

const lit = (fill: number): number => litSegments(fill, 10).filter(Boolean).length;

describe("the blocks of a bar", () => {
  it("are as many as can be told apart", () => {
    expect([276, 140, 139, 70, 69, 0].map(segmentsIn)).toEqual([20, 20, 10, 10, 5, 5]);
  });

  it("are lit from the start, to the nearest one", () => {
    expect(litSegments(40, 5)).toEqual([true, true, false, false, false]);
    expect([44, 46].map((fill) => lit(fill))).toEqual([4, 5]);
  });

  it("are none only when the bar is empty, and all only when it is full", () => {
    expect([0, 0.1, 99.9, 100].map((fill) => lit(fill))).toEqual([0, 1, 9, 10]);
  });
});
