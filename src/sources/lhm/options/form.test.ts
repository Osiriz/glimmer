import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    lhmHistoryCheckbox: { checked: false },
    lhmHostInput: { value: "" },
    lhmPortInput: { value: "" },
    lhmAppColorsCheckbox: { checked: false },
    lhmHueRange: { value: "", disabled: false },
    lhmHue2Range: { value: "", disabled: false },
    lhmThemeSelect: { value: "" },
    lhmLoginHint: { textContent: "" },
    lhmSwatch: { style: { background: "" } },
    lhmSwatch2: { style: { background: "" } },
  },
}));

vi.mock("./elements", () => controls);

import type * as LhmForm from "./form";
import type { LhmSettings } from "../settings";
import { cardPalette } from "../../../sourcekit/cardPalette";

const APP = { primary: 150, secondary: 60 };
const SAVED: LhmSettings = {
  lhmHost: "localhost",
  lhmPort: 8085,
  lhmHue: 5,
  lhmHue2: 6,
  lhmTheme: "dark",
  lhmConfigured: true,
  lhmLayout: ["ram", "cpu"],
  lhmHistory: true,
  lhmUseAppColors: true,
};

/**
 * The module with fresh state (it remembers the user's own colour).
 * @returns the module's exports
 */
async function load(): Promise<typeof LhmForm> {
  vi.resetModules();
  return import("./form");
}

beforeEach(() => {
  controls.lhmHostInput.value = "localhost";
  controls.lhmPortInput.value = "8085";
  controls.lhmHueRange.value = "132";
  controls.lhmHueRange.disabled = false;
  controls.lhmHue2Range.value = "5";
  controls.lhmHue2Range.disabled = false;
  controls.lhmAppColorsCheckbox.checked = false;
  controls.lhmThemeSelect.value = "dark";
  controls.lhmLoginHint.textContent = "";
  controls.lhmSwatch.style.background = "";
  controls.lhmSwatch2.style.background = "";
});

describe("readLhmPort", () => {
  it("reads the port and falls back to the default for unusable text", async () => {
    const { readLhmPort } = await load();
    expect(readLhmPort()).toBe(8085);
    controls.lhmPortInput.value = "9000";
    expect(readLhmPort()).toBe(9000);
    for (const text of ["", "0", "65536", "80.5", "abc", "0x50", "1e3", "+80"]) {
      controls.lhmPortInput.value = text;
      expect(readLhmPort()).toBe(8085);
    }
  });
});

describe("lhmOrigin", () => {
  it("builds the origin from host and port, null for unusable input", async () => {
    const { lhmOrigin } = await load();
    expect(lhmOrigin()).toBe("http://localhost:8085");
    controls.lhmPortInput.value = " ";
    expect(lhmOrigin()).toBeNull();
    controls.lhmPortInput.value = "70000";
    expect(lhmOrigin()).toBeNull();
    controls.lhmPortInput.value = "0x50";
    expect(lhmOrigin()).toBeNull();
    controls.lhmPortInput.value = "8085";
    controls.lhmHostInput.value = "https://x/lhm";
    expect(lhmOrigin()).toBeNull();
  });
});

describe("readLhmStyle", () => {
  it("reads slider and theme, with defaults for unreadable values", async () => {
    const { readLhmStyle } = await load();
    controls.lhmHueRange.value = "10";
    controls.lhmHue2Range.value = "40";
    controls.lhmThemeSelect.value = "light";
    expect(readLhmStyle()).toEqual({ hue: 10, hue2: 40, theme: "light" });
    controls.lhmHueRange.value = "999";
    controls.lhmHue2Range.value = "-3";
    controls.lhmThemeSelect.value = "neon";
    expect(readLhmStyle()).toEqual({ hue: 132, hue2: 5, theme: "dark" });
  });
});

describe("showLhmSettings", () => {
  it("writes the saved values, paints the swatch and updates the login hint", async () => {
    const { showLhmSettings } = await load();
    showLhmSettings(
      {
        ...SAVED,
        lhmHost: "192.168.1.20",
        lhmPort: 9000,
        lhmHue: 0,
        lhmHue2: 40,
        lhmTheme: "light",
        lhmUseAppColors: false,
      },
      APP,
    );
    expect(controls.lhmHostInput.value).toBe("192.168.1.20");
    expect(controls.lhmPortInput.value).toBe("9000");
    expect(controls.lhmHueRange.value).toBe("0");
    expect(controls.lhmHue2Range.value).toBe("40");
    expect(controls.lhmHueRange.disabled).toBe(false);
    expect(controls.lhmHue2Range.disabled).toBe(false);
    expect(controls.lhmAppColorsCheckbox.checked).toBe(false);
    expect(controls.lhmThemeSelect.value).toBe("light");
    const palette = cardPalette({ hue: 0, hue2: 40, theme: "light" });
    expect(controls.lhmSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.lhmSwatch2.style.background).toBe(palette["--accent-2"]);
    expect(controls.lhmLoginHint.textContent).not.toBe("");
  });

  it("shows the colours of the app and locks the sliders while the card follows the app", async () => {
    const { showLhmSettings, readLhmStyle } = await load();
    showLhmSettings(
      {
        ...SAVED,
        lhmHost: "localhost",
        lhmPort: 8085,
        lhmHue: 0,
        lhmHue2: 40,
        lhmTheme: "light",
        lhmUseAppColors: true,
      },
      APP,
    );
    expect(controls.lhmAppColorsCheckbox.checked).toBe(true);
    expect(readLhmStyle()).toEqual({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(controls.lhmHueRange.disabled).toBe(true);
    expect(controls.lhmHue2Range.disabled).toBe(true);
    const palette = cardPalette({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(controls.lhmSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.lhmSwatch2.style.background).toBe(palette["--accent-2"]);
  });
});

describe("readLhmSavedStyle", () => {
  it("saves the user's own colours while the colours of the app are shown, and the theme", async () => {
    const { showLhmSettings, readLhmSavedStyle } = await load();
    showLhmSettings(
      {
        ...SAVED,
        lhmHost: "localhost",
        lhmPort: 8085,
        lhmHue: 7,
        lhmHue2: 40,
        lhmTheme: "light",
        lhmUseAppColors: true,
      },
      APP,
    );
    expect(readLhmSavedStyle()).toEqual({ hue: 7, hue2: 40, theme: "light" });
  });

  it("saves what the slider shows while the card does not follow the app", async () => {
    const { showLhmSettings, readLhmSavedStyle } = await load();
    showLhmSettings(
      {
        ...SAVED,
        lhmHost: "localhost",
        lhmPort: 8085,
        lhmHue: 7,
        lhmHue2: 40,
        lhmTheme: "dark",
        lhmUseAppColors: false,
      },
      APP,
    );
    controls.lhmHueRange.value = "99";
    controls.lhmHue2Range.value = "98";
    expect(readLhmSavedStyle()).toEqual({ hue: 99, hue2: 98, theme: "dark" });
  });
});

describe("syncLhmColors and readLhmFollowsApp", () => {
  it("follows the app while the box is ticked and brings the own colours back when it is not", async () => {
    const { showLhmSettings, syncLhmColors, readLhmStyle, readLhmFollowsApp } = await load();
    showLhmSettings(
      {
        ...SAVED,
        lhmHost: "localhost",
        lhmPort: 8085,
        lhmHue: 7,
        lhmHue2: 40,
        lhmTheme: "dark",
        lhmUseAppColors: false,
      },
      APP,
    );
    expect(readLhmFollowsApp()).toBe(false);

    controls.lhmAppColorsCheckbox.checked = true;
    expect(readLhmFollowsApp()).toBe(true);
    syncLhmColors(APP);
    expect(readLhmStyle()).toMatchObject({ hue: APP.primary, hue2: APP.secondary });
    syncLhmColors({ primary: 1, secondary: 2 });
    expect(readLhmStyle()).toMatchObject({ hue: 1, hue2: 2 });

    controls.lhmAppColorsCheckbox.checked = false;
    syncLhmColors({ primary: 1, secondary: 2 });
    expect(readLhmStyle()).toMatchObject({ hue: 7, hue2: 40 });
    expect(controls.lhmHueRange.disabled).toBe(false);
    expect(controls.lhmHue2Range.disabled).toBe(false);
  });
});

describe("updateLhmSwatch", () => {
  it("paints the swatch in the accent colour of the picked look", async () => {
    const { updateLhmSwatch } = await load();
    updateLhmSwatch();
    const palette = cardPalette({ hue: 132, hue2: 5, theme: "dark" });
    expect(controls.lhmSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.lhmSwatch2.style.background).toBe(palette["--accent-2"]);
  });
});

describe("updateLhmLoginHint", () => {
  it("warns only for another PC over plain http", async () => {
    const { updateLhmLoginHint } = await load();
    updateLhmLoginHint();
    expect(controls.lhmLoginHint.textContent).toBe("");
    controls.lhmHostInput.value = "  ";
    updateLhmLoginHint();
    expect(controls.lhmLoginHint.textContent).toBe("");
    for (const host of ["pc.local", "http://pc.local"]) {
      controls.lhmHostInput.value = host;
      updateLhmLoginHint();
      expect(controls.lhmLoginHint.textContent).not.toBe("");
    }
    for (const host of ["https://pc.local", "http://localhost/"]) {
      controls.lhmHostInput.value = host;
      updateLhmLoginHint();
      expect(controls.lhmLoginHint.textContent).toBe("");
    }
  });
});

describe("the port field with spaces around it", () => {
  it("ignores the spaces", async () => {
    const { lhmOrigin, readLhmPort } = await load();
    controls.lhmPortInput.value = " 9000 ";
    expect(readLhmPort()).toBe(9000);
    expect(lhmOrigin()).toBe("http://localhost:9000");
  });
});

describe("readLhmSettings", () => {
  it("returns what was shown, with the user's own colours while the app colours are shown", async () => {
    const { showLhmSettings, readLhmSettings } = await load();
    showLhmSettings(SAVED, APP);
    expect(controls.lhmHistoryCheckbox.checked).toBe(true);
    controls.lhmHostInput.value = " localhost ";
    expect(readLhmSettings()).toEqual(SAVED);
  });
});

describe("isLhmOffered", () => {
  it("asks for one successful load and a usable address in the fields", async () => {
    const { showLhmSettings, isLhmOffered } = await load();
    showLhmSettings({ ...SAVED, lhmConfigured: false }, APP);
    expect(isLhmOffered()).toBe(false);
    showLhmSettings(SAVED, APP);
    expect(isLhmOffered()).toBe(true);
    controls.lhmPortInput.value = "0x50";
    expect(isLhmOffered()).toBe(false);
  });
});
