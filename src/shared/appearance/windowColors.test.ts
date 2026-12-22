import { describe, expect, it } from "vitest";
import { APP_DEFAULT_STYLE } from "./appTheme";
import { hueDegrees } from "./hue";
import {
  ACCENT_MIN_CHROMA,
  AccentColorResultSchema,
  AccentColorSchema,
  accentHueStep,
  windowColorStyle,
} from "./windowColors";

describe("AccentColorSchema", () => {
  it("accepts eight hexadecimal digits in either case", () => {
    expect(AccentColorSchema.safeParse("3F3F3FFF").success).toBe(true);
    expect(AccentColorSchema.safeParse("ff8800ff").success).toBe(true);
  });

  it("refuses anything else", () => {
    for (const bad of ["", "#ff8800ff", "ff8800", "ff8800ffaa", "gg8800ff", "ff 800ff", 5, null, undefined]) {
      expect(AccentColorSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("lets the result be null for no accent colour", () => {
    expect(AccentColorResultSchema.safeParse(null).success).toBe(true);
    expect(AccentColorResultSchema.safeParse("0078D4FF").success).toBe(true);
    expect(AccentColorResultSchema.safeParse(undefined).success).toBe(false);
  });
});

describe("accentHueStep", () => {
  it("maps the primary and secondary colours of the colour wheel to their steps", () => {
    expect(accentHueStep("FF0000FF")).toBe(0);
    expect(accentHueStep("FFFF00FF")).toBe(43);
    expect(accentHueStep("00FF00FF")).toBe(85);
    expect(accentHueStep("00FFFFFF")).toBe(128);
    expect(accentHueStep("0000FFFF")).toBe(171);
    expect(accentHueStep("FF00FFFF")).toBe(213);
  });

  it("wraps the reds just before the wheel closes around to the first step", () => {
    // 359.76° is step 255.8, which rounds to 256 and must wrap to 0.
    expect(accentHueStep("FF0001FF")).toBe(0);
    // 329.9° (a pink with a little blue) is step 234.6, which rounds to 235.
    expect(accentHueStep("FF0080FF")).toBe(235);
  });

  it("gives the hue of the Windows blue", () => {
    const step = accentHueStep("0078D4FF");
    expect(step).not.toBeNull();
    // 0078D4 has a hue of about 206°.
    expect(hueDegrees(step ?? 0)).toBeGreaterThan(204);
    expect(hueDegrees(step ?? 0)).toBeLessThan(208);
  });

  it("ignores the alpha part and the case", () => {
    expect(accentHueStep("ff8800ff")).toBe(accentHueStep("FF880000"));
    expect(accentHueStep("ff8800ff")).toBe(accentHueStep("FF8800FF"));
  });

  it("returns null for a grey colour and keeps a muted colour", () => {
    expect(accentHueStep("3F3F3FFF")).toBeNull();
    expect(accentHueStep("7A7574FF")).toBeNull();
    expect(accentHueStep("000000FF")).toBeNull();
    expect(accentHueStep("FFFFFFFF")).toBeNull();
    // Exactly the limit already counts as a colour; one below does not.
    expect(accentHueStep(`80${(0x80 + ACCENT_MIN_CHROMA).toString(16)}80FF`)).not.toBeNull();
    expect(accentHueStep(`80${(0x80 + ACCENT_MIN_CHROMA - 1).toString(16)}80FF`)).toBeNull();
  });

  it("returns null for text that is not a colour", () => {
    expect(accentHueStep("")).toBeNull();
    expect(accentHueStep("#ff8800")).toBeNull();
    expect(accentHueStep("not a colour")).toBeNull();
  });
});

/**
 * How far the secondary colour lies after the primary one on the colour wheel.
 * @param style the two slider positions
 * @returns the distance in steps, 0 to 255
 */
function distance(style: { primary: number; secondary: number }): number {
  return (style.secondary - style.primary + 256) % 256;
}

describe("windowColorStyle", () => {
  it("takes the hue of the accent colour as the primary colour", () => {
    expect(windowColorStyle("0000FFFF").primary).toBe(171);
    expect(windowColorStyle("FF0000FF").primary).toBe(0);
  });

  it("puts the secondary colour about half a turn away from the primary one", () => {
    for (const accent of ["FF0000FF", "0078D4FF", "00FF00FF", "FF00FFFF"]) {
      expect(distance(windowColorStyle(accent))).toBe(129);
    }
  });

  it("wraps the secondary colour around the end of the wheel", () => {
    const style = windowColorStyle("FF00FFFF");
    expect(style.primary).toBe(213);
    expect(style.secondary).toBeLessThan(style.primary);
    expect(style.secondary).toBeGreaterThanOrEqual(0);
  });

  it("gives the default colours for no accent colour and for a grey one", () => {
    expect(windowColorStyle(null)).toEqual(APP_DEFAULT_STYLE);
    expect(windowColorStyle("3F3F3FFF")).toEqual(APP_DEFAULT_STYLE);
    expect(windowColorStyle("garbage")).toEqual(APP_DEFAULT_STYLE);
  });

  it("gives the default primary colour back for a green at its hue", () => {
    // The default primary (step 78) is 110°: 2BFF00 has a hue of 60 + 60 * (255 - 43) / 255 = 109.9°.
    expect(windowColorStyle("2BFF00FF").primary).toBe(APP_DEFAULT_STYLE.primary);
  });
});
