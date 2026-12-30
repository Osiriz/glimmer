import { describe, expect, it } from "vitest";
import { arcPath, roundPoint, tickPath } from "./roundShapes";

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
});
