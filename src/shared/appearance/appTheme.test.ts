import { describe, expect, it } from "vitest";
import { CLOCK_DEFAULT_STYLE } from "../../sources/clock/model";
import { accentPalette } from "./accentPalette";
import { APP_DEFAULT_STYLE, appPalette, cardColorsFromApp } from "./appTheme";

describe("cardColorsFromApp", () => {
  it("hands both app colours to the cards of LibreHardwareMonitor and RSS", () => {
    expect(cardColorsFromApp({ primary: 10, secondary: 200 })).toEqual({ hue: 10, hue2: 200 });
  });
});

describe("appPalette", () => {
  it("has a green and a light blue as the default accents, built like the colours of the Clock card", () => {
    expect(APP_DEFAULT_STYLE).toEqual({ primary: 78, secondary: 140 });
    expect(APP_DEFAULT_STYLE).not.toEqual(CLOCK_DEFAULT_STYLE);
    const clock = accentPalette(APP_DEFAULT_STYLE);
    expect(appPalette(APP_DEFAULT_STYLE)).toEqual({
      "--primary": clock["--primary"],
      "--primary-container": clock["--primary-2"],
      "--secondary": clock["--secondary"],
    });
  });

  it("moves each accent with its own slider only", () => {
    const base = appPalette({ primary: 0, secondary: 0 });
    const moved = appPalette({ primary: 128, secondary: 0 });
    expect(moved["--primary"]).not.toBe(base["--primary"]);
    expect(moved["--primary-container"]).not.toBe(base["--primary-container"]);
    expect(moved["--secondary"]).toBe(base["--secondary"]);
    const other = appPalette({ primary: 0, secondary: 64 });
    expect(other["--secondary"]).not.toBe(base["--secondary"]);
    expect(other["--primary"]).toBe(base["--primary"]);
    expect(other["--primary-container"]).toBe(base["--primary-container"]);
  });

  it("sets only hsl() colours", () => {
    for (const value of Object.values(appPalette({ primary: 77, secondary: 190 }))) {
      expect(value).toMatch(/^hsl\(/);
    }
  });
});
