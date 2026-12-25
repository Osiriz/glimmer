import { describe, expect, it } from "vitest";
import { buildQueryGraph, GRAPH_HEIGHT, GRAPH_WIDTH } from "./queryGraph";

/**
 * Read the numbers of a polyline.
 * @param text the points, "x,y x,y"
 * @returns the numbers in order
 */
const numbers = (text: string): number[] => (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

/**
 * The points of a line as the segments of an area.
 * @param line the points, "x,y x,y"
 * @returns the points joined with " L"
 */
function joined(line: string): string {
  return line.split(" ").join(" L");
}

describe("buildQueryGraph", () => {
  const graph = buildQueryGraph([10, 40, 20, 0], [1, 8, 2, 0]);

  it("spreads the points over the width and scales both lines to the highest total", () => {
    const xs = numbers(graph.totalLine).filter((_value, index) => index % 2 === 0);
    const ys = numbers(graph.totalLine).filter((_value, index) => index % 2 === 1);
    expect(xs).toEqual([0, 100, 200, GRAPH_WIDTH]);
    // The highest value is the highest point, zero is the lowest.
    expect(Math.min(...ys)).toBe(ys[1]);
    expect(Math.max(...ys)).toBe(ys[3]);
    expect(Math.max(...ys)).toBeLessThan(GRAPH_HEIGHT);
    // Blocked is part of the total, so its line never rises above the total's at the same slot.
    const blockedYs = numbers(graph.blockedLine).filter((_value, index) => index % 2 === 1);
    for (const [index, y] of blockedYs.entries()) expect(y).toBeGreaterThanOrEqual(ys[index] ?? 0);
  });

  it("closes the areas on the floor of the graph", () => {
    for (const area of [graph.totalArea, graph.blockedArea]) {
      expect(area.startsWith(`M0,${GRAPH_HEIGHT} L`)).toBe(true);
      expect(area.endsWith(`L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`)).toBe(true);
    }
  });

  it("marks the peak on its slot", () => {
    expect(graph.peak).toEqual({ x: 100, y: numbers(graph.totalLine)[3], index: 1 });
  });

  it("stays on the floor without a peak when nothing was queried", () => {
    const quiet = buildQueryGraph([0, 0], [0, 0]);
    expect(quiet.peak).toBeNull();
    const ys = numbers(quiet.totalLine).filter((_value, index) => index % 2 === 1);
    expect(new Set(ys).size).toBe(1);
  });

  it("puts the highest point near the top of the graph and zero near the floor", () => {
    const view = buildQueryGraph([0, 40, 20, 0], [0, 10, 5, 0]);
    const ys = numbers(view.totalLine).filter((_value, index) => index % 2 === 1);
    const [floorY = Number.NaN, peakY = Number.NaN, midY = Number.NaN] = ys;
    expect(peakY).toBeGreaterThan(0);
    expect(peakY).toBeLessThan(GRAPH_HEIGHT / 2);
    expect(floorY).toBeGreaterThan(GRAPH_HEIGHT / 2);
    expect(floorY).toBeLessThan(GRAPH_HEIGHT);
    expect(midY).toBeCloseTo((floorY + peakY) / 2, 1);
    // The blocked line shares the scale: a quarter of the total is a quarter of the way up.
    const blockedYs = numbers(view.blockedLine).filter((_value, index) => index % 2 === 1);
    expect(blockedYs[1]).toBeCloseTo(floorY - (floorY - peakY) / 4, 1);
  });

  it("joins the points of an area with line segments", () => {
    const view = buildQueryGraph([10, 40, 20, 0], [1, 8, 2, 0]);
    expect(view.totalArea).toBe(
      `M0,${GRAPH_HEIGHT} L${joined(view.totalLine)} L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`,
    );
    expect(view.blockedArea).toBe(
      `M0,${GRAPH_HEIGHT} L${joined(view.blockedLine)} L${GRAPH_WIDTH},${GRAPH_HEIGHT} Z`,
    );
  });
});
