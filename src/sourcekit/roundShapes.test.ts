import { describe, expect, it } from "vitest";
import { arcPath, ringPieces, roundPoint, tickPath } from "./roundShapes";

function angleForPoint(point: number[] | undefined): number {
  const [x = 240, y = 18] = point ?? [];
  return (Math.atan2(x - 240, 240 - y) * 180) / Math.PI;
}

describe("the geometry of the round views", () => {
  it("counts the angles clockwise from the top", () => {
    expect(roundPoint(0, 100)).toBe("240 140");
    expect(roundPoint(90, 100)).toBe("340 240");
    expect(roundPoint(180, 100)).toBe("240 340");
  });

  it("draws a tick from the inner to the outer radius", () => {
    expect(tickPath(270, 200, 230)).toBe("M40 240L10 240");
  });

  it("closes a full ring through the other side and cuts off what goes beyond", () => {
    const ring = "M240 140A100 100 0 0 1 240 340A100 100 0 0 1 240 140";
    expect(arcPath(100, 0, 360)).toBe(ring);
    expect(arcPath(100, 0, 500)).toBe(ring);
  });

  it("draws an arc clockwise and nothing for an empty one", () => {
    expect(arcPath(100, 0, 180)).toBe("M240 140A100 100 0 0 1 340 240A100 100 0 0 1 240 340");
    expect(arcPath(100, 90, 90)).toBe("");
    expect(arcPath(100, 90, Number.NaN)).toBe("");
  });

  it("makes equal ring pieces and a closed ring for one piece", () => {
    const pieces = ringPieces(["red", "blue"], 100, 10);
    expect(pieces).toHaveLength(2);
    expect(pieces.map(({ color }) => color)).toEqual(["red", "blue"]);
    expect(pieces.every(({ d }) => d.length > 0)).toBe(true);
    expect(ringPieces(["green"], 100, 10)).toEqual([{ d: arcPath(100, 0, 360), color: "green", width: 10 }]);
    expect(ringPieces(["green", "muted"], 100, 10, [1, 0])).toEqual([
      { d: arcPath(100, 0, 360), color: "green", width: 10 },
    ]);
    expect(ringPieces([], 100, 10)).toEqual([]);
  });

  it("merges large rings into state arcs with six-degree minima and no sweep beyond one turn", () => {
    const colors = Array.from({ length: 5 }, (_, index) => `c${index}`);
    const pieces = ringPieces(colors, 222, 20, [80, 10, 0, 5, 5]);
    expect(pieces.map(({ color }) => color)).toEqual(["c0", "c1", "c3", "c4"]);
    const angles = pieces.map(({ d }) => {
      const points = [...d.matchAll(/(?:M|A222 222 0 0 1 )([\d.-]+) ([\d.-]+)/g)].map((match) => [
        Number(match[1]),
        Number(match[2]),
      ]);
      const start = angleForPoint(points[0]);
      const end = angleForPoint(points.at(-1));
      return { start: (start + 360) % 360, sweep: (end - start + 360) % 360 };
    });
    expect(angles.every(({ sweep }) => sweep >= 6)).toBe(true);
    const gap = (20 / 222) * (180 / Math.PI) + 2;
    expect(angles[0]?.start).toBeCloseTo(gap / 2, 1);
    const last = angles.at(-1);
    expect(last === undefined ? 0 : last.start + last.sweep).toBeCloseTo(360 - gap / 2, 1);
    const gaps = angles
      .slice(1)
      .map((piece, index) => piece.start - ((angles[index]?.start ?? 0) + (angles[index]?.sweep ?? 0)));
    expect(gaps).toHaveLength(3);
    for (const actual of gaps) expect(actual).toBeCloseTo(gap, 1);
    expect(angles.reduce((sum, { sweep }) => sum + sweep, 0)).toBeCloseTo(360 - 4 * gap, 1);
    expect(() =>
      ringPieces(
        Array.from({ length: 25 }, () => "x"),
        222,
        20,
      ),
    ).toThrow();
    expect(() => ringPieces(["a", "b"], 222, 20, [1])).toThrow();
    expect(() => ringPieces(["a"], 222, 20, [-1])).toThrow();
    expect(ringPieces(["a", "b"], 222, 20, [0, 0])).toEqual([]);
  });
});

describe("ringPieces with weights", () => {
  it("takes more than 24 states when each has a weight", () => {
    const colors = Array.from({ length: 25 }, () => "x");
    expect(
      ringPieces(
        colors,
        222,
        20,
        colors.map(() => 1),
      ),
    ).toHaveLength(25);
  });

  it("refuses one negative share among good ones", () => {
    expect(() => ringPieces(["a", "b"], 222, 20, [1, -1])).toThrow();
  });

  it("keeps a tiny share visible", () => {
    const [, small] = ringPieces(["a", "b"], 100, 10, [1000, 1]);
    const points = [...(small?.d ?? "").matchAll(/(?:M|A100 100 0 0 1 )([\d.-]+) ([\d.-]+)/g)].map(
      (match) => [Number(match[1]), Number(match[2])],
    );
    const sweep = (angleForPoint(points.at(-1)) - angleForPoint(points[0]) + 360) % 360;
    expect(sweep).toBeGreaterThanOrEqual(5.9);
  });
});
