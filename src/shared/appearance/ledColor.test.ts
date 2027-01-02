import { describe, expect, it } from "vitest";
import { ledColor } from "./ledColor";

describe("ledColor", () => {
  it.each([
    [0, [255, 0, 0]],
    [64, [128, 255, 0]],
    [128, [0, 255, 255]],
    [192, [128, 0, 255]],
  ])("turns slider position %i into a saturated colour", (primary, colour) => {
    expect(ledColor(primary, 100)).toEqual(colour);
  });

  it("dims the colour by the brightness and keeps it in range", () => {
    expect(ledColor(0, 50)).toEqual([128, 0, 0]);
    expect(ledColor(0, 0)).toEqual([0, 0, 0]);
    expect(ledColor(0, 300)).toEqual([255, 0, 0]);
    expect(ledColor(0, -5)).toEqual([0, 0, 0]);
  });
});
