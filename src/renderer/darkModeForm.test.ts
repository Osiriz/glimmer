import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    canvas: { style: { filter: "" } },
    darkModeCheckbox: { checked: false },
    darkModeFromInput: { value: "" },
    darkModeToInput: { value: "" },
    darkModeTimes: { disabled: false },
  },
}));
const { now } = vi.hoisted(() => ({ now: { dark: false } }));

vi.mock("./elements", () => controls);
vi.mock("./sceneCore", () => ({ darkModeNow: () => now.dark }));

import { DARK_MODE_DEFAULT, DARK_PREVIEW_FILTER } from "../shared/display/darkMode";
import { darkModeChanged, readDarkMode, showDarkMode, updateDarkPreview } from "./darkModeForm";
import { state } from "./state";

beforeEach(() => {
  state.darkMode = DARK_MODE_DEFAULT;
  now.dark = false;
  controls.canvas.style.filter = "";
  controls.darkModeCheckbox.checked = false;
  controls.darkModeFromInput.value = "";
  controls.darkModeToInput.value = "";
  controls.darkModeTimes.disabled = false;
});

describe("readDarkMode", () => {
  it("reads the switch and the two times of the day", () => {
    controls.darkModeCheckbox.checked = true;
    controls.darkModeFromInput.value = "22:00";
    controls.darkModeToInput.value = "06:30";
    expect(readDarkMode()).toEqual({ enabled: true, from: 1320, to: 390 });
  });

  it("keeps the time a field had when it is empty or unfinished", () => {
    state.darkMode = { enabled: true, from: 600, to: 700 };
    controls.darkModeFromInput.value = "";
    controls.darkModeToInput.value = "25:00";
    expect(readDarkMode()).toEqual({ enabled: false, from: 600, to: 700 });
  });
});

describe("showDarkMode", () => {
  it("fills the controls, takes the setting over and enables the times only while the mode is on", () => {
    showDarkMode({ enabled: true, from: 1320, to: 390 });
    expect(controls.darkModeCheckbox.checked).toBe(true);
    expect(controls.darkModeFromInput.value).toBe("22:00");
    expect(controls.darkModeToInput.value).toBe("06:30");
    expect(controls.darkModeTimes.disabled).toBe(false);
    expect(state.darkMode).toEqual({ enabled: true, from: 1320, to: 390 });
    showDarkMode({ enabled: false, from: 0, to: 0 });
    expect(controls.darkModeTimes.disabled).toBe(true);
    expect(controls.darkModeFromInput.value).toBe("00:00");
  });

  it("updates the preview", () => {
    now.dark = true;
    showDarkMode({ enabled: true, from: 0, to: 0 });
    expect(controls.canvas.style.filter).toBe(DARK_PREVIEW_FILTER);
  });
});

describe("updateDarkPreview", () => {
  it("shows the preview without colour while the mode is active and in colour otherwise", () => {
    now.dark = true;
    updateDarkPreview();
    expect(controls.canvas.style.filter).toBe(DARK_PREVIEW_FILTER);
    updateDarkPreview();
    expect(controls.canvas.style.filter).toBe(DARK_PREVIEW_FILTER);
    now.dark = false;
    updateDarkPreview();
    expect(controls.canvas.style.filter).toBe("");
  });
});

describe("darkModeChanged", () => {
  it("takes what the controls show over and puts a time that is not valid back", () => {
    controls.darkModeCheckbox.checked = true;
    controls.darkModeFromInput.value = "21:15";
    controls.darkModeToInput.value = "";
    darkModeChanged();
    expect(state.darkMode).toEqual({ enabled: true, from: 1275, to: 0 });
    expect(controls.darkModeToInput.value).toBe("00:00");
    expect(controls.darkModeFromInput.value).toBe("21:15");
  });
});
