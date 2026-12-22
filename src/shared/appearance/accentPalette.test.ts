import { describe, expect, it } from "vitest";
import { accentPalette } from "./accentPalette";

// The colours of the design: orange and turquoise.
const DESIGN = { primary: 12, secondary: 141 };

/**
 * Read the numbers of an hsl() colour.
 * @param color for example "hsl(17 100% 59% / 0.6)"
 * @returns hue, saturation, lightness and the opacity (1 when there is none)
 */
function parts(color: string): { h: number; s: number; l: number; a: number } {
  const match = /^hsl\(([\d.]+) (\d+)% (\d+)%(?: \/ ([\d.]+))?\)$/.exec(color);
  if (!match) throw new Error(`not an hsl colour: ${color}`);
  return { h: Number(match[1]), s: Number(match[2]), l: Number(match[3]), a: Number(match[4] ?? 1) };
}

describe("accentPalette", () => {
  it("sets only hsl() colours", () => {
    for (const value of Object.values(accentPalette(DESIGN))) expect(value).toMatch(/^hsl\(/);
  });

  it("reproduces the design at the default positions: orange, amber end of the bar, turquoise", () => {
    const palette = accentPalette(DESIGN);
    expect(parts(palette["--primary"])).toMatchObject({ s: 100, l: 59 });
    expect(Math.abs(parts(palette["--primary"]).h - 17.5)).toBeLessThan(1);
    expect(Math.abs(parts(palette["--primary-2"]).h - 33)).toBeLessThan(2);
    expect(parts(palette["--primary-2"]).l).toBeGreaterThan(parts(palette["--primary"]).l);
    expect(parts(palette["--secondary"])).toMatchObject({ s: 93, l: 60 });
    expect(Math.abs(parts(palette["--secondary"]).h - 198.7)).toBeLessThan(1);
  });

  it("gives the glows the opacities of the design in the colour of their accent", () => {
    const palette = accentPalette(DESIGN);
    expect(parts(palette["--primary-glow"])).toMatchObject({ h: parts(palette["--primary"]).h, a: 0.6 });
    expect(parts(palette["--primary-ambient"])).toMatchObject({ h: parts(palette["--primary"]).h, a: 0.12 });
    expect(parts(palette["--secondary-ambient"])).toMatchObject({
      h: parts(palette["--secondary"]).h,
      a: 0.08,
    });
  });

  it("moves each accent with its own slider only", () => {
    const base = accentPalette({ primary: 0, secondary: 0 });
    const moved = accentPalette({ primary: 128, secondary: 0 });
    expect(parts(moved["--primary"]).h).toBe(180);
    expect(moved["--secondary"]).toBe(base["--secondary"]);
    expect(moved["--secondary-ambient"]).toBe(base["--secondary-ambient"]);
    const other = accentPalette({ primary: 0, secondary: 64 });
    expect(parts(other["--secondary"]).h).toBe(90);
    expect(other["--primary"]).toBe(base["--primary"]);
    expect(other["--primary-2"]).toBe(base["--primary-2"]);
  });

  it("lifts blue and violet so they stay readable on the near-black background", () => {
    const blue = parts(accentPalette({ primary: 171, secondary: 171 })["--primary"]);
    const orange = parts(accentPalette({ primary: 12, secondary: 12 })["--primary"]);
    expect(blue.h).toBeCloseTo(240.9, 0);
    expect(blue.l).toBeGreaterThan(orange.l);
    expect(blue.l).toBeLessThanOrEqual(75);
  });

  it("wraps the end of the bar gradient around the colour wheel", () => {
    expect(parts(accentPalette({ primary: 250, secondary: 0 })["--primary-2"]).h).toBeCloseTo(
      (250 * 360) / 256 + 16 - 360,
      0,
    );
  });
});
