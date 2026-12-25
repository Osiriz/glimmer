import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    customapiSummary: { textContent: "" },
    customapiAppColorsCheckbox: { checked: false },
    customapiHueRange: { value: "", disabled: false },
    customapiHue2Range: { value: "", disabled: false },
    customapiThemeSelect: { value: "" },
    customapiSwatch: { style: { background: "" } },
    customapiSwatch2: { style: { background: "" } },
  },
}));

vi.mock("./elements", () => controls);

import type { CustomapiSettings } from "../settings";
import { setupSummary } from "../summary";
import { pathOf, valuesSetup } from "../testData";
import { customapiColors, readCustomapiSettings, showCustomapiSettings, showCustomapiSummary } from "./form";
import { customapiState } from "./state";

const APP = { primary: 150, secondary: 60 };
const SETUP = valuesSetup([{ label: "Power", path: pathOf("power"), display: { kind: "text" } }]);
const SAVED: CustomapiSettings = {
  customapiSetup: SETUP,
  customapiHue: 5,
  customapiHue2: 6,
  customapiTheme: "light",
  customapiUseAppColors: true,
};

beforeEach(() => {
  customapiState.hasConnection = false;
  showCustomapiSettings(SAVED, APP);
});

describe("the saved settings in the form", () => {
  it("come back as they were shown, with the user's own colours while the app colours are shown", () => {
    expect(customapiColors.shown()).toEqual({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(readCustomapiSettings()).toEqual(SAVED);
    const own = { ...SAVED, customapiUseAppColors: false };
    showCustomapiSettings(own, APP);
    expect(customapiColors.shown()).toEqual({ hue: 5, hue2: 6, theme: "light" });
    expect(readCustomapiSettings()).toEqual(own);
  });

  it("name the cards only while the address is stored: without it nothing is shown", () => {
    expect(controls.customapiSummary.textContent).toBe(setupSummary(null));
    customapiState.hasConnection = true;
    showCustomapiSummary();
    expect(controls.customapiSummary.textContent).toBe(setupSummary(SETUP));
  });
});
