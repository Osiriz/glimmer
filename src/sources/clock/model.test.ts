import { describe, expect, it } from "vitest";
import {
  CLOCK_DEFAULT_MINIMAL,
  CLOCK_DEFAULT_PRIMARY_HUE,
  CLOCK_DEFAULT_SECONDARY_HUE,
  CLOCK_DEFAULT_STYLE,
  ClockCardSchema,
  ClockStyleSchema,
} from "./model";
import { hueDegrees } from "../../shared/appearance/hue";

describe("the default colours", () => {
  it("are the orange and the turquoise of the design", () => {
    expect(CLOCK_DEFAULT_STYLE).toEqual({
      primary: CLOCK_DEFAULT_PRIMARY_HUE,
      secondary: CLOCK_DEFAULT_SECONDARY_HUE,
    });
    // The slider has 256 steps of 1.4°: the nearest positions to 17.5° and 198.7° of the design.
    expect(Math.abs(hueDegrees(CLOCK_DEFAULT_PRIMARY_HUE) - 17.5)).toBeLessThan(1);
    expect(Math.abs(hueDegrees(CLOCK_DEFAULT_SECONDARY_HUE) - 198.7)).toBeLessThan(1);
  });
});

describe("ClockStyleSchema", () => {
  it("accepts every slider position of both colours", () => {
    expect(ClockStyleSchema.safeParse({ primary: 0, secondary: 255 }).success).toBe(true);
  });

  it("refuses positions off the slider and values that are no whole numbers", () => {
    for (const bad of [-1, 256, 1.5, "12", null, Number.NaN]) {
      expect(ClockStyleSchema.safeParse({ primary: bad, secondary: 0 }).success).toBe(false);
      expect(ClockStyleSchema.safeParse({ primary: 0, secondary: bad }).success).toBe(false);
    }
    expect(ClockStyleSchema.safeParse({ primary: 0 }).success).toBe(false);
  });
});

describe("ClockCardSchema", () => {
  it("accepts a card with a valid look and drops unknown keys", () => {
    const parsed = ClockCardSchema.parse({ style: CLOCK_DEFAULT_STYLE, minimal: true, extra: true });
    expect(parsed).toEqual({ style: CLOCK_DEFAULT_STYLE, minimal: true });
  });

  it("refuses a card without a valid look", () => {
    expect(ClockCardSchema.safeParse({}).success).toBe(false);
    expect(ClockCardSchema.safeParse({ style: CLOCK_DEFAULT_STYLE }).success).toBe(false);
    expect(ClockCardSchema.safeParse({ style: CLOCK_DEFAULT_STYLE, minimal: "yes" }).success).toBe(false);
    expect(ClockCardSchema.safeParse({ style: { primary: 300, secondary: 0 }, minimal: false }).success).toBe(
      false,
    );
    expect(ClockCardSchema.safeParse(null).success).toBe(false);
  });
});

describe("the default look", () => {
  it("shows the full clock, not the minimal one", () => {
    expect(CLOCK_DEFAULT_MINIMAL).toBe(false);
  });
});
