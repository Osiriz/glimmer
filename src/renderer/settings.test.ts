import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { cardForm, controls, galleryBridge } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control. */
  class FakeControl {
    value = "";
    textContent = "";
    hidden = false;
    checked = false;
    dataset: Record<string, string> = {};
    options: Array<{ value: string }> = [];
  }
  const names = [
    "brightnessRange",
    "displayModelSelect",
    "brightnessReadout",
    "galleryCoverCheckbox",
    "galleryDurationSelect",
    "galleryFolderLabel",
    "galleryRow",
    "orientationSelect",
    "previewTitle",
    "previewUrlLabel",
    "refreshLabel",
    "refreshValue",
    "screenModeSelect",
    "telemetryRes",
    "weatherForm",
    "lhmForm",
    "rssForm",
    "calendarForm",
    "discordForm",
    "uptimekumaForm",
    "customapiForm",
    "mediaplayerForm",
    "clockForm",
    "websiteForm",
    "websiteUrlInput",
  ];
  return {
    controls: Object.fromEntries(names.map((name) => [name, new FakeControl()])) as Record<
      string,
      InstanceType<typeof FakeControl>
    >,
    // A form of the shared kind (sourcekit/options/cardForm.ts) with its saved settings.
    cardForm: <T>(saved: T) => ({ section: { hidden: false }, read: vi.fn(() => saved), show: vi.fn() }),
    galleryBridge: { useFolder: vi.fn() },
  };
});

vi.mock("./elements", () => ({
  ...controls,
  gallery: galleryBridge,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./gallery", () => ({
  drawGalleryImage: vi.fn(),
  prepareGallery: vi.fn(() => Promise.resolve()),
  showGalleryError: vi.fn(),
  showGalleryFolder: vi.fn(),
}));
vi.mock("./trayModes", () => ({ syncTrayModes: vi.fn() }));
vi.mock("../sources/weather/options/places", () => ({ showWeatherPlaces: vi.fn() }));
vi.mock("../sources/rss/options/form", () => ({
  readRssSettings: vi.fn(() => ({
    rssFeeds: ["https://a.example/feed"],
    rssHue: 30,
    rssHue2: 40,
    rssTheme: "light",
    rssPageSeconds: 60,
    rssUseAppColors: false,
  })),
  showRssSettings: vi.fn(),
}));
vi.mock("../sources/calendar/options/form", () => ({
  readCalendarSettings: vi.fn(() => ({
    calendarList: [{ id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" }],
    calendarHue: 31,
    calendarHue2: 41,
    calendarTheme: "light",
    calendarUseAppColors: false,
  })),
  showCalendarSettings: vi.fn(),
}));
vi.mock("../sources/uptimekuma/options/form", () => ({
  readUptimekumaSettings: vi.fn(() => ({
    uptimekumaUrl: "http://kuma.example/status/home",
    uptimekumaHue: 32,
    uptimekumaHue2: 42,
    uptimekumaTheme: "light",
    uptimekumaUseAppColors: false,
  })),
  showUptimekumaSettings: vi.fn(),
}));
vi.mock("../sources/customapi/options/form", () => ({
  readCustomapiSettings: vi.fn(() => ({ customapiCards: OWN_CARDS })),
  showCustomapiSettings: vi.fn(),
  showOwnCard: vi.fn(),
}));
vi.mock("../sources/discord/options/selects", () => ({ showDiscordSelection: vi.fn() }));
vi.mock("../sources/pihole/options/form", () => ({ piholeCardForm: cardForm({ piholeUrl: "pi.hole" }) }));
vi.mock("../sources/adguardhome/options/form", () => ({
  adguardhomeCardForm: cardForm({ adguardhomeUrl: "adguard.local" }),
}));
vi.mock("../sources/discord/options/elements", () => ({ ...controls }));
vi.mock("../sources/lhm/options/elements", () => ({ ...controls }));
vi.mock("../sources/mediaplayer/options/elements", () => ({ ...controls }));
vi.mock("../sources/clock/options/elements", () => ({ ...controls }));
vi.mock("../sources/rss/options/elements", () => ({ ...controls }));
vi.mock("../sources/calendar/options/elements", () => ({ ...controls }));
vi.mock("../sources/uptimekuma/options/elements", () => ({ ...controls }));
vi.mock("../sources/customapi/options/elements", () => ({ ...controls }));
vi.mock("../sources/steam/options/form", () => ({
  steamCardForm: cardForm({ steamId: "76561198000000000" }),
}));
vi.mock("../sources/openrouter/options/form", () => ({
  openrouterCardForm: cardForm({ openrouterBudget: "25" }),
}));
vi.mock("../sources/unraid/options/form", () => ({
  unraidCardForm: cardForm({ unraidUrl: "nas.local" }),
}));
vi.mock("../sources/weather/options/elements", () => ({ ...controls }));
vi.mock("./darkModeForm", () => ({ showDarkMode: vi.fn() }));
vi.mock("./appThemeForm", () => ({
  // What the window shows (the colours of Windows) differs from the user's own colours that are saved.
  readAppStyle: vi.fn(() => ({ primary: 150, secondary: 60 })),
  readAppSavedStyle: vi.fn(() => ({ primary: 90, secondary: 20 })),
  readUseWindowColors: vi.fn(() => true),
  readColorCycleSince: vi.fn(() => 1_800_000_000_000),
  showAppTheme: vi.fn(),
}));
vi.mock("../sources/clock/options/form", () => ({
  readClockSettings: vi.fn(() => ({
    clockHuePrimary: 40,
    clockHueSecondary: 200,
    clockMinimal: true,
    clockUseAppColors: false,
  })),
  showClockSettings: vi.fn(),
}));
vi.mock("../sources/lhm/options/form", () => ({
  readLhmSettings: vi.fn(() => ({
    lhmHost: "pc.local",
    lhmPort: 9000,
    lhmHue: 10,
    lhmHue2: 40,
    lhmTheme: "light",
    lhmConfigured: true,
    lhmLayout: ["ram", "cpu"],
    lhmHistory: true,
    lhmUseAppColors: true,
  })),
  showLhmSettings: vi.fn(),
  isLhmOffered: vi.fn(),
}));
vi.mock("./windowAccent", () => ({ loadWindowAccent: vi.fn(() => Promise.resolve("0078D4FF")) }));

import { BuiltInSourceSchema, DEFAULT_SETTINGS, SETTINGS_KEY } from "../shared/settings";
import type { AppSettings } from "../shared/settings";
import { customapiState } from "../sources/customapi/options/state";
import { ownCard } from "../sources/customapi/testData";
import { logger } from "./elements";
import { drawGalleryImage, prepareGallery, showGalleryError, showGalleryFolder } from "./gallery";
import {
  applyScreenModeUi,
  showRefreshRate,
  applySettings,
  loadSettings,
  loadSettingsRaw,
  saveSettings,
  updateMeta,
} from "./settings";
import { state } from "./state";
import { syncTrayModes } from "./trayModes";
import { showWeatherPlaces } from "../sources/weather/options/places";
import { showLhmSettings } from "../sources/lhm/options/form";
import { showCalendarSettings } from "../sources/calendar/options/form";
import { showCustomapiSettings, showOwnCard } from "../sources/customapi/options/form";
import { showUptimekumaSettings } from "../sources/uptimekuma/options/form";
import { showRssSettings } from "../sources/rss/options/form";
import { showDiscordSelection } from "../sources/discord/options/selects";
import { showClockSettings } from "../sources/clock/options/form";
import { showAppTheme } from "./appThemeForm";
import { showDarkMode } from "./darkModeForm";
import { steamCardForm } from "../sources/steam/options/form";
import { openrouterCardForm } from "../sources/openrouter/options/form";
import { unraidCardForm } from "../sources/unraid/options/form";
import { adguardhomeCardForm } from "../sources/adguardhome/options/form";
import { piholeCardForm } from "../sources/pihole/options/form";
import { weatherState } from "../sources/weather/options/state";
import { discordState } from "../sources/discord/options/state";
import { mediaplayerState } from "../sources/mediaplayer/options/state";

const OWN_CARDS = [ownCard("00000001", "Heating")];

const c = controls as Record<string, (typeof controls)[string]>;

/**
 * When a mock was first called, relative to the others.
 * @param fn the mock
 * @returns its first call's position in the global call order
 */
function first(fn: { mock: { invocationCallOrder: number[] } }): number {
  return fn.mock.invocationCallOrder[0]!;
}

/** An in-memory localStorage, optionally failing. */
class FakeStorage {
  readonly items = new Map<string, string>();
  failSet = false;
  failGet = false;

  /**
   * @param key the item key
   * @returns the stored text or null
   */
  getItem(key: string): string | null {
    if (this.failGet) throw new Error("denied");
    return this.items.get(key) ?? null;
  }

  /**
   * @param key the item key
   * @param value the text to store
   */
  setItem(key: string, value: string): void {
    if (this.failSet) throw new Error("quota");
    this.items.set(key, value);
  }
}

let storage = new FakeStorage();

/**
 * Persist settings the way a previous run would have.
 * @param overrides the values that differ from the defaults
 */
function stored(overrides: Partial<AppSettings>): void {
  storage.items.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, ...overrides }));
}

beforeEach(() => {
  vi.clearAllMocks();
  storage = new FakeStorage();
  vi.stubGlobal("localStorage", storage);
  for (const control of Object.values(controls)) {
    Object.assign(control, { value: "", textContent: "", hidden: false, checked: false, dataset: {} });
  }
  c["orientationSelect"]!.options = [{ value: "portrait" }, { value: "landscape" }];
  Object.assign(state, {
    screenMode: "clock",

    switcherEnabled: false,
    switcherIntervalMin: 1,
    switcherOrder: [],

    websiteScroll: null,
    galleryFiles: [],
    galleryCover: false,
  });
  Object.assign(weatherState, { place: null });
  Object.assign(mediaplayerState, { priority: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadSettingsRaw / loadSettings", () => {
  it("returns null when nothing is stored", () => {
    expect(loadSettingsRaw()).toBeNull();
  });

  it("returns the stored payload", () => {
    stored({ brightness: 30 });
    expect(loadSettingsRaw()).toMatchObject({ brightness: 30 });
  });

  it("treats corrupt JSON and an unreadable storage as 'nothing stored'", () => {
    storage.items.set(SETTINGS_KEY, "{broken");
    expect(loadSettingsRaw()).toBeNull();
    storage.failGet = true;
    expect(loadSettingsRaw()).toBeNull();
  });

  it("falls back to the defaults without a payload and validates a stored one", () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    stored({ brightness: 30 });
    expect(loadSettings().brightness).toBe(30);
  });
});

/**
 * What a fresh start logs about a payload.
 * @param payload the stored text
 * @returns the warnings
 */
async function warningsFor(payload: string): Promise<string[]> {
  storage.items.set(SETTINGS_KEY, payload);
  vi.resetModules();
  const fresh = await import("./settings");
  const { logger: freshLogger } = await import("./elements");
  vi.mocked(freshLogger.warn).mockClear();
  fresh.loadSettings();
  fresh.loadSettings();
  fresh.loadSettingsRaw();
  return vi.mocked(freshLogger.warn).mock.calls.map(([line]) => line);
}

describe("the log about damaged settings", () => {
  it("says nothing about intact settings and about ones an older version saved", async () => {
    expect(await warningsFor(JSON.stringify(DEFAULT_SETTINGS))).toEqual([]);
    expect(await warningsFor(JSON.stringify({ brightness: 20 }))).toEqual([]);
  });

  it("reports text that is no JSON once, without quoting it", async () => {
    const lines = await warningsFor("https://private.example/ {");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("SyntaxError");
    expect(lines[0]).not.toContain("private");
  });

  it("reports a storage that throws something else than an Error", async () => {
    storage.getItem = () => {
      // Anything can be thrown, not only an Error.
      throw "denied" as unknown as Error;
    };
    expect(await warningsFor("{}")).toHaveLength(1);
  });

  it("says nothing on the first start, when nothing is saved yet", async () => {
    expect(await warningsFor("")).toEqual([]);
  });

  it("reports a payload that is no object", async () => {
    expect(await warningsFor("[]")).toHaveLength(1);
  });

  it("names the fields that fell back, never their values", async () => {
    const lines = await warningsFor(
      JSON.stringify({ ...DEFAULT_SETTINGS, brightness: "bright", websiteUrl: ["https://private.example"] }),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("brightness");
    expect(lines[0]).toContain("websiteUrl");
    expect(lines[0]).not.toContain("private");
    expect(lines[0]).not.toContain("bright,");
  });

  it("reports a failing save once until one works again", () => {
    storage.failSet = false;
    saveSettings();
    storage.failSet = true;
    saveSettings();
    saveSettings();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    storage.failSet = false;
    saveSettings();
    storage.failSet = true;
    saveSettings();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe("saveSettings", () => {
  it("writes the controls and state as one validated payload and syncs the tray", () => {
    state.screenMode = "gallery";
    weatherState.place = null;
    c["brightnessRange"]!.value = "40";
    state.displayModel = "turing-5";
    c["orientationSelect"]!.value = "landscape";
    c["websiteUrlInput"]!.value = "  https://example.com  ";
    c["galleryFolderLabel"]!.dataset = { path: "C:\\pics" };
    c["galleryDurationSelect"]!.value = "60";
    c["galleryCoverCheckbox"]!.checked = true;
    discordState.guildId = "123456789012345678";
    discordState.channelId = "223456789012345678";
    state.websiteScroll = { url: "https://example.com/", x: 0, y: 640 };
    state.darkMode = { enabled: true, from: 1320, to: 390 };
    saveSettings();
    expect(loadSettings()).toMatchObject({
      brightness: 40,
      orientation: "landscape",
      screenMode: "gallery",
      websiteUrl: "https://example.com",
      galleryFolder: "C:\\pics",
      galleryDurationSec: 60,
      galleryCover: true,
      steamId: "76561198000000000",
      unraidUrl: "nas.local",
      lhmHost: "pc.local",
      lhmPort: 9000,
      lhmHue: 10,
      lhmHue2: 40,
      lhmTheme: "light",
      lhmConfigured: true,
      lhmLayout: ["ram", "cpu"],
      lhmHistory: true,
      rssFeeds: ["https://a.example/feed"],
      rssHue: 30,
      rssHue2: 40,
      rssTheme: "light",
      rssPageSeconds: 60,
      calendarList: [{ id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" }],
      calendarHue: 31,
      calendarHue2: 41,
      calendarTheme: "light",
      calendarUseAppColors: false,
      discordGuildId: "123456789012345678",
      discordChannelId: "223456789012345678",
      piholeUrl: "pi.hole",
      adguardhomeUrl: "adguard.local",
      uptimekumaUrl: "http://kuma.example/status/home",
      uptimekumaHue: 32,
      uptimekumaHue2: 42,
      uptimekumaTheme: "light",
      uptimekumaUseAppColors: false,
      customapiCards: OWN_CARDS,
      openrouterBudget: "25",
      clockHuePrimary: 40,
      clockHueSecondary: 200,
      clockMinimal: true,
      appHuePrimary: 90,
      appHueSecondary: 20,
      appUseWindowColors: true,
      appColorCycleSince: 1_800_000_000_000,
      clockUseAppColors: false,
      lhmUseAppColors: true,
      rssUseAppColors: false,
      websiteScroll: { url: "https://example.com/", x: 0, y: 640 },
      darkModeEnabled: true,
      darkModeFrom: 1320,
      darkModeTo: 390,
      displayModel: "turing-5",
    });
    expect(syncTrayModes).toHaveBeenCalledTimes(1);
  });

  it("saves an empty folder when none was chosen", () => {
    c["brightnessRange"]!.value = "15";
    c["galleryDurationSelect"]!.value = "30";
    saveSettings();
    expect(loadSettings().galleryFolder).toBe("");
  });

  it("carries on when the storage refuses the write", () => {
    storage.failSet = true;
    expect(() => saveSettings()).not.toThrow();
    expect(syncTrayModes).toHaveBeenCalledTimes(1);
  });
});

describe("updateMeta", () => {
  it("fills the resolution from the orientation", () => {
    c["orientationSelect"]!.value = "landscape";
    updateMeta();
    expect(c["telemetryRes"]!.textContent).toContain("480");
  });
});

describe("applyScreenModeUi", () => {
  it("shows only the form and row of the selected mode and syncs the tray", () => {
    c["screenModeSelect"]!.value = "website";
    c["websiteUrlInput"]!.value = "https://example.com/x";
    applyScreenModeUi();
    expect(state.screenMode).toBe("website");
    expect(c["websiteForm"]!.hidden).toBe(false);
    expect(steamCardForm.section.hidden).toBe(true);
    expect(openrouterCardForm.section.hidden).toBe(true);
    expect(openrouterCardForm.section.hidden).toBe(true);
    expect(unraidCardForm.section.hidden).toBe(true);
    expect(c["weatherForm"]!.hidden).toBe(true);
    expect(c["lhmForm"]!.hidden).toBe(true);
    expect(c["rssForm"]!.hidden).toBe(true);
    expect(c["discordForm"]!.hidden).toBe(true);
    expect(piholeCardForm.section.hidden).toBe(true);
    expect(adguardhomeCardForm.section.hidden).toBe(true);
    expect(c["mediaplayerForm"]!.hidden).toBe(true);
    expect(c["clockForm"]!.hidden).toBe(true);
    expect(c["galleryRow"]!.hidden).toBe(true);
    expect(c["previewTitle"]!.textContent).not.toBe("");
    expect(c["previewUrlLabel"]!.textContent).toContain("example.com");
    expect(c["refreshLabel"]!.textContent).not.toBe("");
    expect(c["refreshValue"]!.textContent).not.toBe("");
    expect(syncTrayModes).toHaveBeenCalledTimes(1);
  });

  it("shows the refresh rate of the active source, the time to the next image for the gallery", () => {
    c["screenModeSelect"]!.value = "lhm";
    applyScreenModeUi();
    const lhm = c["refreshValue"]!.textContent;
    c["screenModeSelect"]!.value = "gallery";
    state.galleryDurationMs = 45_000;
    applyScreenModeUi();
    expect(c["refreshValue"]!.textContent).toContain("45");
    expect(c["refreshValue"]!.textContent).not.toBe(lhm);
    state.galleryDurationMs = 60_000;
    showRefreshRate();
    expect(c["refreshValue"]!.textContent).toContain("1 min");
  });

  it("shows exactly the section of the selected mode, for every mode", () => {
    const sections = BuiltInSourceSchema.options.map(
      (mode) => [mode, mode === "gallery" ? "galleryRow" : `${mode}Form`] as const,
    );
    const cardForms: Partial<Record<string, HTMLElement>> = {
      steam: steamCardForm.section,
      openrouter: openrouterCardForm.section,
      unraid: unraidCardForm.section,
      pihole: piholeCardForm.section,
      adguardhome: adguardhomeCardForm.section,
    };
    for (const [mode] of sections) {
      c["screenModeSelect"]!.value = mode;
      applyScreenModeUi();
      const shown = sections
        .filter(([other, name]) => !(cardForms[other] ?? c[name]!).hidden)
        .map(([other]) => other);
      expect(shown).toEqual([mode]);
    }
  });

  it("shows the one form of the own cards, with the name and the colours of the chosen one", () => {
    customapiState.cards = OWN_CARDS;
    c["screenModeSelect"]!.value = "customapi:00000001";
    applyScreenModeUi();
    expect(c["customapiForm"]!.hidden).toBe(false);
    expect(c["rssForm"]!.hidden).toBe(true);
    expect(c["previewTitle"]!.textContent).toBe("Heating");
    expect(showOwnCard).toHaveBeenCalledWith("customapi:00000001");
  });

  it("falls back to the clock for an unknown value", () => {
    c["screenModeSelect"]!.value = "bogus";
    applyScreenModeUi();
    expect(state.screenMode).toBe("clock");
  });
});

describe("applySettings", () => {
  it("restores the controls and the runtime state", async () => {
    stored({
      brightness: 30,
      orientation: "landscape",
      screenMode: "steam",
      websiteUrl: "https://example.com",
      steamId: "76561198000000000",
      unraidUrl: "nas.local",
      galleryDurationSec: 90,
      galleryCover: true,
      switcherEnabled: true,
      switcherIntervalMin: 5,
      switcherOrder: ["steam", "openrouter"],
      mediaplayerPriority: true,
      lhmHost: "pc.local",
      lhmPort: 9000,
      lhmHue: 10,
      lhmHue2: 40,
      lhmTheme: "light",
      lhmConfigured: true,
      lhmLayout: ["gpu", "drives"],
      lhmHistory: true,
      rssFeeds: ["https://a.example/feed", "https://b.example/rss"],
      rssHue: 5,
      rssHue2: 40,
      rssTheme: "dark",
      rssPageSeconds: 100,
      discordGuildId: "123456789012345678",
      discordChannelId: "",
      piholeUrl: "192.168.1.53",
      adguardhomeUrl: "192.168.1.54:3000",
      openrouterBudget: "24.50",
      clockHuePrimary: 99,
      appHuePrimary: 61,
      appHueSecondary: 222,
      clockHueSecondary: 7,
      clockMinimal: true,
      appUseWindowColors: true,
      appColorCycleSince: 1_800_000_000_000,
      clockUseAppColors: false,
      lhmUseAppColors: true,
      rssUseAppColors: false,
      websiteScroll: { url: "https://example.com", x: 0, y: 300 },
      darkModeEnabled: true,
      darkModeFrom: 1320,
      darkModeTo: 390,
      displayModel: "turing-2.1",
    });
    await applySettings();
    expect(state.displayModel).toBe("turing-2.1");
    expect(c["displayModelSelect"]!.value).toBe("turing-2.1");
    expect(showDarkMode).toHaveBeenCalledWith({ enabled: true, from: 1320, to: 390 });
    expect(state.websiteScroll).toEqual({ url: "https://example.com", x: 0, y: 300 });
    expect(showDiscordSelection).toHaveBeenCalledWith("123456789012345678", "");
    expect(c["brightnessRange"]!.value).toBe("30");
    expect(c["orientationSelect"]!.value).toBe("landscape");
    expect(c["screenModeSelect"]!.value).toBe("steam");
    expect(c["websiteUrlInput"]!.value).toBe("https://example.com");
    expect(vi.mocked(steamCardForm.show).mock.calls[0]![0]).toMatchObject({ steamId: "76561198000000000" });
    expect(vi.mocked(unraidCardForm.show).mock.calls[0]![0]).toMatchObject({ unraidUrl: "nas.local" });
    expect(vi.mocked(piholeCardForm.show).mock.calls[0]![0]).toMatchObject({ piholeUrl: "192.168.1.53" });
    expect(vi.mocked(adguardhomeCardForm.show).mock.calls[0]![0]).toMatchObject({
      adguardhomeUrl: "192.168.1.54:3000",
    });
    expect(vi.mocked(openrouterCardForm.show).mock.calls[0]![0]).toMatchObject({ openrouterBudget: "24.50" });
    expect(c["galleryDurationSelect"]!.value).toBe("90");
    expect(state.galleryDurationMs).toBe(90_000);
    expect(c["galleryCoverCheckbox"]!.checked).toBe(true);
    expect(state.galleryCover).toBe(true);
    expect(state).toMatchObject({
      switcherEnabled: true,
      switcherIntervalMin: 5,
      switcherOrder: ["steam", "openrouter"],
      screenMode: "steam",
    });
    expect(mediaplayerState.priority).toBe(true);
    expect(showWeatherPlaces).toHaveBeenCalledWith([]);
    // The cards take over what the window shows (the colours of Windows here), not the user's own colours.
    const appStyle = { primary: 150, secondary: 60 };
    // Every form gets the saved settings; what it shows of them is tested with the form.
    for (const show of [
      showLhmSettings,
      showRssSettings,
      showCalendarSettings,
      showUptimekumaSettings,
      showCustomapiSettings,
      showClockSettings,
    ]) {
      expect(show).toHaveBeenCalledWith(loadSettings(), appStyle);
    }
    expect(showAppTheme).toHaveBeenCalledWith(
      { primary: 61, secondary: 222 },
      true,
      "0078D4FF",
      1_800_000_000_000,
    );
    expect(c["telemetryRes"]!.textContent).not.toBe("");
    expect(prepareGallery).not.toHaveBeenCalled();
  });

  it("shows the colours of the app before the cards that take them over", async () => {
    await applySettings();
    expect(first(vi.mocked(showAppTheme))).toBeLessThan(first(vi.mocked(showLhmSettings)));
    expect(first(vi.mocked(showAppTheme))).toBeLessThan(first(vi.mocked(showRssSettings)));
    expect(first(vi.mocked(showAppTheme))).toBeLessThan(first(vi.mocked(showClockSettings)));
  });

  it("starts the clock when the removed test pattern was saved", async () => {
    stored({ screenMode: "test" });
    await applySettings();
    expect(c["screenModeSelect"]!.value).toBe("clock");
    expect(state.screenMode).toBe("clock");
  });

  it("keeps the current orientation when the saved one is not offered", async () => {
    c["orientationSelect"]!.value = "portrait";
    stored({ orientation: "reverse_landscape" });
    await applySettings();
    expect(c["orientationSelect"]!.value).toBe("portrait");
  });

  it("lists the saved weather place as the single result", async () => {
    const place = {
      name: "Berlin",
      detail: "Germany",
      latitude: 52.52,
      longitude: 13.41,
      timeZone: "Europe/Berlin",
    };
    stored({ weatherPlace: place });
    await applySettings();
    expect(weatherState.place).toEqual(place);
    expect(showWeatherPlaces).toHaveBeenCalledWith([place]);
  });

  it("restores the gallery folder and prepares the gallery when it was the saved mode", async () => {
    stored({ screenMode: "gallery", galleryFolder: "C:\\pics" });
    galleryBridge.useFolder.mockResolvedValue({ folder: "C:\\pics", files: ["C:\\pics\\a.png"] });
    await applySettings();
    expect(galleryBridge.useFolder).toHaveBeenCalledWith("C:\\pics");
    expect(state.galleryFiles).toEqual(["C:\\pics\\a.png"]);
    expect(showGalleryFolder).toHaveBeenCalledWith("C:\\pics", ["C:\\pics\\a.png"]);
    expect(prepareGallery).toHaveBeenCalledTimes(1);
    expect(drawGalleryImage).toHaveBeenCalledTimes(1);
  });

  it("keeps the path and tells the user when the saved folder is unavailable", async () => {
    stored({ galleryFolder: "C:\\gone" });
    galleryBridge.useFolder.mockRejectedValue(new Error("not approved"));
    await applySettings();
    expect(state.galleryFiles).toEqual([]);
    expect(showGalleryFolder).toHaveBeenCalledWith("C:\\gone");
    expect(showGalleryError).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("treats a malformed reply of the folder bridge as unavailable", async () => {
    stored({ galleryFolder: "C:\\pics" });
    galleryBridge.useFolder.mockResolvedValue({ nonsense: true });
    await applySettings();
    expect(showGalleryError).toHaveBeenCalledTimes(1);
  });

  it("does not ask for a folder when none was saved", async () => {
    await applySettings();
    expect(galleryBridge.useFolder).not.toHaveBeenCalled();
  });
});

describe("applyScreenModeUi, the gallery footer", () => {
  it("shows the chosen folder in the gallery mode", () => {
    c["screenModeSelect"]!.value = "gallery";
    c["galleryFolderLabel"]!.dataset = { path: "C:\\pics" };
    applyScreenModeUi();
    expect(c["previewUrlLabel"]!.textContent).toBe("C:\\pics");
  });

  it("shows the same placeholder as a mode without content when no folder was chosen", () => {
    c["screenModeSelect"]!.value = "test";
    applyScreenModeUi();
    const placeholder = c["previewUrlLabel"]!.textContent;
    c["screenModeSelect"]!.value = "gallery";
    c["galleryFolderLabel"]!.dataset = {};
    applyScreenModeUi();
    expect(c["previewUrlLabel"]!.textContent).toBe(placeholder);
  });
});

describe("applySettings, an unavailable gallery folder", () => {
  it("explains it with a message", async () => {
    stored({ galleryFolder: "C:\\gone" });
    galleryBridge.useFolder.mockRejectedValue(new Error("not approved"));
    await applySettings();
    expect(vi.mocked(showGalleryError).mock.calls[0]?.[0]).toMatch(/\S/);
  });
});
