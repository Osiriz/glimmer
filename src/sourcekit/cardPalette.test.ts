import { describe, expect, it } from "vitest";
import { HUE_STEPS } from "../shared/appearance/hue";
import { windowColorStyle } from "../shared/appearance/windowColors";
import { cardPalette, thirdHue } from "./cardPalette";

/**
 * Read the lightness of an hsl() colour.
 * @param color for example "hsl(186 100% 50%)"
 * @returns the lightness in percent
 */
function lightness(color: string): number {
  const match = /hsl\(\S+ \d+% (\d+)%/.exec(color);
  if (!match) throw new Error(`not an hsl colour: ${color}`);
  return Number(match[1]);
}

describe("cardPalette", () => {
  it("sets the same variables for both themes", () => {
    const dark = cardPalette({ hue: 132, hue2: 40, theme: "dark" });
    const light = cardPalette({ hue: 132, hue2: 40, theme: "light" });
    expect(Object.keys(light).toSorted()).toEqual(Object.keys(dark).toSorted());
    for (const value of Object.values(dark)) expect(value).toMatch(/^hsl\(/);
  });

  it("reproduces the cyan design at the default position", () => {
    const dark = cardPalette({ hue: 132, hue2: 40, theme: "dark" });
    expect(dark["--accent"]).toMatch(/^hsl\(185\.6 100% 5\d%\)$/);
    expect(dark["--surface"]).toBe("hsl(219.6 60% 5%)");
    expect(dark["--glow"]).toMatch(/ \/ 0\.55\)$/);
  });

  it("ends the bar gradient in a slightly lighter accent 16° further round, like the seconds bar of the Clock", () => {
    const dark = cardPalette({ hue: 132, hue2: 40, theme: "dark" });
    const light = cardPalette({ hue: 132, hue2: 40, theme: "light" });
    expect(dark["--accent-end"]).toBe("hsl(201.6 100% 58%)");
    expect(lightness(light["--accent-end"])).toBe(lightness(light["--accent"]) + 5);
    // The end wraps around the colour wheel.
    expect(cardPalette({ hue: 250, hue2: 0, theme: "dark" })["--accent-end"]).toMatch(
      /^hsl\(\d+(\.\d)? 100%/,
    );
  });

  it("tints the soft gradient with the two accents in both themes", () => {
    for (const theme of ["dark", "light"] as const) {
      const palette = cardPalette({ hue: 132, hue2: 5, theme });
      expect(palette["--ambient"]).toMatch(/^hsl\(185\.6 100% \d+% \/ 0\.\d+\)$/);
      expect(palette["--ambient-2"]).toMatch(/^hsl\(7 100% \d+% \/ 0\.\d+\)$/);
      expect(palette["--accent-2"]).toMatch(/^hsl\(7 100% \d+%\)$/);
    }
    // Dezent: the dark gradient stays far from opaque.
    const dark = cardPalette({ hue: 132, hue2: 5, theme: "dark" });
    expect(dark["--ambient"]).toMatch(/ \/ 0\.12\)$/);
    expect(dark["--ambient-2"]).toMatch(/ \/ 0\.08\)$/);
  });

  it("derives the icon and subline colours of the secondary accent without using it as it is", () => {
    const dark = cardPalette({ hue: 132, hue2: 5, theme: "dark" });
    // The hue of the secondary accent, the lightness of the text and icons they replace.
    expect(dark["--icon-2"]).toBe("hsl(7 85% 50%)");
    expect(dark["--subline-2"]).toBe("hsl(7 55% 71%)");
    expect(dark["--icon-2"]).not.toBe(dark["--accent-2"]);
    const light = cardPalette({ hue: 132, hue2: 5, theme: "light" });
    expect(light["--icon-2"]).toBe("hsl(7 90% 39%)");
    expect(light["--subline-2"]).toBe("hsl(7 35% 36%)");
    // Blue and yellow-green keep the lifted or lowered lightness of the accent.
    expect(lightness(cardPalette({ hue: 0, hue2: 167, theme: "dark" })["--icon-2"])).toBeGreaterThan(60);
    expect(lightness(cardPalette({ hue: 0, hue2: 57, theme: "light" })["--icon-2"])).toBeLessThan(34);
  });

  it("lifts the secondary accent like the primary one", () => {
    expect(lightness(cardPalette({ hue: 0, hue2: 167, theme: "dark" })["--accent-2"])).toBeGreaterThan(60);
    expect(lightness(cardPalette({ hue: 0, hue2: 57, theme: "light" })["--accent-2"])).toBeLessThan(34);
  });

  it("uses light surfaces with dark text in the light theme and no glow", () => {
    const light = cardPalette({ hue: 0, hue2: 40, theme: "light" });
    expect(lightness(light["--surface"])).toBeGreaterThan(90);
    expect(lightness(light["--on-surface"])).toBeLessThan(20);
    expect(light["--glow"]).toBe("transparent");
  });

  it("keeps the accent readable at every slider position", () => {
    for (let hue = 0; hue < HUE_STEPS; hue += 1) {
      const dark = lightness(cardPalette({ hue, hue2: 40, theme: "dark" })["--accent"]);
      const light = lightness(cardPalette({ hue, hue2: 40, theme: "light" })["--accent"]);
      expect(dark).toBeGreaterThanOrEqual(50);
      expect(dark).toBeLessThanOrEqual(64);
      expect(light).toBeGreaterThanOrEqual(32);
      expect(light).toBeLessThanOrEqual(40);
    }
    // Blue is lifted on dark, yellow-green lowered on light.
    expect(lightness(cardPalette({ hue: 167, hue2: 40, theme: "dark" })["--accent"])).toBeGreaterThan(60);
    expect(lightness(cardPalette({ hue: 57, hue2: 40, theme: "light" })["--accent"])).toBeLessThan(34);
  });
});

describe("cardPalette: exact surfaces and gradient ends", () => {
  it("shifts the dark surfaces below the base surface hue by their own distances", () => {
    const dark = cardPalette({ hue: 132, hue2: 40, theme: "dark" });
    expect(dark["--surface-low"]).toBe("hsl(217.6 55% 9%)");
    expect(dark["--surface-high"]).toBe("hsl(213.6 52% 18%)");
    expect(dark["--icon-box"]).toBe("hsl(215.6 52% 13%)");
    expect(dark["--outline"]).toBe("hsl(209.6 56% 21%)");
    expect(dark["--on-surface"]).toBe("hsl(205.6 100% 95%)");
    expect(dark["--on-surface-variant"]).toBe("hsl(207.6 45% 71%)");
    expect(dark["--badge-bg"]).toBe("hsl(212.6 61% 18%)");
    expect(dark["--badge-text"]).toBe("hsl(200.6 94% 86%)");
  });

  it("ends the bar gradient of the light theme 16° further round the wheel", () => {
    const light = cardPalette({ hue: 132, hue2: 40, theme: "light" });
    expect(light["--accent-end"]).toMatch(/^hsl\(201\.6 100% /);
  });

  it("has no glow at all in the light theme", () => {
    const light = cardPalette({ hue: 132, hue2: 40, theme: "light" });
    expect(light["--glow"]).toBe("transparent");
    expect(light["--glow-soft"]).toBe("transparent");
  });
});

/**
 * The distance of two hues on the colour wheel.
 * @param first degrees
 * @param second degrees
 * @returns 0 to 180
 */
const distance = (first: number, second: number): number =>
  Math.min(Math.abs(first - second), 360 - Math.abs(first - second));

describe("the third colour", () => {
  it("sits in the middle of the larger arc between the two", () => {
    expect(thirdHue(0, 100)).toBe(230);
    expect(thirdHue(100, 0)).toBe(230);
    expect(thirdHue(0, 260)).toBe(130);
    expect(thirdHue(350, 90)).toBe(220);
    expect(thirdHue(40, 40)).toBe(220);
    expect(thirdHue(0, 180)).toBe(270);
  });

  it("follows the hues of the card in both themes, with their lightness rules", () => {
    for (const theme of ["dark", "light"] as const) {
      const palette = cardPalette({ hue: 0, hue2: 128, theme });
      expect(palette["--accent-3"]).toMatch(/^hsl\(270 100% \d+%\)$/);
      expect(palette["--accent-3"]).not.toBe(cardPalette({ hue: 0, hue2: 64, theme })["--accent-3"]);
    }
  });

  it("can be told apart from both with the colours used for a grey Windows accent", () => {
    for (const accent of ["808080ff", null]) {
      const { primary, secondary } = windowColorStyle(accent);
      const first = (primary * 360) / HUE_STEPS;
      const second = (secondary * 360) / HUE_STEPS;
      const third = thirdHue(first, second);
      expect(distance(first, second)).toBeGreaterThan(60);
      expect(distance(first, third)).toBeGreaterThan(90);
      expect(distance(second, third)).toBeGreaterThan(90);
    }
  });
});

/**
 * The lightness of the third colour for two equal hues.
 * @param hue the slider step of both
 * @param theme the theme
 * @returns the lightness in percent
 */
function thirdLightness(hue: number, theme: "light" | "dark"): number {
  return Number(/ ([\d.]+)%\)$/.exec(cardPalette({ hue, hue2: hue, theme })["--accent-3"])?.[1]);
}

describe("the third colour where its hue looks dim or pale", () => {
  it("is darkened around yellow-green on a light background and lifted around blue on a dark one", () => {
    // With equal hues the third colour is the opposite one: 80° for slider step 185, 235° for step 39.
    expect(thirdLightness(185, "light")).toBeLessThan(34);
    expect(thirdLightness(39, "dark")).toBeGreaterThan(62);
    expect(thirdLightness(128, "dark")).toBe(50);
  });
});
