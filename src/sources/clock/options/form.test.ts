import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    clockAppColorsCheckbox: { checked: false },
    clockMinimalCheckbox: { checked: false },
    clockPrimaryRange: { value: "", disabled: false },
    clockPrimarySwatch: { style: { background: "" } },
    clockSecondaryRange: { value: "", disabled: false },
    clockSecondarySwatch: { style: { background: "" } },
  },
}));

vi.mock("./elements", () => controls);

import type * as ClockForm from "./form";
import { CLOCK_DEFAULT_STYLE } from "../model";
import { accentPalette } from "../../../shared/appearance/accentPalette";

const APP = { primary: 150, secondary: 60 };

/**
 * The module with fresh state (it remembers the user's own colours).
 * @returns the module's exports
 */
async function load(): Promise<typeof ClockForm> {
  vi.resetModules();
  return import("./form");
}

beforeEach(() => {
  controls.clockPrimaryRange.value = "40";
  controls.clockSecondaryRange.value = "200";
  controls.clockPrimaryRange.disabled = false;
  controls.clockSecondaryRange.disabled = false;
  controls.clockPrimarySwatch.style.background = "";
  controls.clockSecondarySwatch.style.background = "";
  controls.clockAppColorsCheckbox.checked = false;
});

describe("readClockStyle", () => {
  it("reads the two sliders", async () => {
    const { readClockStyle } = await load();
    expect(readClockStyle()).toEqual({ primary: 40, secondary: 200 });
  });

  it("replaces an unreadable slider with its own default and keeps the other", async () => {
    const { readClockStyle } = await load();
    controls.clockPrimaryRange.value = "999";
    controls.clockSecondaryRange.value = "7";
    expect(readClockStyle()).toEqual({ primary: CLOCK_DEFAULT_STYLE.primary, secondary: 7 });
    controls.clockPrimaryRange.value = "3";
    controls.clockSecondaryRange.value = "bogus";
    expect(readClockStyle()).toEqual({ primary: 3, secondary: CLOCK_DEFAULT_STYLE.secondary });
    controls.clockPrimaryRange.value = "";
    expect(readClockStyle().primary).toBe(0);
  });
});

describe("readClockMinimal", () => {
  it("reads the checkbox", async () => {
    const { readClockMinimal } = await load();
    controls.clockMinimalCheckbox.checked = true;
    expect(readClockMinimal()).toBe(true);
    controls.clockMinimalCheckbox.checked = false;
    expect(readClockMinimal()).toBe(false);
  });
});

describe("readClockFollowsApp", () => {
  it("reads the checkbox", async () => {
    const { readClockFollowsApp } = await load();
    controls.clockAppColorsCheckbox.checked = true;
    expect(readClockFollowsApp()).toBe(true);
    controls.clockAppColorsCheckbox.checked = false;
    expect(readClockFollowsApp()).toBe(false);
  });
});

describe("updateClockSwatches", () => {
  it("paints each swatch in the accent colour of its own slider", async () => {
    const { updateClockSwatches } = await load();
    updateClockSwatches();
    const palette = accentPalette({ primary: 40, secondary: 200 });
    expect(controls.clockPrimarySwatch.style.background).toBe(palette["--primary"]);
    expect(controls.clockSecondarySwatch.style.background).toBe(palette["--secondary"]);
  });
});

describe("showClockSettings", () => {
  it("writes the saved positions and the minimal switch and paints the swatches", async () => {
    const { showClockSettings } = await load();
    showClockSettings(
      { clockHuePrimary: 0, clockHueSecondary: 255, clockMinimal: true, clockUseAppColors: false },
      APP,
    );
    expect(controls.clockPrimaryRange.value).toBe("0");
    expect(controls.clockSecondaryRange.value).toBe("255");
    expect(controls.clockMinimalCheckbox.checked).toBe(true);
    expect(controls.clockAppColorsCheckbox.checked).toBe(false);
    expect(controls.clockPrimaryRange.disabled).toBe(false);
    const palette = accentPalette({ primary: 0, secondary: 255 });
    expect(controls.clockPrimarySwatch.style.background).toBe(palette["--primary"]);
    expect(controls.clockSecondarySwatch.style.background).toBe(palette["--secondary"]);
  });

  it("shows the colours of the app and locks the sliders while the card follows them", async () => {
    const { showClockSettings, readClockStyle } = await load();
    showClockSettings(
      { clockHuePrimary: 0, clockHueSecondary: 255, clockMinimal: false, clockUseAppColors: true },
      APP,
    );
    expect(controls.clockAppColorsCheckbox.checked).toBe(true);
    expect(readClockStyle()).toEqual(APP);
    expect(controls.clockPrimaryRange.disabled).toBe(true);
    expect(controls.clockSecondaryRange.disabled).toBe(true);
    const palette = accentPalette(APP);
    expect(controls.clockPrimarySwatch.style.background).toBe(palette["--primary"]);
    expect(controls.clockSecondarySwatch.style.background).toBe(palette["--secondary"]);
  });
});

describe("readClockSavedStyle", () => {
  it("saves the user's own colours while the colours of the app are shown", async () => {
    const { showClockSettings, readClockSavedStyle } = await load();
    showClockSettings(
      { clockHuePrimary: 0, clockHueSecondary: 255, clockMinimal: false, clockUseAppColors: true },
      APP,
    );
    expect(readClockSavedStyle()).toEqual({ primary: 0, secondary: 255 });
  });

  it("saves what the sliders show while the card does not follow the app", async () => {
    const { showClockSettings, readClockSavedStyle } = await load();
    showClockSettings(
      { clockHuePrimary: 0, clockHueSecondary: 255, clockMinimal: false, clockUseAppColors: false },
      APP,
    );
    controls.clockPrimaryRange.value = "90";
    expect(readClockSavedStyle()).toEqual({ primary: 90, secondary: 255 });
  });
});

describe("syncClockColors", () => {
  it("follows the app while the box is ticked and brings the own colours back when it is not", async () => {
    const { showClockSettings, syncClockColors, readClockStyle } = await load();
    showClockSettings(
      { clockHuePrimary: 5, clockHueSecondary: 6, clockMinimal: false, clockUseAppColors: false },
      APP,
    );

    controls.clockAppColorsCheckbox.checked = true;
    syncClockColors(APP);
    expect(readClockStyle()).toEqual(APP);
    expect(controls.clockPrimaryRange.disabled).toBe(true);

    syncClockColors({ primary: 1, secondary: 2 });
    expect(readClockStyle()).toEqual({ primary: 1, secondary: 2 });

    controls.clockAppColorsCheckbox.checked = false;
    syncClockColors({ primary: 1, secondary: 2 });
    expect(readClockStyle()).toEqual({ primary: 5, secondary: 6 });
    expect(controls.clockPrimaryRange.disabled).toBe(false);
  });
});

describe("readClockSettings", () => {
  it("returns what was shown, with the user's own colours while the app colours are shown", async () => {
    const { showClockSettings, readClockSettings } = await load();
    const saved = { clockHuePrimary: 5, clockHueSecondary: 6, clockMinimal: true, clockUseAppColors: true };
    showClockSettings(saved, APP);
    expect(readClockSettings()).toEqual(saved);
  });
});
