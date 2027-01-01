import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    appPrimaryRange: { value: "", disabled: false },
    appPrimarySwatch: { style: { background: "" } },
    appSecondaryRange: { value: "", disabled: false },
    appSecondarySwatch: { style: { background: "" } },
    appWindowColorsCheckbox: { checked: false },
    appColorCycleCheckbox: { checked: false },
    appRoot: {
      style: {
        properties: new Map<string, string>(),
        setProperty(name: string, value: string) {
          this.properties.set(name, value);
        },
      },
    },
  },
}));

vi.mock("./elements", () => controls);

import type * as AppThemeForm from "./appThemeForm";
import { APP_DEFAULT_STYLE, appPalette } from "../shared/appearance/appTheme";
import { COLOR_CYCLE_COMPLEMENT, COLOR_CYCLE_STEP_MS, cycleStyle } from "../shared/appearance/colorCycle";
import { windowColorStyle } from "../shared/appearance/windowColors";

/** The moment the colour cycle tests start at. */
const START = 1_800_000_000_000;

/** A Windows blue and its colours in the app. */
const BLUE = "0078D4FF";
const BLUE_STYLE = windowColorStyle(BLUE);

/**
 * The module with fresh state (it remembers the accent colour and the user's own colours).
 * @returns the module's exports
 */
async function load(): Promise<typeof AppThemeForm> {
  vi.resetModules();
  return import("./appThemeForm");
}

beforeEach(() => {
  controls.appPrimaryRange.value = "40";
  controls.appSecondaryRange.value = "200";
  controls.appPrimaryRange.disabled = false;
  controls.appSecondaryRange.disabled = false;
  controls.appPrimarySwatch.style.background = "";
  controls.appSecondarySwatch.style.background = "";
  controls.appWindowColorsCheckbox.checked = false;
  controls.appColorCycleCheckbox.checked = false;
  controls.appRoot.style.properties.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("readAppStyle", () => {
  it("reads the two sliders", async () => {
    const { readAppStyle } = await load();
    expect(readAppStyle()).toEqual({ primary: 40, secondary: 200 });
  });

  it("replaces an unreadable slider with its own default and keeps the other", async () => {
    const { readAppStyle } = await load();
    controls.appPrimaryRange.value = "999";
    controls.appSecondaryRange.value = "7";
    expect(readAppStyle()).toEqual({ primary: APP_DEFAULT_STYLE.primary, secondary: 7 });
    controls.appPrimaryRange.value = "3";
    controls.appSecondaryRange.value = "bogus";
    expect(readAppStyle()).toEqual({ primary: 3, secondary: APP_DEFAULT_STYLE.secondary });
  });
});

describe("applyAppTheme", () => {
  it("sets every colour of the palette on the root element", async () => {
    const { applyAppTheme } = await load();
    applyAppTheme();
    expect(Object.fromEntries(controls.appRoot.style.properties)).toEqual(
      appPalette({ primary: 40, secondary: 200 }),
    );
  });

  it("paints each swatch in the accent colour of its own slider", async () => {
    const { applyAppTheme } = await load();
    applyAppTheme();
    const palette = appPalette({ primary: 40, secondary: 200 });
    expect(controls.appPrimarySwatch.style.background).toBe(palette["--primary"]);
    expect(controls.appSecondarySwatch.style.background).toBe(palette["--secondary"]);
  });
});

describe("showAppTheme without the Windows colours", () => {
  it("writes the saved positions, leaves the sliders free and paints the window and the swatches", async () => {
    const { showAppTheme, readUseWindowColors } = await load();
    showAppTheme({ primary: 0, secondary: 255 }, false, BLUE, null);
    expect(controls.appPrimaryRange.value).toBe("0");
    expect(controls.appSecondaryRange.value).toBe("255");
    expect(controls.appPrimaryRange.disabled).toBe(false);
    expect(controls.appSecondaryRange.disabled).toBe(false);
    expect(readUseWindowColors()).toBe(false);
    const palette = appPalette({ primary: 0, secondary: 255 });
    expect(controls.appRoot.style.properties.get("--secondary")).toBe(palette["--secondary"]);
    expect(controls.appPrimarySwatch.style.background).toBe(palette["--primary"]);
    expect(controls.appSecondarySwatch.style.background).toBe(palette["--secondary"]);
  });

  it("saves what the sliders show, also after the user moved them", async () => {
    const { showAppTheme, readAppSavedStyle } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, false, BLUE, null);
    expect(readAppSavedStyle()).toEqual({ primary: 10, secondary: 20 });
    controls.appPrimaryRange.value = "77";
    expect(readAppSavedStyle()).toEqual({ primary: 77, secondary: 20 });
  });
});

describe("showAppTheme with the Windows colours", () => {
  it("shows the colours of Windows, locks the sliders and paints the window with them", async () => {
    const { showAppTheme, readAppStyle, readUseWindowColors } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, true, BLUE, null);
    expect(readUseWindowColors()).toBe(true);
    expect(readAppStyle()).toEqual(BLUE_STYLE);
    expect(controls.appPrimaryRange.disabled).toBe(true);
    expect(controls.appSecondaryRange.disabled).toBe(true);
    expect(controls.appRoot.style.properties.get("--primary")).toBe(appPalette(BLUE_STYLE)["--primary"]);
  });

  it("still saves the user's own colours and not the ones of Windows", async () => {
    const { showAppTheme, readAppSavedStyle } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, true, BLUE, null);
    expect(readAppSavedStyle()).toEqual({ primary: 10, secondary: 20 });
  });

  it("shows the default colours for a grey accent colour and for none", async () => {
    const { showAppTheme, readAppStyle } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, true, "3F3F3FFF", null);
    expect(readAppStyle()).toEqual(APP_DEFAULT_STYLE);
    showAppTheme({ primary: 10, secondary: 20 }, true, null, null);
    expect(readAppStyle()).toEqual(APP_DEFAULT_STYLE);
  });
});

describe("windowColorsToggled", () => {
  it("switches between the colours of Windows and the own ones, and tells the listeners each time", async () => {
    const { showAppTheme, windowColorsToggled, readAppStyle, onAppStyleChange } = await load();
    const listener = vi.fn();
    onAppStyleChange(listener);
    showAppTheme({ primary: 10, secondary: 20 }, false, BLUE, null);
    expect(listener).not.toHaveBeenCalled();

    controls.appWindowColorsCheckbox.checked = true;
    windowColorsToggled();
    expect(readAppStyle()).toEqual(BLUE_STYLE);
    expect(controls.appPrimaryRange.disabled).toBe(true);
    expect(listener).toHaveBeenLastCalledWith(BLUE_STYLE, false);

    controls.appWindowColorsCheckbox.checked = false;
    windowColorsToggled();
    expect(readAppStyle()).toEqual({ primary: 10, secondary: 20 });
    expect(controls.appPrimaryRange.disabled).toBe(false);
    expect(listener).toHaveBeenLastCalledWith({ primary: 10, secondary: 20 }, false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("restores the colours picked just before the box was ticked", async () => {
    const { showAppTheme, windowColorsToggled, readAppStyle, readAppSavedStyle } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, false, BLUE, null);
    controls.appPrimaryRange.value = "99";
    controls.appWindowColorsCheckbox.checked = true;
    windowColorsToggled();
    expect(readAppSavedStyle()).toEqual({ primary: 99, secondary: 20 });
    controls.appWindowColorsCheckbox.checked = false;
    windowColorsToggled();
    expect(readAppStyle()).toEqual({ primary: 99, secondary: 20 });
  });
});

describe("setWindowAccent", () => {
  it("does nothing visible while the Windows colours are off", async () => {
    const { showAppTheme, setWindowAccent, readAppStyle, onAppStyleChange } = await load();
    const listener = vi.fn();
    onAppStyleChange(listener);
    showAppTheme({ primary: 10, secondary: 20 }, false, null, null);
    setWindowAccent(BLUE);
    expect(readAppStyle()).toEqual({ primary: 10, secondary: 20 });
    expect(listener).not.toHaveBeenCalled();
  });

  it("remembers the new accent colour for the moment the box is ticked", async () => {
    const { showAppTheme, setWindowAccent, windowColorsToggled, readAppStyle } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, false, null, null);
    setWindowAccent(BLUE);
    controls.appWindowColorsCheckbox.checked = true;
    windowColorsToggled();
    expect(readAppStyle()).toEqual(BLUE_STYLE);
  });

  it("recolours the window and tells the listeners while the Windows colours are on", async () => {
    const { showAppTheme, setWindowAccent, readAppStyle, onAppStyleChange } = await load();
    const listener = vi.fn();
    onAppStyleChange(listener);
    showAppTheme({ primary: 10, secondary: 20 }, true, null, null);
    setWindowAccent(BLUE);
    expect(readAppStyle()).toEqual(BLUE_STYLE);
    expect(controls.appRoot.style.properties.get("--primary")).toBe(appPalette(BLUE_STYLE)["--primary"]);
    expect(listener).toHaveBeenCalledWith(BLUE_STYLE, false);
  });

  it("keeps the own colours safe through accent changes", async () => {
    const { showAppTheme, setWindowAccent, readAppSavedStyle } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, true, null, null);
    setWindowAccent(BLUE);
    setWindowAccent("FF0000FF");
    expect(readAppSavedStyle()).toEqual({ primary: 10, secondary: 20 });
  });
});

describe("resetAppColors", () => {
  it("turns the Windows colours off and restores the default colours", async () => {
    const { showAppTheme, resetAppColors, readAppStyle, readAppSavedStyle, readUseWindowColors } =
      await load();
    showAppTheme({ primary: 10, secondary: 20 }, true, BLUE, null);
    resetAppColors();
    expect(readUseWindowColors()).toBe(false);
    expect(readAppStyle()).toEqual(APP_DEFAULT_STYLE);
    expect(readAppSavedStyle()).toEqual(APP_DEFAULT_STYLE);
    expect(controls.appPrimaryRange.disabled).toBe(false);
    expect(controls.appSecondaryRange.disabled).toBe(false);
    expect(controls.appRoot.style.properties.get("--primary")).toBe(
      appPalette(APP_DEFAULT_STYLE)["--primary"],
    );
  });

  it("also restores the defaults when the Windows colours were off, and tells the listeners", async () => {
    const { showAppTheme, resetAppColors, readAppStyle, onAppStyleChange } = await load();
    const listener = vi.fn();
    onAppStyleChange(listener);
    showAppTheme({ primary: 10, secondary: 20 }, false, BLUE, null);
    resetAppColors();
    expect(readAppStyle()).toEqual(APP_DEFAULT_STYLE);
    expect(listener).toHaveBeenCalledWith(APP_DEFAULT_STYLE, false);
  });

  it("keeps the Windows colours off afterwards, so an accent change does not bring them back", async () => {
    const { showAppTheme, resetAppColors, setWindowAccent, readAppStyle } = await load();
    showAppTheme({ primary: 10, secondary: 20 }, true, BLUE, null);
    resetAppColors();
    setWindowAccent("FF0000FF");
    expect(readAppStyle()).toEqual(APP_DEFAULT_STYLE);
  });
});

/**
 * The module with the clock stopped at START (the cycle runs on the wall clock and on timers).
 * @returns the module's exports
 */
async function loadAtStart(): Promise<typeof AppThemeForm> {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  return load();
}

describe("the colour cycle", () => {
  it("is off after the settings were shown without a start time", async () => {
    const { showAppTheme, readColorCycleSince } = await loadAtStart();
    showAppTheme({ primary: 10, secondary: 20 }, false, null, null);
    expect(readColorCycleSince()).toBeNull();
    expect(controls.appColorCycleCheckbox.checked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("continues where it was when the settings are shown: the colours follow from the start time", async () => {
    const { showAppTheme, readAppStyle, readAppSavedStyle, readColorCycleSince } = await loadAtStart();
    showAppTheme({ primary: 10, secondary: 20 }, false, null, START - 5 * COLOR_CYCLE_STEP_MS);
    expect(readColorCycleSince()).toBe(START - 5 * COLOR_CYCLE_STEP_MS);
    expect(controls.appColorCycleCheckbox.checked).toBe(true);
    expect(readAppStyle()).toEqual({ primary: 15, secondary: 15 + COLOR_CYCLE_COMPLEMENT });
    expect(controls.appPrimaryRange.disabled).toBe(true);
    expect(controls.appSecondaryRange.disabled).toBe(true);
    expect(controls.appRoot.style.properties.get("--primary")).toBe(
      appPalette({ primary: 15, secondary: 15 + COLOR_CYCLE_COMPLEMENT })["--primary"],
    );
    expect(readAppSavedStyle()).toEqual({ primary: 10, secondary: 20 });
  });

  it("wins over the Windows colours when settings with both are shown", async () => {
    const { showAppTheme, readAppStyle, readUseWindowColors } = await loadAtStart();
    showAppTheme({ primary: 10, secondary: 20 }, true, BLUE, START);
    expect(readUseWindowColors()).toBe(false);
    expect(readAppStyle().primary).toBe(10);
  });

  it("moves one step every second, moves the sliders and tells the cards", async () => {
    const { showAppTheme, readAppStyle, onAppStyleChange } = await loadAtStart();
    const listener = vi.fn();
    onAppStyleChange(listener);
    showAppTheme({ primary: 250, secondary: 20 }, false, null, START);
    expect(listener).not.toHaveBeenCalled();

    vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS + 1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(readAppStyle()).toEqual(cycleStyle(250, START, START + COLOR_CYCLE_STEP_MS));
    expect(controls.appPrimaryRange.value).toBe("251");

    vi.advanceTimersByTime(7 * COLOR_CYCLE_STEP_MS);
    expect(listener).toHaveBeenCalledTimes(8);
    // 250 + 8 steps wrapped around the end of the colour wheel.
    expect(readAppStyle().primary).toBe(2);
    expect(listener).toHaveBeenLastCalledWith(readAppStyle(), true);
  });

  it("starts at the colour on the slider when the box is ticked, and takes the Windows colours off", async () => {
    const { showAppTheme, colorCycleToggled, readAppStyle, readColorCycleSince, onAppStyleChange } =
      await loadAtStart();
    const listener = vi.fn();
    showAppTheme({ primary: 10, secondary: 20 }, true, BLUE, null);
    onAppStyleChange(listener);

    controls.appColorCycleCheckbox.checked = true;
    colorCycleToggled();
    expect(readColorCycleSince()).toBe(START);
    expect(controls.appWindowColorsCheckbox.checked).toBe(false);
    expect(readAppStyle()).toEqual({ primary: 10, secondary: 10 + COLOR_CYCLE_COMPLEMENT });
    expect(controls.appPrimaryRange.disabled).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3 * COLOR_CYCLE_STEP_MS + 1);
    expect(readAppStyle().primary).toBe(13);
  });

  it("starts at the colour the user just picked, also when the sliders were never loaded from settings", async () => {
    const { colorCycleToggled, readAppStyle } = await loadAtStart();
    controls.appColorCycleCheckbox.checked = true;
    colorCycleToggled();
    expect(readAppStyle()).toEqual({ primary: 40, secondary: 40 + COLOR_CYCLE_COMPLEMENT });
  });

  it("leaves the Windows colours on when the box of the cycle is cleared", async () => {
    const { colorCycleToggled } = await loadAtStart();
    controls.appColorCycleCheckbox.checked = false;
    controls.appWindowColorsCheckbox.checked = true;
    colorCycleToggled();
    expect(controls.appWindowColorsCheckbox.checked).toBe(true);
  });

  it("gives the own colours back, unlocks the sliders and stops the timer when the box is cleared", async () => {
    const { showAppTheme, colorCycleToggled, readAppStyle, readColorCycleSince, onAppStyleChange } =
      await loadAtStart();
    const listener = vi.fn();
    showAppTheme({ primary: 10, secondary: 20 }, false, null, START);
    onAppStyleChange(listener);
    vi.advanceTimersByTime(2 * COLOR_CYCLE_STEP_MS + 1);
    listener.mockClear();

    controls.appColorCycleCheckbox.checked = false;
    colorCycleToggled();
    expect(readColorCycleSince()).toBeNull();
    expect(readAppStyle()).toEqual({ primary: 10, secondary: 20 });
    expect(controls.appPrimaryRange.disabled).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ primary: 10, secondary: 20 }, false);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(10 * COLOR_CYCLE_STEP_MS);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("never runs two timers, however often it is turned on", async () => {
    const { showAppTheme, colorCycleToggled, onAppStyleChange } = await loadAtStart();
    const listener = vi.fn();
    showAppTheme({ primary: 10, secondary: 20 }, false, null, null);
    onAppStyleChange(listener);
    controls.appColorCycleCheckbox.checked = true;
    colorCycleToggled();
    colorCycleToggled();
    expect(vi.getTimerCount()).toBe(1);
    listener.mockClear();

    vi.advanceTimersByTime(COLOR_CYCLE_STEP_MS + 1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("is ended by ticking the Windows colours, which then show", async () => {
    const { showAppTheme, windowColorsToggled, readAppStyle, readColorCycleSince } = await loadAtStart();
    showAppTheme({ primary: 10, secondary: 20 }, false, BLUE, START);

    controls.appWindowColorsCheckbox.checked = true;
    windowColorsToggled();
    expect(readColorCycleSince()).toBeNull();
    expect(controls.appColorCycleCheckbox.checked).toBe(false);
    expect(readAppStyle()).toEqual(BLUE_STYLE);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is not ended by clearing the Windows colours", async () => {
    const { showAppTheme, windowColorsToggled, readColorCycleSince } = await loadAtStart();
    showAppTheme({ primary: 10, secondary: 20 }, false, BLUE, START);
    controls.appWindowColorsCheckbox.checked = false;
    windowColorsToggled();
    expect(readColorCycleSince()).toBe(START);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("is ended by restoring the default colours", async () => {
    const { showAppTheme, resetAppColors, readAppStyle, readColorCycleSince } = await loadAtStart();
    showAppTheme({ primary: 10, secondary: 20 }, false, null, START);
    resetAppColors();
    expect(readColorCycleSince()).toBeNull();
    expect(controls.appColorCycleCheckbox.checked).toBe(false);
    expect(readAppStyle()).toEqual(APP_DEFAULT_STYLE);
    expect(controls.appPrimaryRange.disabled).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the own colours safe while it runs, so they can be saved", async () => {
    const { showAppTheme, readAppSavedStyle } = await loadAtStart();
    showAppTheme({ primary: 10, secondary: 20 }, false, null, START);
    vi.advanceTimersByTime(5 * COLOR_CYCLE_STEP_MS + 1);
    expect(readAppSavedStyle()).toEqual({ primary: 10, secondary: 20 });
  });
});

describe("notifyAppStyleChange", () => {
  it("hands every listener the colours the sliders show", async () => {
    const { notifyAppStyleChange, onAppStyleChange } = await load();
    const first = vi.fn();
    const second = vi.fn();
    onAppStyleChange(first);
    onAppStyleChange(second);
    notifyAppStyleChange();
    expect(first).toHaveBeenCalledWith({ primary: 40, secondary: 200 }, false);
    expect(second).toHaveBeenCalledWith({ primary: 40, secondary: 200 }, false);
  });
});
