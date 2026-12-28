import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IpcArgsSchemas } from "../shared/ipc";
import { DEFAULT_SETTINGS, TEMPLATE_MODES } from "../shared/settings";
import type { AppSettings, TemplateMode } from "../shared/settings";
import { SECRET_MODES, SOURCES } from "./registry";
import { ownCard } from "./customapi/testData";
import type { SourceDescriptor } from "../sourcekit/sourceDescriptor";
import { cardPages } from "../../scripts/source-pages.mjs";

const TABLE: Readonly<Record<TemplateMode, SourceDescriptor>> = SOURCES;

/** The settings of an app whose sources are all set up. */
const SET_UP: AppSettings = {
  ...DEFAULT_SETTINGS,
  steamId: "76561198000000000",
  unraidUrl: "http://192.168.1.10",
  weatherPlace: {
    name: "Berlin",
    detail: "Germany",
    latitude: 52.52,
    longitude: 13.41,
    timeZone: "Europe/Berlin",
  },
  rssFeeds: ["https://feed.example.test/rss.xml"],
  calendarList: [{ id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" }],
  discordGuildId: "123456789012345678",
  piholeUrl: "http://192.168.1.2",
  adguardhomeUrl: "http://192.168.1.3:3000",
  uptimekumaUrl: "http://192.168.1.10:3001/status/home",
  beszelUrl: "http://192.168.1.10:8090",
  beszelSystem: "abc123def456ghi",
  customapiCards: [ownCard("main")],
};

/**
 * The address a secret belongs to.
 * @param mode the source
 * @param patch the settings that differ from {@link SET_UP}
 * @returns its origin, or null
 */
function origin(
  mode: "unraid" | "lhm" | "pihole" | "adguardhome" | "beszel",
  patch: Partial<AppSettings>,
): string | null {
  return SOURCES[mode].secret.address.origin({ ...SET_UP, ...patch });
}

describe("the source table", () => {
  it("has one row per card source, in menu order", () => {
    expect(Object.keys(SOURCES)).toEqual([...TEMPLATE_MODES]);
  });

  it("names every card page folder exactly once", () => {
    const folders = cardPages(join(__dirname, "../..")).map(({ name }) => name);
    expect(TEMPLATE_MODES.map((mode) => TABLE[mode].templateDir).toSorted()).toEqual(folders.toSorted());
  });

  it("gives every source a schema that refuses something that is no card", () => {
    for (const mode of TEMPLATE_MODES) {
      expect(TABLE[mode].cardSchema.safeParse({ kind: "bogus" }).success).toBe(false);
    }
  });

  it("lists only settings that exist, each for one source", () => {
    const keys = TEMPLATE_MODES.flatMap((mode) => TABLE[mode].settingKeys);
    for (const key of keys) expect(DEFAULT_SETTINGS).toHaveProperty(key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("knows the cards that can follow the app colours: the ones with a setting for it", () => {
    // Each own card has a setting of its own.
    expect(TABLE.customapi.followsAppColors).toBe(true);
    for (const mode of TEMPLATE_MODES.filter((name) => name !== "customapi")) {
      expect(TABLE[mode].followsAppColors).toBe(`${mode}UseAppColors` in DEFAULT_SETTINGS);
    }
  });
});

describe("the secrets", () => {
  it("keep the file names and variables that existing installations use", () => {
    expect(
      SECRET_MODES.map((mode) => {
        const { file, variable, address, optional } = SOURCES[mode].secret;
        return [mode, file, variable, address?.file ?? null, optional];
      }),
    ).toEqual([
      ["steam", "steam-key.bin", "STEAM_API_KEY", null, false],
      ["openrouter", "openrouter-key.bin", "OPENROUTER_API_KEY", null, false],
      ["unraid", "unraid-key.bin", "UNRAID_API_KEY", "unraid-origin.txt", false],
      ["lhm", "lhm-login.bin", "LHM_LOGIN", "lhm-origin.txt", true],
      ["discord", "discord-token.bin", "DISCORD_BOT_TOKEN", null, false],
      ["pihole", "pihole-password.bin", "PIHOLE_PASSWORD", "pihole-origin.txt", false],
      ["adguardhome", "adguardhome-login.bin", "ADGUARDHOME_LOGIN", "adguardhome-origin.txt", true],
      ["beszel", "beszel-login.bin", "BESZEL_LOGIN", "beszel-origin.txt", false],
      ["customapi", "customapi-connection.bin", "CUSTOMAPI_CONNECTION", null, false],
    ]);
  });

  it("are saved, deleted and asked for over channels of their own source", () => {
    for (const mode of SECRET_MODES) {
      // The address of an own card is saved and deleted with the card.
      const actions = mode === "customapi" ? ["change"] : ["saveSecret", "clearSecret"];
      for (const action of ["status", ...actions]) {
        expect(IpcArgsSchemas).toHaveProperty([`${mode}:${action}`]);
      }
    }
  });

  it("belong to the origin of the address in the settings, if it has a usable one", () => {
    expect(origin("unraid", { unraidUrl: "http://192.168.1.10/login" })).toBe("http://192.168.1.10");
    expect(origin("unraid", { unraidUrl: "" })).toBeNull();
    expect(origin("pihole", { piholeUrl: "http://192.168.1.2/admin/" })).toBe("http://192.168.1.2");
    expect(origin("pihole", { piholeUrl: "" })).toBeNull();
    expect(origin("adguardhome", { adguardhomeUrl: "192.168.1.3:3000/login.html" })).toBe(
      "http://192.168.1.3:3000",
    );
    expect(origin("adguardhome", { adguardhomeUrl: "" })).toBeNull();
    expect(origin("beszel", { beszelUrl: "192.168.1.10:8090/system/x" })).toBe("http://192.168.1.10:8090");
    expect(origin("beszel", { beszelUrl: "" })).toBeNull();
    expect(origin("lhm", { lhmHost: "192.168.1.5", lhmPort: 8086 })).toBe("http://192.168.1.5:8086");
    expect(origin("lhm", { lhmHost: "not a host!" })).toBeNull();
  });
});

describe("ready", () => {
  /** The sources that the default settings do not set up. */
  const NEEDS_SETTINGS = new Set<string>([
    "steam",
    "unraid",
    "weather",
    "rss",
    "calendar",
    "discord",
    "pihole",
    "adguardhome",
    "uptimekuma",
    "beszel",
    "customapi",
  ]);

  it.each(TEMPLATE_MODES)("%s: set up with its settings and its secret, and not without them", (mode) => {
    const { ready, secret } = TABLE[mode];
    expect(ready(SET_UP, true)).toBe(true);
    expect(ready(SET_UP, false)).toBe(secret === null || secret.optional);
    expect(ready(DEFAULT_SETTINGS, true)).toBe(!NEEDS_SETTINGS.has(mode));
  });

  it("refuses an address or an ID that cannot be used, and accepts a SteamID with spaces around it", () => {
    expect(SOURCES.steam.ready({ ...SET_UP, steamId: "123" }, true)).toBe(false);
    expect(SOURCES.steam.ready({ ...SET_UP, steamId: " 76561198000000000 " }, true)).toBe(true);
    expect(SOURCES.unraid.ready({ ...SET_UP, unraidUrl: "not a url ::" }, true)).toBe(false);
    expect(SOURCES.pihole.ready({ ...SET_UP, piholeUrl: "not a url ::" }, true)).toBe(false);
    expect(SOURCES.adguardhome.ready({ ...SET_UP, adguardhomeUrl: "not a url ::" })).toBe(false);
    expect(SOURCES.beszel.ready({ ...SET_UP, beszelUrl: "ftp://x" }, true)).toBe(false);
    expect(SOURCES.beszel.ready({ ...SET_UP, beszelSystem: "" }, true)).toBe(false);
    const dashboard = "http://192.168.1.10:3001/dashboard";
    expect(SOURCES.uptimekuma.ready({ ...SET_UP, uptimekumaUrl: dashboard })).toBe(false);
    expect(SOURCES.lhm.ready({ ...SET_UP, lhmHost: "not a host!" })).toBe(false);
  });
});
