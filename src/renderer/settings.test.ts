import { beforeEach, describe, expect, it, vi } from "vitest";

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
    "ledRange",
    "ledReadout",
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
    "customapiForm",
    "mediaplayerForm",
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
  settingsBridge: { load: vi.fn(), save: vi.fn() },
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./gallery", () => ({
  drawGalleryImage: vi.fn(),
  prepareGallery: vi.fn(() => Promise.resolve()),
  showGalleryError: vi.fn(),
  showGalleryFolder: vi.fn(),
}));
vi.mock("./controls/settingsStatus", () => ({ showSettingsProblem: vi.fn() }));
vi.mock("../sources/customapi/options/bridge", () => ({ customapi: { change: vi.fn() } }));
vi.mock("./trayModes", () => ({ syncTrayModes: vi.fn() }));
vi.mock("../sources/weather/options/form", () => ({
  weatherCardForm: cardForm({
    weatherPlace: {
      name: "Berlin",
      detail: "Germany",
      latitude: 52.52,
      longitude: 13.41,
      timeZone: "Europe/Berlin",
    },
  }),
}));
vi.mock("../sources/rss/options/form", () => ({
  rssCardForm: cardForm({
    rssFeeds: ["https://a.example/feed"],
    rssHue: 30,
    rssHue2: 40,
    rssTheme: "light",
    rssPageSeconds: 60,
    rssUseAppColors: false,
  }),
}));
vi.mock("../sources/calendar/options/form", () => ({
  calendarCardForm: cardForm({
    calendarList: [{ id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" }],
    calendarHue: 31,
    calendarHue2: 41,
    calendarTheme: "light",
    calendarUseAppColors: false,
  }),
}));
vi.mock("../sources/uptimekuma/options/form", () => ({
  uptimekumaCardForm: cardForm({
    uptimekumaUrl: "http://kuma.example/status/home",
    uptimekumaHue: 32,
    uptimekumaHue2: 42,
    uptimekumaTheme: "light",
    uptimekumaUseAppColors: false,
  }),
}));
vi.mock("../sources/beszel/options/form", () => ({
  beszelCardForm: cardForm({
    beszelUrl: "http://beszel.example:8090",
    beszelSystem: "abc123def456ghi",
    beszelHue: 33,
    beszelHue2: 43,
    beszelTheme: "light",
    beszelLayout: ["systems", "cpu"],
    beszelHistory: false,
    beszelUseAppColors: false,
  }),
}));
vi.mock("../sources/customapi/options/form", () => ({
  readCustomapiSettings: vi.fn(() => ({ customapiCards: OWN_CARDS })),
  showCustomapiSettings: vi.fn(),
  showOwnCard: vi.fn(),
}));
vi.mock("../sources/discord/options/form", () => ({
  discordCardForm: cardForm({ discordGuildId: "123456789012345678", discordChannelId: "223456789012345678" }),
}));
vi.mock("../sources/pihole/options/form", () => ({ piholeCardForm: cardForm({ piholeUrl: "pi.hole" }) }));
vi.mock("../sources/adguardhome/options/form", () => ({
  adguardhomeCardForm: cardForm({ adguardhomeUrl: "adguard.local" }),
}));
vi.mock("../sources/mediaplayer/options/elements", () => ({ ...controls }));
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
  clockCardForm: cardForm({
    clockHuePrimary: 40,
    clockHueSecondary: 200,
    clockMinimal: true,
    clockUseAppColors: false,
  }),
}));
vi.mock("../sources/lhm/options/form", () => ({
  lhmCardForm: cardForm({
    lhmHost: "pc.local",
    lhmPort: 9000,
    lhmHue: 10,
    lhmHue2: 40,
    lhmTheme: "light",
    lhmConfigured: true,
    lhmLayout: ["ram", "cpu"],
    lhmHistory: true,
    lhmUseAppColors: true,
  }),
  isLhmOffered: vi.fn(),
}));
vi.mock("./windowAccent", () => ({ loadWindowAccent: vi.fn(() => Promise.resolve("0078D4FF")) }));

import { BuiltInSourceSchema, DEFAULT_SETTINGS } from "../shared/settings";
import type { AppSettings } from "../shared/settings";
import { galleryState } from "./galleryState";
import { switcherState } from "./switcherState";
import { websiteState } from "./websiteState";
import { customapiState } from "../sources/customapi/options/state";
import { ownCard } from "../sources/customapi/testData";
import { customapi } from "../sources/customapi/options/bridge";
import { showSettingsProblem } from "./controls/settingsStatus";
import { logger, settingsBridge } from "./elements";
import { drawGalleryImage, prepareGallery, showGalleryError, showGalleryFolder } from "./gallery";
import {
  applyScreenModeUi,
  showRefreshRate,
  applySettings,
  saveSettings,
  settingsSaved,
  tookOwnCards,
  updateMeta,
} from "./settings";
import { state } from "./state";
import { syncTrayModes } from "./trayModes";
import { weatherCardForm } from "../sources/weather/options/form";
import { lhmCardForm } from "../sources/lhm/options/form";
import { calendarCardForm } from "../sources/calendar/options/form";
import { showCustomapiSettings, showOwnCard } from "../sources/customapi/options/form";
import { uptimekumaCardForm } from "../sources/uptimekuma/options/form";
import { beszelCardForm } from "../sources/beszel/options/form";
import { rssCardForm } from "../sources/rss/options/form";
import { discordCardForm } from "../sources/discord/options/form";
import { clockCardForm } from "../sources/clock/options/form";
import { showAppTheme } from "./appThemeForm";
import { showDarkMode } from "./darkModeForm";
import { steamCardForm } from "../sources/steam/options/form";
import { openrouterCardForm } from "../sources/openrouter/options/form";
import { unraidCardForm } from "../sources/unraid/options/form";
import { adguardhomeCardForm } from "../sources/adguardhome/options/form";
import { piholeCardForm } from "../sources/pihole/options/form";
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

const load = vi.mocked(settingsBridge.load);
const save = vi.mocked(settingsBridge.save);

/**
 * What the main process has.
 * @param overrides the values that differ from the defaults
 * @returns all settings
 */
function stored(overrides: Partial<AppSettings>): AppSettings {
  const settings = { ...DEFAULT_SETTINGS, ...overrides };
  load.mockResolvedValue(settings);
  return settings;
}

beforeEach(() => {
  vi.clearAllMocks();
  stored({});
  save.mockReset().mockResolvedValue(true);
  for (const control of Object.values(controls)) {
    Object.assign(control, { value: "", textContent: "", hidden: false, checked: false, dataset: {} });
  }
  c["orientationSelect"]!.options = [{ value: "portrait" }, { value: "landscape" }];
  Object.assign(state, {
    screenMode: "clock",
  });
  Object.assign(switcherState, {
    enabled: false,
    intervalMin: 1,
    order: [],
  });
  Object.assign(websiteState, {
    scroll: null,
  });
  Object.assign(galleryState, {
    files: [],
    cover: false,
  });
  Object.assign(mediaplayerState, { priority: false });
});

/** The app is started and shows what the main process has; the form of the own cards has read the ones of the mock. */
async function started(): Promise<void> {
  stored({ customapiCards: OWN_CARDS });
  await applySettings();
  vi.mocked(syncTrayModes).mockClear();
}

// First, before any test saved: what the module remembers about saving is still untouched.
it("says that the very first save failed", async () => {
  await started();
  save.mockResolvedValueOnce(false);
  saveSettings();
  await settingsSaved();
  expect(showSettingsProblem).toHaveBeenLastCalledWith("saveFailed");
  saveSettings();
  await settingsSaved();
});

describe("loading", () => {
  it.each([
    ["fails", () => load.mockRejectedValue(new Error("no ipc"))],
    ["gives no object", () => load.mockResolvedValue("https://private.example")],
  ])("shows the defaults when it %s, and sends only what the user changes then", async (_name, fail) => {
    fail();
    await applySettings();
    expect(c["brightnessRange"]!.value).toBe(String(DEFAULT_SETTINGS.brightness));
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logger.warn).mock.calls[0]![0]).not.toContain("private");
    saveSettings();
    await settingsSaved();
    save.mockClear();
    c["brightnessRange"]!.value = "33";
    saveSettings();
    await settingsSaved();
    expect(save.mock.calls).toEqual([[{ brightness: 33 }]]);
  });
});

describe("saveSettings", () => {
  it("sends the controls and state that changed and syncs the tray", async () => {
    await started();
    state.screenMode = "gallery";
    c["brightnessRange"]!.value = "40";
    state.displayModel = "turing-5";
    c["orientationSelect"]!.value = "landscape";
    c["websiteUrlInput"]!.value = "  https://example.com  ";
    c["galleryFolderLabel"]!.dataset = { path: "C:\\pics" };
    c["galleryDurationSelect"]!.value = "60";
    c["galleryCoverCheckbox"]!.checked = true;
    websiteState.scroll = { url: "https://example.com/", x: 0, y: 640 };
    state.darkMode = { enabled: true, from: 1320, to: 390 };
    saveSettings();
    await settingsSaved();
    const patch = save.mock.calls[0]![0];
    expect(patch).toEqual({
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
      rssUseAppColors: false,
      calendarList: [{ id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" }],
      calendarHue: 31,
      calendarHue2: 41,
      calendarTheme: "light",
      calendarUseAppColors: false,
      weatherPlace: {
        name: "Berlin",
        detail: "Germany",
        latitude: 52.52,
        longitude: 13.41,
        timeZone: "Europe/Berlin",
      },
      discordGuildId: "123456789012345678",
      discordChannelId: "223456789012345678",
      piholeUrl: "pi.hole",
      adguardhomeUrl: "adguard.local",
      uptimekumaUrl: "http://kuma.example/status/home",
      uptimekumaHue: 32,
      uptimekumaHue2: 42,
      uptimekumaTheme: "light",
      uptimekumaUseAppColors: false,
      beszelUrl: "http://beszel.example:8090",
      beszelSystem: "abc123def456ghi",
      beszelHue: 33,
      beszelHue2: 43,
      beszelTheme: "light",
      beszelLayout: ["systems", "cpu"],
      beszelHistory: false,
      beszelUseAppColors: false,
      openrouterBudget: "25",
      clockHuePrimary: 40,
      clockHueSecondary: 200,
      clockMinimal: true,
      clockUseAppColors: false,
      appHuePrimary: 90,
      appHueSecondary: 20,
      appUseWindowColors: true,
      appColorCycleSince: 1_800_000_000_000,
      websiteScroll: { url: "https://example.com/", x: 0, y: 640 },
      darkModeEnabled: true,
      darkModeFrom: 1320,
      darkModeTo: 390,
      displayModel: "turing-5",
    });
    expect(syncTrayModes).toHaveBeenCalledTimes(1);
  });

  it("saves an empty folder when none was chosen any more", async () => {
    galleryBridge.useFolder.mockResolvedValue({ folder: "C:\\pics", files: [] });
    stored({ galleryFolder: "C:\\pics" });
    await applySettings();
    saveSettings();
    await settingsSaved();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ galleryFolder: "" }));
  });

  it("saves the colours of an own card on their own", async () => {
    const before = ownCard("00000001", "Heating", { hue: 200 });
    stored({ customapiCards: [before] });
    await applySettings();
    vi.mocked(customapi.change).mockResolvedValue({
      ok: true,
      changed: ["customapiCards"],
      settings: { customapiCards: OWN_CARDS, screenMode: "customapi:00000001", switcherOrder: [] },
    });
    saveSettings();
    await settingsSaved();
    const { id, hue, hue2, theme, useAppColors, roundSection } = OWN_CARDS[0]!;
    expect(vi.mocked(customapi.change).mock.calls).toEqual([
      [{ action: "look", id, hue, hue2, theme, useAppColors, roundSection }],
    ]);
    expect(save.mock.calls[0]![0]).not.toHaveProperty("customapiCards");
  });

  it("does not send again what was saved with an own card", async () => {
    await started();
    saveSettings();
    await settingsSaved();
    save.mockClear();
    tookOwnCards({ customapiCards: OWN_CARDS, screenMode: "customapi:00000001", switcherOrder: [] });
    state.screenMode = "customapi:00000001";
    saveSettings();
    await settingsSaved();
    expect(save).not.toHaveBeenCalled();
  });

  it("says that saving failed until it works again", async () => {
    await started();
    save.mockResolvedValueOnce(false);
    saveSettings();
    await settingsSaved();
    expect(vi.mocked(showSettingsProblem).mock.calls).toEqual([["saveFailed"]]);
    // The main process has logged why.
    expect(logger.warn).not.toHaveBeenCalled();
    save.mockRejectedValueOnce(new Error("no ipc"));
    saveSettings();
    await settingsSaved();
    expect(showSettingsProblem).toHaveBeenCalledTimes(1);
    saveSettings();
    await settingsSaved();
    expect(showSettingsProblem).toHaveBeenLastCalledWith(null);
    saveSettings();
    await settingsSaved();
    expect(showSettingsProblem).toHaveBeenCalledTimes(2);
  });

  it("logs a call that fails unexpectedly", async () => {
    await started();
    save.mockRejectedValueOnce(new Error("no ipc"));
    saveSettings();
    await settingsSaved();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("no ipc"));
    expect(syncTrayModes).toHaveBeenCalledTimes(1);
    // Leaves the module without a failure for the next test.
    saveSettings();
    await settingsSaved();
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
    expect(weatherCardForm.section.hidden).toBe(true);
    expect(lhmCardForm.section.hidden).toBe(true);
    expect(rssCardForm.section.hidden).toBe(true);
    expect(discordCardForm.section.hidden).toBe(true);
    expect(piholeCardForm.section.hidden).toBe(true);
    expect(adguardhomeCardForm.section.hidden).toBe(true);
    expect(c["mediaplayerForm"]!.hidden).toBe(true);
    expect(clockCardForm.section.hidden).toBe(true);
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
    galleryState.durationMs = 45_000;
    applyScreenModeUi();
    expect(c["refreshValue"]!.textContent).toContain("45");
    expect(c["refreshValue"]!.textContent).not.toBe(lhm);
    galleryState.durationMs = 60_000;
    showRefreshRate();
    expect(c["refreshValue"]!.textContent).toContain("1 min");
  });

  it("shows exactly the section of the selected mode, for every mode", () => {
    const sections = BuiltInSourceSchema.options.map(
      (mode) => [mode, mode === "gallery" ? "galleryRow" : `${mode}Form`] as const,
    );
    const cardForms: Partial<Record<string, HTMLElement>> = {
      clock: clockCardForm.section,
      uptimekuma: uptimekumaCardForm.section,
      beszel: beszelCardForm.section,
      weather: weatherCardForm.section,
      calendar: calendarCardForm.section,
      discord: discordCardForm.section,
      lhm: lhmCardForm.section,
      rss: rssCardForm.section,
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
    expect(rssCardForm.section.hidden).toBe(true);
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
    const saved = stored({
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
    expect(websiteState.scroll).toEqual({ url: "https://example.com", x: 0, y: 300 });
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
    expect(galleryState.durationMs).toBe(90_000);
    expect(c["galleryCoverCheckbox"]!.checked).toBe(true);
    expect(galleryState.cover).toBe(true);
    expect(switcherState).toMatchObject({
      enabled: true,
      intervalMin: 5,
      order: ["steam", "openrouter"],
    });
    expect(state).toMatchObject({
      screenMode: "steam",
    });
    expect(mediaplayerState.priority).toBe(true);
    // The cards take over what the window shows (the colours of Windows here), not the user's own colours.
    const appStyle = { primary: 150, secondary: 60 };
    // Every form gets the saved settings; what it shows of them is tested with the form.
    for (const show of [
      lhmCardForm.show,
      rssCardForm.show,
      calendarCardForm.show,
      weatherCardForm.show,
      discordCardForm.show,
      uptimekumaCardForm.show,
      beszelCardForm.show,
      showCustomapiSettings,
      clockCardForm.show,
    ]) {
      expect(show).toHaveBeenCalledWith(saved, appStyle);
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
    expect(first(vi.mocked(showAppTheme))).toBeLessThan(first(vi.mocked(lhmCardForm.show)));
    expect(first(vi.mocked(showAppTheme))).toBeLessThan(first(vi.mocked(rssCardForm.show)));
    expect(first(vi.mocked(showAppTheme))).toBeLessThan(first(vi.mocked(clockCardForm.show)));
  });

  it("starts the clock when the removed test pattern was saved", async () => {
    load.mockResolvedValue({ ...DEFAULT_SETTINGS, screenMode: "test" });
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

  it("restores the gallery folder and prepares the gallery when it was the saved mode", async () => {
    stored({ screenMode: "gallery", galleryFolder: "C:\\pics" });
    galleryBridge.useFolder.mockResolvedValue({ folder: "C:\\pics", files: ["C:\\pics\\a.png"] });
    await applySettings();
    expect(galleryBridge.useFolder).toHaveBeenCalledWith("C:\\pics");
    expect(galleryState.files).toEqual(["C:\\pics\\a.png"]);
    expect(showGalleryFolder).toHaveBeenCalledWith("C:\\pics", ["C:\\pics\\a.png"]);
    expect(prepareGallery).toHaveBeenCalledTimes(1);
    expect(drawGalleryImage).toHaveBeenCalledTimes(1);
  });

  it("keeps the path and tells the user when the saved folder is unavailable", async () => {
    stored({ galleryFolder: "C:\\gone" });
    galleryBridge.useFolder.mockRejectedValue(new Error("not approved"));
    await applySettings();
    expect(galleryState.files).toEqual([]);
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

  it("saves what the user changes while the folder of the gallery is still loading, but only then", async () => {
    vi.resetModules();
    const fresh = await import("./settings");
    const { settingsBridge: bridge } = await import("./elements");
    vi.mocked(bridge.load).mockResolvedValue({ ...DEFAULT_SETTINGS, galleryFolder: "C:\\slow" });
    vi.mocked(bridge.save).mockResolvedValue(true);
    const held: { finish?: (folder: object) => void } = {};
    galleryBridge.useFolder.mockReturnValueOnce(new Promise((resolve) => (held.finish = resolve)));
    const applying = fresh.applySettings();
    await vi.waitFor(() => expect(galleryBridge.useFolder).toHaveBeenCalled());
    c["brightnessRange"]!.value = "44";
    fresh.saveSettings();
    expect(bridge.save).not.toHaveBeenCalled();
    held.finish?.({ folder: "C:\\slow", files: [] });
    await applying;
    await fresh.settingsSaved();
    expect(vi.mocked(bridge.save).mock.calls[0]![0]).toMatchObject({ brightness: 44 });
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
