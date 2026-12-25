import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    calendarAppColorsCheckbox: { checked: false },
    calendarHueRange: { value: "", disabled: false },
    calendarHue2Range: { value: "", disabled: false },
    calendarThemeSelect: { value: "" },
    calendarSwatch: { style: { background: "" } },
    calendarSwatch2: { style: { background: "" } },
  },
}));

vi.mock("./elements", () => controls);
const showCalendarList = vi.hoisted(() => vi.fn());
vi.mock("./calendarList", () => ({ showCalendarList }));

import type * as CalendarForm from "./form";
import { cardPalette } from "../../../sourcekit/cardPalette";
import { CALENDAR_DEFAULT_STYLE } from "../model";
import type { CalendarSettings } from "../settings";

const APP = { primary: 150, secondary: 60 };
const SAVED: CalendarSettings = {
  calendarList: [{ id: "0".repeat(32), kind: "url", name: "Family" }],
  calendarHue: 5,
  calendarHue2: 6,
  calendarTheme: "dark",
  calendarUseAppColors: true,
};

/**
 * The module with fresh state (it remembers the user's own colour).
 * @returns the module's exports
 */
async function load(): Promise<typeof CalendarForm> {
  vi.resetModules();
  return import("./form");
}

beforeEach(() => {
  controls.calendarHueRange.value = String(CALENDAR_DEFAULT_STYLE.hue);
  controls.calendarHueRange.disabled = false;
  controls.calendarHue2Range.value = String(CALENDAR_DEFAULT_STYLE.hue2);
  controls.calendarHue2Range.disabled = false;
  controls.calendarAppColorsCheckbox.checked = false;
  controls.calendarThemeSelect.value = "dark";
  controls.calendarSwatch.style.background = "";
  controls.calendarSwatch2.style.background = "";
});

describe("readCalendarStyle", () => {
  it("reads slider and theme, with the calendar defaults for unreadable values", async () => {
    const { readCalendarStyle } = await load();
    controls.calendarHueRange.value = "10";
    controls.calendarHue2Range.value = "40";
    controls.calendarThemeSelect.value = "light";
    expect(readCalendarStyle()).toEqual({ hue: 10, hue2: 40, theme: "light" });
    controls.calendarHueRange.value = "999";
    controls.calendarHue2Range.value = "-3";
    controls.calendarThemeSelect.value = "neon";
    expect(readCalendarStyle()).toEqual(CALENDAR_DEFAULT_STYLE);
  });
});

describe("updateCalendarSwatch", () => {
  it("paints the swatch in the accent colour of the picked look", async () => {
    const { updateCalendarSwatch } = await load();
    updateCalendarSwatch();
    const palette = cardPalette(CALENDAR_DEFAULT_STYLE);
    expect(controls.calendarSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.calendarSwatch2.style.background).toBe(palette["--accent-2"]);
  });
});

describe("showCalendarSettings", () => {
  it("writes the saved values and paints the swatch", async () => {
    const { showCalendarSettings } = await load();
    showCalendarSettings(
      { ...SAVED, calendarHue: 0, calendarHue2: 40, calendarTheme: "light", calendarUseAppColors: false },
      APP,
    );
    expect(controls.calendarHueRange.value).toBe("0");
    expect(controls.calendarHue2Range.value).toBe("40");
    expect(controls.calendarHueRange.disabled).toBe(false);
    expect(controls.calendarHue2Range.disabled).toBe(false);
    expect(controls.calendarAppColorsCheckbox.checked).toBe(false);
    expect(controls.calendarThemeSelect.value).toBe("light");
    const palette = cardPalette({ hue: 0, hue2: 40, theme: "light" });
    expect(controls.calendarSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.calendarSwatch2.style.background).toBe(palette["--accent-2"]);
  });

  it("shows the colours of the app and locks the sliders while the card follows the app", async () => {
    const { showCalendarSettings, readCalendarStyle } = await load();
    showCalendarSettings(
      { ...SAVED, calendarHue: 0, calendarHue2: 40, calendarTheme: "light", calendarUseAppColors: true },
      APP,
    );
    expect(controls.calendarAppColorsCheckbox.checked).toBe(true);
    expect(readCalendarStyle()).toEqual({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(controls.calendarHueRange.disabled).toBe(true);
    expect(controls.calendarHue2Range.disabled).toBe(true);
    const palette = cardPalette({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(controls.calendarSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.calendarSwatch2.style.background).toBe(palette["--accent-2"]);
  });
});

describe("readCalendarSavedStyle", () => {
  it("saves the user's own colours while the colours of the app are shown, and the theme", async () => {
    const { showCalendarSettings, readCalendarSavedStyle } = await load();
    showCalendarSettings(
      { ...SAVED, calendarHue: 7, calendarHue2: 40, calendarTheme: "light", calendarUseAppColors: true },
      APP,
    );
    expect(readCalendarSavedStyle()).toEqual({ hue: 7, hue2: 40, theme: "light" });
  });

  it("saves what the slider shows while the card does not follow the app", async () => {
    const { showCalendarSettings, readCalendarSavedStyle } = await load();
    showCalendarSettings(
      { ...SAVED, calendarHue: 7, calendarHue2: 40, calendarTheme: "dark", calendarUseAppColors: false },
      APP,
    );
    controls.calendarHueRange.value = "99";
    controls.calendarHue2Range.value = "98";
    expect(readCalendarSavedStyle()).toEqual({ hue: 99, hue2: 98, theme: "dark" });
  });
});

describe("syncCalendarColors and readCalendarFollowsApp", () => {
  it("follows the app while the box is ticked and brings the own colours back when it is not", async () => {
    const { showCalendarSettings, syncCalendarColors, readCalendarStyle, readCalendarFollowsApp } =
      await load();
    showCalendarSettings(
      { ...SAVED, calendarHue: 7, calendarHue2: 40, calendarTheme: "dark", calendarUseAppColors: false },
      APP,
    );
    expect(readCalendarFollowsApp()).toBe(false);

    controls.calendarAppColorsCheckbox.checked = true;
    expect(readCalendarFollowsApp()).toBe(true);
    syncCalendarColors(APP);
    expect(readCalendarStyle()).toMatchObject({ hue: APP.primary, hue2: APP.secondary });
    syncCalendarColors({ primary: 1, secondary: 2 });
    expect(readCalendarStyle()).toMatchObject({ hue: 1, hue2: 2 });

    controls.calendarAppColorsCheckbox.checked = false;
    syncCalendarColors({ primary: 1, secondary: 2 });
    expect(readCalendarStyle()).toMatchObject({ hue: 7, hue2: 40 });
    expect(controls.calendarHueRange.disabled).toBe(false);
    expect(controls.calendarHue2Range.disabled).toBe(false);
  });
});

describe("readCalendarSettings", () => {
  it("returns what was shown, with the user's own colours while the app colours are shown", async () => {
    const { showCalendarSettings, readCalendarSettings } = await load();
    showCalendarSettings(SAVED, APP);
    expect(showCalendarList).toHaveBeenLastCalledWith(SAVED.calendarList);
    expect(readCalendarSettings()).toEqual(SAVED);
  });
});
