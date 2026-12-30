import { describe, expect, it } from "vitest";
import { numberDisplay, ownCard, pathOf } from "../sources/customapi/testData";
import { LHM_ADDRESS_MAX_LENGTH } from "../sources/lhm/model";
import { OPENROUTER_BUDGET_INPUT_MAX_LENGTH } from "../sources/openrouter/model";
import {
  AppSettingsSchema,
  availableScreenModes,
  BRIGHTNESS_MAX,
  DEFAULT_SETTINGS,
  hasCompleteSettings,
  invalidSettings,
  BuiltInModeSchema,
  BuiltInSourceSchema,
  cardSource,
  modeExists,
  sourceOf,
  withoutGoneCards,
  OrientationSchema,
  SwitcherIntervalSchema,
  SwitcherOrderSchema,
  SwitcherSourceSchema,
  parseOrientationSetting,
  parseScreenMode,
  parseSettings,
  ScreenModeSchema,
  screenModeTitle,
  TEMPLATE_MODES,
} from "./settings";
import { DiscordIdSettingSchema } from "../sources/discord/settings";

describe("settings schema", () => {
  it("accepts a complete valid settings object", () => {
    expect(AppSettingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
  });

  it("lowers a brightness saved under an older, higher cap to the cap instead of dropping it", () => {
    for (const saved of [61, 70, 99, 100]) {
      const parsed = AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, brightness: saved });
      expect(parsed.success && parsed.data.brightness).toBe(BRIGHTNESS_MAX);
    }
    const parsed = AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, brightness: 40 });
    expect(parsed.success && parsed.data.brightness).toBe(40);
  });

  it("rejects out-of-range values", () => {
    expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, brightness: 101 }).success).toBe(false);
    expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, brightness: -1 }).success).toBe(false);
    expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, orientation: "diagonal" }).success).toBe(false);
    expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, screenMode: "hologram" }).success).toBe(false);
  });

  it("invalidSettings names what is there and not valid, not what is missing", () => {
    expect(invalidSettings(DEFAULT_SETTINGS)).toEqual([]);
    expect(invalidSettings({ brightness: 20 })).toEqual([]);
    expect(invalidSettings({ brightness: "x", switcherOrder: 5, unknownField: 1 })).toEqual([
      "brightness",
      "switcherOrder",
    ]);
    // A source that no longer exists is dropped from the order, which stays valid.
    expect(invalidSettings({ switcherOrder: ["gone", "clock"] })).toEqual([]);
  });

  it("parseSettings fills missing keys from defaults", () => {
    const parsed = parseSettings({ galleryCover: true });
    expect(parsed).not.toBeNull();
    expect(parsed!.galleryCover).toBe(true);
    expect(parsed!.brightness).toBe(DEFAULT_SETTINGS.brightness);
    expect(parsed!.screenMode).toBe("clock");
  });

  it("ignores the full-frame threshold that older versions saved (D87)", () => {
    const old = { ...DEFAULT_SETTINGS, fullFrameThreshold: 0.25 };
    expect(parseSettings(old)).toEqual(DEFAULT_SETTINGS);
    expect(hasCompleteSettings(old)).toBe(true);
  });

  it("parseSettings returns full defaults for an empty object", () => {
    const parsed = parseSettings({});
    expect(parsed).not.toBeNull();
    expect(parsed!.galleryDurationSec).toBe(DEFAULT_SETTINGS.galleryDurationSec);
    expect(parsed!.galleryCover).toBe(DEFAULT_SETTINGS.galleryCover);
  });

  it("parseSettings returns null for non-object payloads", () => {
    expect(parseSettings("garbage")).toBeNull();
    expect(parseSettings(42)).toBeNull();
    expect(parseSettings(null)).toBeNull();
    expect(parseSettings([])).toBeNull();
    expect(parseSettings([1])).toBeNull();
  });

  it("parseSettings replaces only the invalid fields with their defaults", () => {
    const parsed = parseSettings({ brightness: 999, websiteUrl: "https://example.com/", galleryCover: true });
    expect(parsed).toEqual({
      ...DEFAULT_SETTINGS,
      brightness: DEFAULT_SETTINGS.brightness,
      websiteUrl: "https://example.com/",
      galleryCover: true,
    });
    expect(parseSettings({ brightness: -1, orientation: "landscape" })).toEqual({
      ...DEFAULT_SETTINGS,
      orientation: "landscape",
    });
  });

  it("parseSettings falls back per field for wrong types and unknown enum values", () => {
    expect(parseSettings({ screenMode: "hologram", galleryDurationSec: "30", galleryCover: "yes" })).toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it("parseSettings starts the clock instead of the test pattern, which is not offered any more", () => {
    expect(parseSettings({ screenMode: "test" })?.screenMode).toBe("clock");
    expect(parseSettings({ screenMode: "website" })?.screenMode).toBe("website");
  });

  it("parseSettings keeps the two clock colours and replaces unusable ones with their defaults", () => {
    expect(parseSettings({ clockHuePrimary: 200, clockHueSecondary: 3 })).toMatchObject({
      clockHuePrimary: 200,
      clockHueSecondary: 3,
    });
    expect(parseSettings({ clockHuePrimary: 256, clockHueSecondary: "blue" })).toMatchObject({
      clockHuePrimary: DEFAULT_SETTINGS.clockHuePrimary,
      clockHueSecondary: DEFAULT_SETTINGS.clockHueSecondary,
    });
    expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, clockHuePrimary: 256 }).success).toBe(false);
  });

  it("parseSettings keeps the minimal clock switch and falls back to the full clock for an unusable one", () => {
    expect(DEFAULT_SETTINGS.clockMinimal).toBe(false);
    expect(parseSettings({ clockMinimal: true })).toMatchObject({ clockMinimal: true });
    expect(parseSettings({ clockMinimal: "yes" })).toMatchObject({ clockMinimal: false });
    expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, clockMinimal: 1 }).success).toBe(false);
  });

  it("parseSettings keeps the two app colours and replaces unusable ones with their defaults", () => {
    expect(parseSettings({ appHuePrimary: 200, appHueSecondary: 3 })).toMatchObject({
      appHuePrimary: 200,
      appHueSecondary: 3,
    });
    expect(parseSettings({ appHuePrimary: -1, appHueSecondary: 1.5 })).toMatchObject({
      appHuePrimary: DEFAULT_SETTINGS.appHuePrimary,
      appHueSecondary: DEFAULT_SETTINGS.appHueSecondary,
    });
    expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, appHueSecondary: 256 }).success).toBe(false);
  });

  it("settings saved before the app colours existed are still complete and get the default app colours", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of ["appHuePrimary", "appHueSecondary"]) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.appHuePrimary).toBe(78);
    expect(DEFAULT_SETTINGS.appHueSecondary).toBe(140);
  });

  it("the Windows colours are off and the sources follow the app colours by default", () => {
    expect(DEFAULT_SETTINGS.appUseWindowColors).toBe(false);
    for (const key of [
      "clockUseAppColors",
      "lhmUseAppColors",
      "rssUseAppColors",
      "calendarUseAppColors",
      "uptimekumaUseAppColors",
      "beszelUseAppColors",
    ] as const) {
      expect(DEFAULT_SETTINGS[key]).toBe(true);
    }
  });

  it("parseSettings keeps the colour switches and falls back to their defaults for unusable ones", () => {
    expect(
      parseSettings({
        appUseWindowColors: true,
        clockUseAppColors: false,
        lhmUseAppColors: false,
        rssUseAppColors: false,
      }),
    ).toMatchObject({
      appUseWindowColors: true,
      clockUseAppColors: false,
      lhmUseAppColors: false,
      rssUseAppColors: false,
    });
    expect(
      parseSettings({
        appUseWindowColors: "yes",
        clockUseAppColors: 0,
        lhmUseAppColors: null,
        rssUseAppColors: "no",
      }),
    ).toMatchObject({
      appUseWindowColors: false,
      clockUseAppColors: true,
      lhmUseAppColors: true,
      rssUseAppColors: true,
    });
    for (const key of ["appUseWindowColors", "clockUseAppColors", "lhmUseAppColors", "rssUseAppColors"]) {
      expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, [key]: 1 }).success).toBe(false);
    }
  });

  it("settings saved before the colour switches existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of ["appUseWindowColors", "clockUseAppColors", "lhmUseAppColors", "rssUseAppColors"]) {
      delete legacy[key];
    }
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("the colour cycle is off by default, keeps its start time and ignores unusable ones", () => {
    expect(DEFAULT_SETTINGS.appColorCycleSince).toBeNull();
    expect(parseSettings({ appColorCycleSince: 1_800_000_000_000 })).toMatchObject({
      appColorCycleSince: 1_800_000_000_000,
    });
    for (const bad of [-1, 1.5, "now", true, Number.NaN]) {
      expect(parseSettings({ appColorCycleSince: bad })).toMatchObject({ appColorCycleSince: null });
      expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, appColorCycleSince: bad }).success).toBe(
        false,
      );
    }
  });

  it("the dark mode is off by default, keeps its period and ignores unusable values", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ darkModeEnabled: false, darkModeFrom: 0, darkModeTo: 0 });
    expect(parseSettings({ darkModeEnabled: true, darkModeFrom: 1320, darkModeTo: 390 })).toMatchObject({
      darkModeEnabled: true,
      darkModeFrom: 1320,
      darkModeTo: 390,
    });
    for (const bad of [-1, 1440, 1.5, "22:00", null, Number.NaN]) {
      expect(parseSettings({ darkModeFrom: bad, darkModeTo: bad })).toMatchObject({
        darkModeFrom: 0,
        darkModeTo: 0,
      });
      expect(AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, darkModeFrom: bad }).success).toBe(false);
    }
    expect(parseSettings({ darkModeEnabled: "yes" })).toMatchObject({ darkModeEnabled: false });
  });

  it("settings saved before the dark mode existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of ["darkModeEnabled", "darkModeFrom", "darkModeTo"]) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("settings saved before the colour cycle existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete legacy["appColorCycleSince"];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("parseSettings drops unknown keys", () => {
    expect(parseSettings({ legacyFlag: true })).toEqual(DEFAULT_SETTINGS);
  });

  it("drops the removed transfer wait of older versions (D26) and still counts their settings complete", () => {
    const old = { ...DEFAULT_SETTINGS, maxTransferWaitMs: 6000 };
    expect(parseSettings(old)).toEqual(DEFAULT_SETTINGS);
    expect(hasCompleteSettings(old)).toBe(true);
  });
});

describe("select value parsers", () => {
  it("parseScreenMode maps valid values and falls back to the clock", () => {
    expect(parseScreenMode("clock")).toBe("clock");
    // The test pattern is not offered, but a dev build can still select it.
    expect(parseScreenMode("test")).toBe("test");
    expect(parseScreenMode("website")).toBe("website");
    expect(parseScreenMode("gallery")).toBe("gallery");
    expect(parseScreenMode("steam")).toBe("steam");
    expect(parseScreenMode("unraid")).toBe("unraid");
    expect(parseScreenMode("weather")).toBe("weather");
    expect(parseScreenMode("lhm")).toBe("lhm");
    expect(parseScreenMode("rss")).toBe("rss");
    expect(parseScreenMode("discord")).toBe("discord");
    expect(parseScreenMode("pihole")).toBe("pihole");
    expect(parseScreenMode("adguardhome")).toBe("adguardhome");
    expect(parseScreenMode("uptimekuma")).toBe("uptimekuma");
    expect(parseScreenMode("beszel")).toBe("beszel");
    expect(parseScreenMode("mediaplayer")).toBe("mediaplayer");
    expect(parseScreenMode("hologram")).toBe("clock");
  });

  it("parseOrientationSetting maps valid values and falls back to portrait", () => {
    expect(parseOrientationSetting("reverse_landscape")).toBe("reverse_landscape");
    expect(parseOrientationSetting("diagonal")).toBe("portrait");
  });

  it("has a title for every screen mode", () => {
    for (const mode of BuiltInModeSchema.options) {
      expect(screenModeTitle(mode, [])).not.toBe(`mode.${mode}`);
    }
  });
});

it("finds the source of a content mode; all own cards share one", () => {
  for (const mode of ["test", "gallery", "clock"] as const) expect(sourceOf(mode)).toBe(mode);
  expect(sourceOf("customapi:00000001")).toBe("customapi");
});

describe("cardSource", () => {
  it("is the source of every card mode; all own cards share one", () => {
    for (const mode of TEMPLATE_MODES.filter((name) => name !== "customapi")) {
      expect(cardSource(mode)).toBe(mode);
    }
    expect(cardSource("customapi:main")).toBe("customapi");
    expect(cardSource("customapi:00000001")).toBe("customapi");
  });

  it("is null for the modes without a card", () => {
    for (const mode of ["test", "website", "gallery"] as const) expect(cardSource(mode)).toBeNull();
  });
});

describe("the modes of the own cards", () => {
  const settings = { ...DEFAULT_SETTINGS, customapiCards: [ownCard("main", "Solar")] };

  it("are taken only with an id that can be one", () => {
    for (const mode of ["customapi", "customapi:", "customapi:MAIN", "customapi:../x", "lhm:main"]) {
      expect(ScreenModeSchema.safeParse(mode).success).toBe(false);
    }
  });

  it("have the name of their card as title, and a general one once it is gone", () => {
    const names = [{ mode: "customapi:main" as const, name: "Solar" }];
    expect(screenModeTitle("customapi:main", names)).toBe("Solar");
    expect(screenModeTitle("customapi:00000001", names)).not.toBe("Solar");
    expect(screenModeTitle("customapi:00000001", names)).not.toBe("");
  });

  it("exist as long as their card does", () => {
    expect(modeExists("customapi:main", settings.customapiCards)).toBe(true);
    expect(modeExists("customapi:00000001", settings.customapiCards)).toBe(false);
    expect(modeExists("clock", settings.customapiCards)).toBe(true);
  });

  it("leave the selection and the rotation with their card", () => {
    const chosen = {
      ...settings,
      screenMode: "customapi:00000001" as const,
      switcherOrder: ["customapi:00000001" as const, "rss" as const, "customapi:main" as const],
    };
    const kept = { ...settings, screenMode: "clock", switcherOrder: ["rss", "customapi:main"] };
    expect(withoutGoneCards(chosen)).toEqual(kept);
    expect(parseSettings(chosen)).toEqual(kept);
    expect(withoutGoneCards({ ...chosen, screenMode: "customapi:main" }).screenMode).toBe("customapi:main");
  });
});

describe("hasCompleteSettings", () => {
  it("settings saved before the Steam source existed (no steamId) are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete legacy["steamId"];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("settings saved before the Unraid source existed (no unraidUrl) are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete legacy["unraidUrl"];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("an oversized or non-string unraidUrl falls back to its default only", () => {
    const parsed = parseSettings({ ...DEFAULT_SETTINGS, brightness: 20, unraidUrl: "x".repeat(2049) });
    expect(parsed?.unraidUrl).toBe(DEFAULT_SETTINGS.unraidUrl);
    expect(parsed?.brightness).toBe(20);
    expect(parseSettings({ unraidUrl: 5 })?.unraidUrl).toBe("");
    expect(parseSettings({ unraidUrl: "http://tower.local" })?.unraidUrl).toBe("http://tower.local");
  });

  it("settings saved before the Weather source existed (no place) are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS, weatherLatitude: "52.52" };
    delete legacy["weatherPlace"];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.weatherPlace).toBeNull();
  });

  it("keeps a saved place and falls back to none for an invalid one, without touching other fields", () => {
    const place = {
      name: "Berlin",
      detail: "Germany",
      latitude: 52.52,
      longitude: 13.41,
      timeZone: "Europe/Berlin",
    };
    expect(parseSettings({ weatherPlace: place })?.weatherPlace).toEqual(place);
    for (const bad of [
      { ...place, timeZone: "auto" },
      { ...place, latitude: 91 },
      { ...place, name: "" },
      { ...place, name: "n".repeat(41) },
      { ...place, detail: "d".repeat(81) },
      { name: "Berlin" },
      "Berlin",
      5,
    ]) {
      const parsed = parseSettings({ ...DEFAULT_SETTINGS, brightness: 20, weatherPlace: bad });
      expect(parsed?.weatherPlace).toBeNull();
      expect(parsed?.brightness).toBe(20);
    }
  });

  it("settings saved before the LibreHardwareMonitor source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of [
      "lhmHost",
      "lhmPort",
      "lhmHue",
      "lhmHue2",
      "lhmTheme",
      "lhmConfigured",
      "lhmLayout",
      "lhmHistory",
    ]) {
      delete legacy[key];
    }
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toMatchObject({
      lhmHost: "localhost",
      lhmPort: 8085,
      lhmTheme: "dark",
      lhmConfigured: false,
      lhmLayout: ["cpu", "gpu", "ram"],
      lhmHistory: false,
    });
  });

  it("keeps valid LibreHardwareMonitor fields and falls back per field for invalid ones", () => {
    const valid = {
      lhmHost: "https://lhm.example.lan",
      lhmPort: 443,
      lhmHue: 0,
      lhmHue2: 255,
      lhmTheme: "light",
      lhmConfigured: true,
      lhmLayout: ["drives", "gpu"],
      lhmHistory: true,
    };
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...valid })).toMatchObject(valid);
    const parsed = parseSettings({
      ...DEFAULT_SETTINGS,
      brightness: 20,
      lhmHost: "h".repeat(263),
      lhmPort: 70000,
      lhmHue: 256,
      lhmHue2: -1,
      lhmTheme: "neon",
      lhmConfigured: "yes",
      lhmLayout: [],
      lhmHistory: "yes",
    });
    expect(parsed).toMatchObject({
      brightness: 20,
      lhmHost: DEFAULT_SETTINGS.lhmHost,
      lhmPort: DEFAULT_SETTINGS.lhmPort,
      lhmHue: DEFAULT_SETTINGS.lhmHue,
      lhmHue2: DEFAULT_SETTINGS.lhmHue2,
      lhmTheme: DEFAULT_SETTINGS.lhmTheme,
      lhmConfigured: false,
      lhmLayout: DEFAULT_SETTINGS.lhmLayout,
      lhmHistory: false,
    });
    // An unknown card, too many cards or a non-list fall back to the default cards.
    for (const lhmLayout of [["storage"], ["cpu", "gpu", "ram", "drives", "network"], "cpu"]) {
      expect(parseSettings({ ...DEFAULT_SETTINGS, lhmLayout })).toMatchObject({
        lhmLayout: DEFAULT_SETTINGS.lhmLayout,
      });
    }
    expect(parseSettings({ lhmPort: 1.5, lhmHue: -1 })).toMatchObject({
      lhmPort: 8085,
      lhmHue: DEFAULT_SETTINGS.lhmHue,
    });
  });

  it("settings saved before the RSS source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of ["rssFeeds", "rssHue", "rssHue2", "rssTheme", "rssPageSeconds"]) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.rssFeeds).toEqual([]);
  });

  it("keeps valid RSS fields and falls back per field for invalid ones", () => {
    const valid = {
      rssFeeds: ["https://a.example/feed", "https://b.example/rss"],
      rssHue: 0,
      rssHue2: 255,
      rssTheme: "light",
      rssPageSeconds: 100,
    };
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...valid })).toMatchObject(valid);
    expect(
      parseSettings({
        ...DEFAULT_SETTINGS,
        brightness: 20,
        rssFeeds: "https://a.example/",
        rssHue: 256,
        rssHue2: 1.5,
        rssTheme: "neon",
        rssPageSeconds: 45,
      }),
    ).toMatchObject({
      brightness: 20,
      rssFeeds: [],
      rssHue: DEFAULT_SETTINGS.rssHue,
      rssHue2: DEFAULT_SETTINGS.rssHue2,
      rssTheme: DEFAULT_SETTINGS.rssTheme,
      rssPageSeconds: DEFAULT_SETTINGS.rssPageSeconds,
    });
    // An address that is no feed address is dropped from the list, the others stay.
    expect(
      parseSettings({ ...DEFAULT_SETTINGS, rssFeeds: ["javascript:alert(1)", "https://a.example/feed"] })
        ?.rssFeeds,
    ).toEqual(["https://a.example/feed"]);
  });

  it("settings saved before the calendar source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(legacy)) if (key.startsWith("calendar")) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.calendarList).toEqual([]);
  });

  it("keeps valid calendar fields and falls back per field for invalid ones", () => {
    const valid = {
      calendarList: [{ id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" }],
      calendarHue: 0,
      calendarHue2: 255,
      calendarTheme: "light",
      calendarUseAppColors: false,
    };
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...valid })).toMatchObject(valid);
    expect(
      parseSettings({
        ...DEFAULT_SETTINGS,
        brightness: 20,
        calendarList: [{ id: "../x", kind: "url", name: "Family" }],
        calendarHue: 256,
        calendarHue2: 1.5,
        calendarTheme: "neon",
        calendarUseAppColors: "no",
      }),
    ).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });

  it("settings saved before the Discord source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of ["discordGuildId", "discordChannelId"]) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("settings saved before the Pi-hole source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete legacy["piholeUrl"];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("settings saved before the AdGuard Home source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete legacy["adguardhomeUrl"];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("settings saved before the Uptime Kuma source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(legacy)) if (key.startsWith("uptimekuma")) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid Uptime Kuma fields and falls back per field for invalid ones", () => {
    const valid = {
      uptimekumaUrl: "http://192.168.1.10:3001/status/home",
      uptimekumaHue: 0,
      uptimekumaHue2: 255,
      uptimekumaTheme: "light",
      uptimekumaUseAppColors: false,
    };
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...valid })).toMatchObject(valid);
    expect(
      parseSettings({
        ...DEFAULT_SETTINGS,
        brightness: 20,
        uptimekumaUrl: 42,
        uptimekumaHue: 256,
        uptimekumaHue2: 1.5,
        uptimekumaTheme: "neon",
        uptimekumaUseAppColors: "no",
      }),
    ).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });

  it("settings saved before the Beszel source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(legacy)) if (key.startsWith("beszel")) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid Beszel fields and falls back per field for invalid ones", () => {
    const valid = {
      beszelUrl: "http://192.168.1.10:8090",
      beszelSystem: "abc123def456ghi",
      beszelHue: 0,
      beszelHue2: 255,
      beszelTheme: "light",
      beszelLayout: ["systems", "gpu"],
      beszelHistory: false,
      beszelUseAppColors: false,
    };
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...valid })).toMatchObject(valid);
    expect(
      parseSettings({
        ...DEFAULT_SETTINGS,
        brightness: 20,
        beszelUrl: 42,
        beszelSystem: "a b",
        beszelHue: 256,
        beszelHue2: 1.5,
        beszelTheme: "neon",
        beszelLayout: ["storage"],
        beszelHistory: "no",
        beszelUseAppColors: "no",
      }),
    ).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
  });

  it("settings saved before the Custom API source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(legacy)) if (key.startsWith("customapi")) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps the own cards and drops only a damaged one", () => {
    const good = ownCard("main", "Solar", { hue: 0, hue2: 255, theme: "light", useAppColors: false });
    const other = ownCard("00000001", "Heating");
    // Each path is allowed on its own, but together they are more than the settings may hold.
    const path = pathOf(...Array.from({ length: 12 }, () => "k".repeat(200)));
    const fields = Array.from({ length: 8 }, () => ({ label: "", path, display: numberDisplay("graph") }));
    const tooLarge = Array.from({ length: 4 }, () => ({ type: "values", title: "", fields }));
    const damaged = [
      { ...other, setup: { ...other.setup, cards: [] } },
      { ...other, setup: { ...other.setup, cards: tooLarge } },
      { ...other, setup: { ...other.setup, title: " " } },
      { ...other, id: "../x" },
      { ...other, hue: 256 },
      good,
      5,
    ];
    for (const card of damaged) {
      const raw = { ...DEFAULT_SETTINGS, brightness: 20, customapiCards: [good, card] };
      expect(parseSettings(raw)).toEqual({ ...DEFAULT_SETTINGS, brightness: 20, customapiCards: [good] });
      expect(invalidSettings(raw)).toEqual(["customapiCards"]);
    }
    expect(parseSettings({ ...DEFAULT_SETTINGS, customapiCards: 5 })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ customapiCards: [good, other] })?.customapiCards).toEqual([good, other]);
  });

  it("takes over the only card of 0.19.0", () => {
    const before: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete before["customapiCards"];
    const { setup } = ownCard("main", "Solar");
    const raw = {
      ...before,
      screenMode: "customapi",
      switcherOrder: ["rss", "customapi"],
      customapiSetup: setup,
      customapiHue: 1,
      customapiHue2: 2,
      customapiTheme: "light",
      customapiUseAppColors: false,
    };
    expect(hasCompleteSettings(raw)).toBe(true);
    expect(invalidSettings(raw)).toEqual([]);
    expect(parseSettings(raw)).toEqual({
      ...before,
      screenMode: "customapi:main",
      switcherOrder: ["rss", "customapi:main"],
      customapiCards: [
        { id: "main", setup, hue: 1, hue2: 2, theme: "light", useAppColors: false, roundSection: 0 },
      ],
    });
  });

  it("settings saved before the OpenRouter source existed are still complete", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete legacy["openrouterBudget"];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps a saved OpenRouter budget and falls back for an invalid one", () => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, openrouterBudget: "24.50" })).toMatchObject({
      openrouterBudget: "24.50",
    });
    expect(parseSettings({ ...DEFAULT_SETTINGS, openrouterBudget: 42 })).toMatchObject({
      openrouterBudget: "",
    });
    expect(parseSettings({ ...DEFAULT_SETTINGS, openrouterBudget: "1".repeat(11) })).toMatchObject({
      openrouterBudget: "",
    });
  });

  it("settings saved before the Clock source existed are still complete and get the design colours", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of ["clockHuePrimary", "clockHueSecondary", "clockMinimal"]) delete legacy[key];
    expect(hasCompleteSettings(legacy)).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps a saved Pi-hole address and falls back for an invalid one", () => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, piholeUrl: "http://pi.hole" })).toMatchObject({
      piholeUrl: "http://pi.hole",
    });
    expect(parseSettings({ ...DEFAULT_SETTINGS, piholeUrl: 42 })).toMatchObject({ piholeUrl: "" });
  });

  it("keeps a saved AdGuard Home address and falls back for an invalid one", () => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, adguardhomeUrl: "http://192.168.1.2:3000" })).toMatchObject({
      adguardhomeUrl: "http://192.168.1.2:3000",
    });
    expect(parseSettings({ ...DEFAULT_SETTINGS, adguardhomeUrl: 42 })).toMatchObject({ adguardhomeUrl: "" });
  });

  it("keeps valid Discord IDs and falls back per field for invalid ones", () => {
    const valid = { discordGuildId: "123456789012345678", discordChannelId: "" };
    expect(parseSettings({ ...DEFAULT_SETTINGS, ...valid })).toMatchObject(valid);
    expect(
      parseSettings({ ...DEFAULT_SETTINGS, discordGuildId: "../etc", discordChannelId: 42 }),
    ).toMatchObject({ discordGuildId: "", discordChannelId: "" });
  });

  it("hasCompleteSettings is false for partial or invalid payloads", () => {
    for (const raw of [{}, null, "text"]) expect(hasCompleteSettings(raw)).toBe(false);
    expect(hasCompleteSettings({ brightness: 25 })).toBe(false);
    expect(hasCompleteSettings({ ...DEFAULT_SETTINGS, brightness: 999 })).toBe(false);
    expect(hasCompleteSettings(DEFAULT_SETTINGS)).toBe(true);
  });
});

describe("availableScreenModes", () => {
  const none = {
    websiteUrl: "",
    galleryFolder: "",
    cardReady: (mode: string) => mode === "clock",
    ownModes: [],
  };

  it("offers only the ready cards when no website and no gallery is configured (never the test pattern)", () => {
    expect(availableScreenModes(none)).toEqual(["clock"]);
  });

  it("adds each source once it is configured, in menu order", () => {
    expect(
      availableScreenModes({
        websiteUrl: " https://example.com/ ",
        galleryFolder: "C:/Bilder",
        cardReady: () => true,
        ownModes: ["customapi:main", "customapi:00000001"],
      }),
    ).toEqual([
      "clock",
      "website",
      "gallery",
      "steam",
      "openrouter",
      "unraid",
      "weather",
      "lhm",
      "rss",
      "calendar",
      "discord",
      "pihole",
      "adguardhome",
      "uptimekuma",
      "beszel",
      "mediaplayer",
      "customapi:main",
      "customapi:00000001",
    ]);
    expect(
      availableScreenModes({ ...none, cardReady: (mode) => mode === "rss" || mode === "steam" }),
    ).toEqual(["steam", "rss"]);
  });

  it("rejects URLs the website view would not load", () => {
    for (const websiteUrl of ["example.com", "file:///C:/x.html", "javascript:alert(1)", "   "]) {
      expect(availableScreenModes({ ...none, websiteUrl })).toEqual(["clock"]);
    }
  });
});

/**
 * Whether the full default settings with these fields changed are still valid.
 * @param patch the fields to change
 * @returns true when the schema accepts the result
 */
function accepts(patch: Record<string, unknown>): boolean {
  return AppSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...patch }).success;
}

describe("what the saved settings accept", () => {
  it("knows exactly these orientations and content modes (the saved codes)", () => {
    expect(OrientationSchema.options).toEqual([
      "portrait",
      "landscape",
      "reverse_portrait",
      "reverse_landscape",
    ]);
    expect(BuiltInModeSchema.options).toEqual([
      "test",
      "clock",
      "website",
      "gallery",
      "steam",
      "openrouter",
      "unraid",
      "weather",
      "lhm",
      "rss",
      "calendar",
      "discord",
      "pihole",
      "adguardhome",
      "uptimekuma",
      "beszel",
      "mediaplayer",
    ]);
    expect(TEMPLATE_MODES.filter((name) => name !== "customapi")).toEqual(
      BuiltInModeSchema.options.filter((m) => !["test", "website", "gallery"].includes(m)),
    );
  });

  it("offers every content mode except the test pattern to the switcher", () => {
    expect(BuiltInSourceSchema.options).toEqual(BuiltInModeSchema.options.filter((m) => m !== "test"));
    expect(SwitcherSourceSchema.safeParse("test").success).toBe(false);
    expect(SwitcherSourceSchema.safeParse("customapi:main").success).toBe(true);
  });

  it("accepts the four rotation intervals and nothing else", () => {
    for (const minutes of [1, 2, 5, 10]) expect(SwitcherIntervalSchema.safeParse(minutes).success).toBe(true);
    for (const minutes of [0, 3, 11, 1.5, "1"])
      expect(SwitcherIntervalSchema.safeParse(minutes).success).toBe(false);
  });

  it("accepts a rotation list of up to 32 sources, drops duplicates and keeps the order", () => {
    expect(SwitcherOrderSchema.safeParse(Array.from({ length: 32 }, () => "rss")).success).toBe(true);
    expect(SwitcherOrderSchema.safeParse(Array.from({ length: 33 }, () => "rss")).success).toBe(false);
    expect(SwitcherOrderSchema.parse(["rss", "clock", "rss", "weather", "clock"])).toEqual([
      "rss",
      "clock",
      "weather",
    ]);
    expect(SwitcherOrderSchema.safeParse(["test"]).success).toBe(false);
  });

  it("accepts an empty Discord ID or a 15 to 20 digit one, nothing else", () => {
    for (const id of ["", "1".repeat(15), "1".repeat(20)])
      expect(DiscordIdSettingSchema.safeParse(id).success).toBe(true);
    for (const id of ["1".repeat(14), "1".repeat(21), "abc", " ", "12345678901234x"]) {
      expect(DiscordIdSettingSchema.safeParse(id).success).toBe(false);
    }
  });

  it("holds the numbers to their limits, on both sides", () => {
    expect(accepts({ brightness: 0 })).toBe(true);
    expect(accepts({ brightness: 100 })).toBe(true);
    expect(accepts({ galleryDurationSec: 10 })).toBe(true);
    expect(accepts({ galleryDurationSec: 120 })).toBe(true);
    expect(accepts({ galleryDurationSec: 9 })).toBe(false);
    expect(accepts({ galleryDurationSec: 121 })).toBe(false);
    expect(accepts({ galleryDurationSec: 30.5 })).toBe(false);
  });

  it("holds the text fields to their length limits, on both sides", () => {
    const limits: [string, number][] = [
      ["websiteUrl", 2048],
      ["galleryFolder", 4096],
      ["steamId", 32],
      ["unraidUrl", 2048],
      ["piholeUrl", 2048],
      ["adguardhomeUrl", 2048],
      ["uptimekumaUrl", 2048],
      ["beszelUrl", 2048],
      ["lhmHost", LHM_ADDRESS_MAX_LENGTH],
      ["openrouterBudget", OPENROUTER_BUDGET_INPUT_MAX_LENGTH],
    ];
    for (const [field, max] of limits) {
      expect(accepts({ [field]: "a".repeat(max) }), field).toBe(true);
      expect(accepts({ [field]: "a".repeat(max + 1) }), field).toBe(false);
    }
  });

  it("starts with these defaults", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      orientation: "portrait",
      screenMode: "clock",
      websiteUrl: "",
      galleryFolder: "",
      galleryDurationSec: 30,
      galleryCover: false,
      steamId: "",
      unraidUrl: "",
      weatherPlace: null,
      switcherEnabled: false,
      switcherIntervalMin: 1,
      switcherOrder: [],
      lhmConfigured: false,
      rssFeeds: [],
      discordGuildId: "",
      discordChannelId: "",
      piholeUrl: "",
      adguardhomeUrl: "",
      openrouterBudget: "",
      appUseWindowColors: false,
      clockUseAppColors: true,
      lhmUseAppColors: true,
      rssUseAppColors: true,
      mediaplayerPriority: false,
      websiteScroll: null,
    });
  });

  it("keeps the scroll position of the website with its address, and drops only a broken one", () => {
    const saved = { url: "https://example.com/", x: 0, y: 640 };
    expect(parseSettings({ ...DEFAULT_SETTINGS, websiteScroll: saved })?.websiteScroll).toEqual(saved);
    for (const broken of [
      { url: "https://example.com/", x: 0, y: -1 },
      { url: "https://example.com/", x: 0, y: 1.5 },
      { url: "https://example.com/", x: 0, y: 1_000_001 },
      { url: "x".repeat(2049), x: 0, y: 0 },
      { x: 0, y: 10 },
      "top",
    ]) {
      const parsed = parseSettings({
        ...DEFAULT_SETTINGS,
        websiteUrl: "https://example.com/",
        websiteScroll: broken,
      });
      expect(parsed?.websiteScroll).toBeNull();
      expect(parsed?.websiteUrl).toBe("https://example.com/");
    }
  });

  it("fills every field that older versions did not save with the same defaults as the start", () => {
    const required = {
      brightness: DEFAULT_SETTINGS.brightness,
      orientation: DEFAULT_SETTINGS.orientation,
      screenMode: DEFAULT_SETTINGS.screenMode,
      websiteUrl: DEFAULT_SETTINGS.websiteUrl,
      galleryFolder: DEFAULT_SETTINGS.galleryFolder,
      galleryDurationSec: DEFAULT_SETTINGS.galleryDurationSec,
      galleryCover: DEFAULT_SETTINGS.galleryCover,
    };
    expect(AppSettingsSchema.parse(required)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("offers the website for a plain http address as well as for an https one", () => {
    const none = {
      websiteUrl: "",
      galleryFolder: "",
      cardReady: () => false,
      ownModes: [],
    };
    expect(availableScreenModes({ ...none, websiteUrl: "http://example.com/" })).toContain("website");
    expect(availableScreenModes({ ...none, websiteUrl: "https://example.com/" })).toContain("website");
    expect(availableScreenModes({ ...none, websiteUrl: "ftp://example.com/" })).not.toContain("website");
  });

  it("does not offer the gallery for a folder of only blanks", () => {
    const none = {
      websiteUrl: "",
      galleryFolder: "  \t ",
      cardReady: () => false,
      ownModes: [],
    };
    expect(availableScreenModes(none)).not.toContain("gallery");
    expect(availableScreenModes({ ...none, galleryFolder: " C:\\pictures " })).toContain("gallery");
  });
});
