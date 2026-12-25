import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    uptimekumaUrlInput: { value: "" },
    uptimekumaAppColorsCheckbox: { checked: false },
    uptimekumaHueRange: { value: "", disabled: false },
    uptimekumaHue2Range: { value: "", disabled: false },
    uptimekumaThemeSelect: { value: "" },
    uptimekumaSwatch: { style: { background: "" } },
    uptimekumaSwatch2: { style: { background: "" } },
  },
}));

vi.mock("./elements", () => controls);

import { cardPalette } from "../../../sourcekit/cardPalette";
import { UPTIMEKUMA_DEFAULT_STYLE } from "../model";
import type { UptimekumaSettings } from "../settings";
import { readUptimekumaSettings, showUptimekumaSettings, uptimekumaColors } from "./form";

const APP = { primary: 150, secondary: 60 };
const SAVED: UptimekumaSettings = {
  uptimekumaUrl: "http://192.168.1.10:3001/status/home",
  uptimekumaHue: 5,
  uptimekumaHue2: 6,
  uptimekumaTheme: "light",
  uptimekumaUseAppColors: true,
};

beforeEach(() => showUptimekumaSettings(SAVED, APP));

describe("the saved settings in the form", () => {
  it("come back as they were shown, with the user's own colours while the app colours are shown", () => {
    expect(controls.uptimekumaUrlInput.value).toBe(SAVED.uptimekumaUrl);
    expect(controls.uptimekumaAppColorsCheckbox.checked).toBe(true);
    expect(uptimekumaColors.shown()).toEqual({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(readUptimekumaSettings()).toEqual(SAVED);
  });

  it("show the user's own colours when the card does not follow the app", () => {
    const own = { ...SAVED, uptimekumaUseAppColors: false };
    showUptimekumaSettings(own, APP);
    expect(controls.uptimekumaHueRange).toEqual({ value: "5", disabled: false });
    expect(controls.uptimekumaHue2Range).toEqual({ value: "6", disabled: false });
    expect(controls.uptimekumaThemeSelect.value).toBe("light");
    const palette = cardPalette({ hue: 5, hue2: 6, theme: "light" });
    expect(controls.uptimekumaSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.uptimekumaSwatch2.style.background).toBe(palette["--accent-2"]);
    expect(readUptimekumaSettings()).toEqual(own);
  });

  it("keep the address as typed, without the spaces around it", () => {
    controls.uptimekumaUrlInput.value = "  Kuma.example/status/Home ";
    expect(readUptimekumaSettings().uptimekumaUrl).toBe("Kuma.example/status/Home");
  });

  it("fall back to the default look for unreadable values", () => {
    controls.uptimekumaHueRange.value = "999";
    controls.uptimekumaHue2Range.value = "-3";
    controls.uptimekumaThemeSelect.value = "neon";
    expect(uptimekumaColors.shown()).toEqual(UPTIMEKUMA_DEFAULT_STYLE);
  });
});
