import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls } = vi.hoisted(() => ({
  controls: {
    rssAppColorsCheckbox: { checked: false },
    rssHueRange: { value: "", disabled: false },
    rssHue2Range: { value: "", disabled: false },
    rssThemeSelect: { value: "" },
    rssPageSecondsSelect: { value: "" },
    rssSwatch: { style: { background: "" } },
    rssSwatch2: { style: { background: "" } },
  },
}));

vi.mock("./elements", () => controls);
const showRssFeeds = vi.hoisted(() => vi.fn());
vi.mock("./feedList", () => ({ showRssFeeds }));

import type * as RssForm from "./form";
import { cardPalette } from "../../../sourcekit/cardPalette";
import { RSS_DEFAULT_PAGE_SECONDS, RSS_DEFAULT_STYLE } from "../model";
import type { RssSettings } from "../settings";

const APP = { primary: 150, secondary: 60 };
const SAVED: RssSettings = {
  rssFeeds: ["https://a.example/feed"],
  rssHue: 5,
  rssHue2: 6,
  rssTheme: "dark",
  rssPageSeconds: 60,
  rssUseAppColors: true,
};

/**
 * The module with fresh state (it remembers the user's own colour).
 * @returns the module's exports
 */
async function load(): Promise<typeof RssForm> {
  vi.resetModules();
  return import("./form");
}

beforeEach(() => {
  controls.rssHueRange.value = "21";
  controls.rssHueRange.disabled = false;
  controls.rssHue2Range.value = "150";
  controls.rssHue2Range.disabled = false;
  controls.rssAppColorsCheckbox.checked = false;
  controls.rssThemeSelect.value = "dark";
  controls.rssPageSecondsSelect.value = "30";
  controls.rssSwatch.style.background = "";
  controls.rssSwatch2.style.background = "";
});

describe("readRssStyle", () => {
  it("reads slider and theme, with the RSS defaults for unreadable values", async () => {
    const { readRssStyle } = await load();
    controls.rssHueRange.value = "10";
    controls.rssHue2Range.value = "40";
    controls.rssThemeSelect.value = "light";
    expect(readRssStyle()).toEqual({ hue: 10, hue2: 40, theme: "light" });
    controls.rssHueRange.value = "999";
    controls.rssHue2Range.value = "-3";
    controls.rssThemeSelect.value = "neon";
    expect(readRssStyle()).toEqual(RSS_DEFAULT_STYLE);
  });
});

describe("readRssPageSeconds", () => {
  it("reads the three allowed times and falls back to the default", async () => {
    const { readRssPageSeconds } = await load();
    for (const seconds of [30, 60, 100]) {
      controls.rssPageSecondsSelect.value = String(seconds);
      expect(readRssPageSeconds()).toBe(seconds);
    }
    controls.rssPageSecondsSelect.value = "45";
    expect(readRssPageSeconds()).toBe(RSS_DEFAULT_PAGE_SECONDS);
    controls.rssPageSecondsSelect.value = "";
    expect(readRssPageSeconds()).toBe(RSS_DEFAULT_PAGE_SECONDS);
  });
});

describe("updateRssSwatch", () => {
  it("paints the swatch in the accent colour of the picked look", async () => {
    const { updateRssSwatch } = await load();
    updateRssSwatch();
    const palette = cardPalette(RSS_DEFAULT_STYLE);
    expect(controls.rssSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.rssSwatch2.style.background).toBe(palette["--accent-2"]);
  });
});

describe("showRssSettings", () => {
  it("writes the saved values and paints the swatch", async () => {
    const { showRssSettings } = await load();
    showRssSettings(
      { ...SAVED, rssHue: 0, rssHue2: 40, rssTheme: "light", rssPageSeconds: 100, rssUseAppColors: false },
      APP,
    );
    expect(controls.rssHueRange.value).toBe("0");
    expect(controls.rssHue2Range.value).toBe("40");
    expect(controls.rssHueRange.disabled).toBe(false);
    expect(controls.rssHue2Range.disabled).toBe(false);
    expect(controls.rssAppColorsCheckbox.checked).toBe(false);
    expect(controls.rssPageSecondsSelect.value).toBe("100");
    expect(controls.rssThemeSelect.value).toBe("light");
    const palette = cardPalette({ hue: 0, hue2: 40, theme: "light" });
    expect(controls.rssSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.rssSwatch2.style.background).toBe(palette["--accent-2"]);
  });

  it("shows the colours of the app and locks the sliders while the card follows the app", async () => {
    const { showRssSettings, readRssStyle } = await load();
    showRssSettings(
      { ...SAVED, rssHue: 0, rssHue2: 40, rssTheme: "light", rssPageSeconds: 100, rssUseAppColors: true },
      APP,
    );
    expect(controls.rssAppColorsCheckbox.checked).toBe(true);
    expect(readRssStyle()).toEqual({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(controls.rssHueRange.disabled).toBe(true);
    expect(controls.rssHue2Range.disabled).toBe(true);
    const palette = cardPalette({ hue: APP.primary, hue2: APP.secondary, theme: "light" });
    expect(controls.rssSwatch.style.background).toBe(palette["--accent"]);
    expect(controls.rssSwatch2.style.background).toBe(palette["--accent-2"]);
  });
});

describe("readRssSavedStyle", () => {
  it("saves the user's own colours while the colours of the app are shown, and the theme", async () => {
    const { showRssSettings, readRssSavedStyle } = await load();
    showRssSettings(
      { ...SAVED, rssHue: 7, rssHue2: 40, rssTheme: "light", rssPageSeconds: 30, rssUseAppColors: true },
      APP,
    );
    expect(readRssSavedStyle()).toEqual({ hue: 7, hue2: 40, theme: "light" });
  });

  it("saves what the slider shows while the card does not follow the app", async () => {
    const { showRssSettings, readRssSavedStyle } = await load();
    showRssSettings(
      { ...SAVED, rssHue: 7, rssHue2: 40, rssTheme: "dark", rssPageSeconds: 30, rssUseAppColors: false },
      APP,
    );
    controls.rssHueRange.value = "99";
    controls.rssHue2Range.value = "98";
    expect(readRssSavedStyle()).toEqual({ hue: 99, hue2: 98, theme: "dark" });
  });
});

describe("syncRssColors and readRssFollowsApp", () => {
  it("follows the app while the box is ticked and brings the own colours back when it is not", async () => {
    const { showRssSettings, syncRssColors, readRssStyle, readRssFollowsApp } = await load();
    showRssSettings(
      { ...SAVED, rssHue: 7, rssHue2: 40, rssTheme: "dark", rssPageSeconds: 30, rssUseAppColors: false },
      APP,
    );
    expect(readRssFollowsApp()).toBe(false);

    controls.rssAppColorsCheckbox.checked = true;
    expect(readRssFollowsApp()).toBe(true);
    syncRssColors(APP);
    expect(readRssStyle()).toMatchObject({ hue: APP.primary, hue2: APP.secondary });
    syncRssColors({ primary: 1, secondary: 2 });
    expect(readRssStyle()).toMatchObject({ hue: 1, hue2: 2 });

    controls.rssAppColorsCheckbox.checked = false;
    syncRssColors({ primary: 1, secondary: 2 });
    expect(readRssStyle()).toMatchObject({ hue: 7, hue2: 40 });
    expect(controls.rssHueRange.disabled).toBe(false);
    expect(controls.rssHue2Range.disabled).toBe(false);
  });
});

describe("readRssSettings", () => {
  it("returns what was shown, with the user's own colours while the app colours are shown", async () => {
    const { showRssSettings, readRssSettings } = await load();
    showRssSettings(SAVED, APP);
    expect(showRssFeeds).toHaveBeenLastCalledWith(SAVED.rssFeeds);
    expect(readRssSettings()).toEqual(SAVED);
  });
});
