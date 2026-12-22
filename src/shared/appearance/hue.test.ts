import { describe, expect, it } from "vitest";
import { HUE_STEPS, hueDegrees } from "./hue";

describe("hueDegrees", () => {
  it("maps the 256 slider steps onto the colour wheel and wraps around", () => {
    expect(HUE_STEPS).toBe(256);
    expect(hueDegrees(0)).toBe(0);
    expect(hueDegrees(128)).toBe(180);
    expect(hueDegrees(255)).toBeCloseTo(358.59, 1);
    expect(hueDegrees(256)).toBe(0);
    expect(hueDegrees(-64)).toBe(270);
    expect(hueDegrees(63.6)).toBe(90);
    expect(hueDegrees(Number.NaN)).toBe(0);
  });
});
