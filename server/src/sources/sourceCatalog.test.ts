import { describe, expect, it, vi } from "vitest";
import type { SafeStorageLike } from "../../../src/core/keyStore";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { ownCard } from "../../../src/sources/customapi/testData";
import { memorySettings } from "../../../src/sources/customapi/host/testSettings";
import type { CardBrowser } from "../render/chromiumCardHost";
import { InProcessIpc } from "./inProcessIpc";
import { nodeSourceEnvironment } from "./nodeEnvironment";
import { sourceCatalog } from "./sourceCatalog";
import type { ServerTemplateMode } from "./sourceCatalog";
import { templateSources } from "./sourceManager";
import { SOURCE_TABLE } from "./sourceTable";
import type { ServerScreenMode } from "./sourceTable";

const catalog = sourceCatalog({ tree: async () => ({}) });
const MODES = Object.keys(catalog) as ServerTemplateMode[];

const HEATING = ownCard("00000001", "Heating");

/** The settings of a fully set-up server. */
const SET_UP: AppSettings = {
  ...DEFAULT_SETTINGS,
  steamId: "76561198000000000",
  unraidUrl: "http://192.168.1.10",
  weatherPlace: {
    name: "Testville",
    detail: "Testshire",
    latitude: 51.5,
    longitude: -0.12,
    timeZone: "Europe/London",
  },
  rssFeeds: ["https://feed.example.test/rss.xml"],
  calendarList: [{ id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" }],
  discordGuildId: "123456789012345678",
  discordChannelId: "223456789012345678",
  piholeUrl: "http://192.168.1.2",
  adguardhomeUrl: "http://192.168.1.3:3000",
  uptimekumaUrl: "http://192.168.1.10:3001/status/home",
  beszelUrl: "http://192.168.1.10:8090",
  beszelSystem: "abc123def456ghi",
  customapiCards: [ownCard("main", "Solar"), HEATING],
  openrouterBudget: "25",
};

/**
 * A screen mode of a source: for the own cards the one of the second card.
 * @param source the source
 * @returns the mode
 */
const modeOf = (source: ServerTemplateMode): ServerScreenMode =>
  source === "customapi" ? "customapi:00000001" : source;

/**
 * Start a source's module call against a recording IPC.
 * @param mode the mode
 * @param settings the settings
 * @returns what `invoke` got
 */
async function startCall(mode: ServerTemplateMode, settings: AppSettings): Promise<unknown[][]> {
  const invoke = vi.fn(async () => undefined);
  await catalog[mode].spec.start({ invoke } as unknown as InProcessIpc, settings, modeOf(mode));
  return invoke.mock.calls as unknown[][];
}

/**
 * What a source's `restyle` sends over the IPC.
 * @param mode the mode
 * @param settings the settings
 * @returns what `send` got
 */
function restyleCall(mode: ServerTemplateMode, settings: AppSettings): unknown[][] {
  const send = vi.fn();
  catalog[mode].spec.restyle?.({ send } as unknown as InProcessIpc, settings, modeOf(mode));
  return send.mock.calls as unknown[][];
}

/**
 * Whether a catalog source counts as set up.
 * @param mode the mode
 * @param settings the settings
 * @param hasSecret whether its module holds its secret
 * @returns the answer of the catalog
 */
function ready(mode: ServerTemplateMode, settings: AppSettings, hasSecret: boolean): boolean {
  const modes = catalog[mode].usableModes(settings, { hasKey: hasSecret, encryptionAvailable: true });
  if (modes.length > 0) expect(modes).toEqual([mode]);
  return modes.length > 0;
}

describe("the source catalog", () => {
  it("has the card page and the channel prefix of every row of the source table", () => {
    for (const mode of MODES) {
      const row = SOURCE_TABLE[mode];
      expect(row.kind).toBe("template");
      if (row.kind === "template") expect(catalog[mode].spec.templateDir).toBe(row.templateDir);
      expect(catalog[mode].spec.prefix).toBe(mode);
    }
    expect(MODES.toSorted()).toEqual(
      Object.entries(SOURCE_TABLE)
        .filter(([, row]) => row.kind === "template")
        .map(([mode]) => mode)
        .toSorted(),
    );
  });

  it("gives every source a name for the log, and no two the same", () => {
    const names = MODES.map((mode) => catalog[mode].spec.name);
    expect(names.every((name) => name.trim() !== "")).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it("registers every module on one registrar without a clash", () => {
    const ipc = new InProcessIpc();
    const env = nodeSourceEnvironment({
      ipc,
      dataDir: "/data",
      safeStorage: {} as SafeStorageLike,
      settings: memorySettings(),
    });
    const sources = templateSources(
      {
        ipc,
        env,
        browser: {} as CardBrowser,
        templatesDir: "/app/dist/templates",
        display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
        log: { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      },
      catalog,
    );
    expect([...sources.keys()]).toEqual(MODES);
  });

  describe("starts a module like the exe's renderer", () => {
    it("steam with the SteamID", async () => {
      expect(await startCall("steam", SET_UP)).toEqual([["steam:start", "76561198000000000"]]);
    });

    it("unraid, pihole and adguardhome with what the settings hold", async () => {
      expect(await startCall("unraid", SET_UP)).toEqual([["unraid:start", "http://192.168.1.10"]]);
      expect(await startCall("pihole", SET_UP)).toEqual([["pihole:start", "http://192.168.1.2"]]);
      expect(await startCall("adguardhome", SET_UP)).toEqual([
        ["adguardhome:start", "http://192.168.1.3:3000"],
      ]);
    });

    it("openrouter with the budget as a number, or none for a text that is no amount", async () => {
      expect(await startCall("openrouter", SET_UP)).toEqual([["openrouter:start", 25]]);
      expect(await startCall("openrouter", { ...SET_UP, openrouterBudget: "" })).toEqual([
        ["openrouter:start", null],
      ]);
      expect(await startCall("openrouter", { ...SET_UP, openrouterBudget: "lots" })).toEqual([
        ["openrouter:start", null],
      ]);
    });

    it("weather with the place, and not at all without one", async () => {
      expect(await startCall("weather", SET_UP)).toEqual([
        ["weather:start", 51.5, -0.12, "Europe/London", "Testville"],
      ]);
      await expect(startCall("weather", { ...SET_UP, weatherPlace: null })).rejects.toThrow();
      // A rejected promise, not a throw, and no call to the module.
      const invoke = vi.fn(async () => undefined);
      let pending: Promise<unknown> = Promise.resolve();
      expect(() => {
        pending = catalog.weather.spec.start(
          { invoke } as unknown as InProcessIpc,
          {
            ...SET_UP,
            weatherPlace: null,
          },
          "weather",
        );
      }).not.toThrow();
      await expect(pending).rejects.toBeInstanceOf(Error);
      // It says why (any text; no wording is fixed here).
      expect(((await pending.catch((error: unknown) => error)) as Error).message).not.toBe("");
      expect(invoke).not.toHaveBeenCalled();
    });

    it("discord with the server and the channel", async () => {
      expect(await startCall("discord", SET_UP)).toEqual([
        ["discord:start", "123456789012345678", "223456789012345678"],
      ]);
    });

    it("the cards that have colours: the app's while the box is ticked, else their own", async () => {
      const colours = { appHuePrimary: 11, appHueSecondary: 22 };
      const own = {
        clockHuePrimary: 1,
        clockHueSecondary: 2,
        lhmHue: 3,
        lhmHue2: 4,
        rssHue: 5,
        rssHue2: 6,
        calendarHue: 7,
        calendarHue2: 8,
        uptimekumaHue: 9,
        uptimekumaHue2: 10,
        beszelHue: 14,
        beszelHue2: 15,
        customapiCards: [{ ...HEATING, hue: 12, hue2: 13 }],
      };
      const followed = { ...SET_UP, ...colours, ...own };
      const free = {
        ...followed,
        clockUseAppColors: false,
        lhmUseAppColors: false,
        rssUseAppColors: false,
        calendarUseAppColors: false,
        uptimekumaUseAppColors: false,
        beszelUseAppColors: false,
        customapiCards: [{ ...HEATING, hue: 12, hue2: 13, useAppColors: false }],
      };
      expect((await startCall("clock", followed))[0]).toEqual(["clock:start", 11, 22, followed.clockMinimal]);
      expect((await startCall("clock", free))[0]).toEqual(["clock:start", 1, 2, free.clockMinimal]);
      expect((await startCall("lhm", followed))[0]?.slice(3, 5)).toEqual([11, 22]);
      expect((await startCall("lhm", free))[0]?.slice(3, 5)).toEqual([3, 4]);
      expect((await startCall("rss", followed))[0]?.slice(2, 4)).toEqual([11, 22]);
      expect((await startCall("rss", free))[0]?.slice(2, 4)).toEqual([5, 6]);
      expect((await startCall("calendar", followed))[0]?.slice(2, 4)).toEqual([11, 22]);
      expect((await startCall("calendar", free))[0]?.slice(2, 4)).toEqual([7, 8]);
      expect((await startCall("uptimekuma", followed))[0]?.slice(2, 4)).toEqual([11, 22]);
      expect((await startCall("uptimekuma", free))[0]?.slice(2, 4)).toEqual([9, 10]);
      expect((await startCall("beszel", followed))[0]?.slice(3, 5)).toEqual([11, 22]);
      expect((await startCall("beszel", free))[0]?.slice(3, 5)).toEqual([14, 15]);
      expect((await startCall("customapi", followed))[0]?.slice(3, 5)).toEqual([11, 22]);
      expect((await startCall("customapi", free))[0]?.slice(3, 5)).toEqual([12, 13]);
    });

    describe("recolours a card that is shown", () => {
      const colours = { appHuePrimary: 11, appHueSecondary: 22 };

      it("the cards that follow the app's colours get them over their own setStyle channel", () => {
        const settings = { ...SET_UP, ...colours };
        expect(restyleCall("clock", settings)).toEqual([["clock:setStyle", 11, 22, settings.clockMinimal]]);
        expect(restyleCall("lhm", settings)).toEqual([["lhm:setStyle", 11, 22, settings.lhmTheme]]);
        expect(restyleCall("rss", settings)).toEqual([["rss:setStyle", 11, 22, settings.rssTheme]]);
        expect(restyleCall("calendar", settings)).toEqual([
          ["calendar:setStyle", 11, 22, settings.calendarTheme],
        ]);
        expect(restyleCall("uptimekuma", settings)).toEqual([
          ["uptimekuma:setStyle", 11, 22, settings.uptimekumaTheme],
        ]);
        expect(restyleCall("beszel", settings)).toEqual([["beszel:setStyle", 11, 22, settings.beszelTheme]]);
        expect(restyleCall("customapi", settings)).toEqual([
          ["customapi:setStyle", 11, 22, HEATING.theme, HEATING.roundSection],
        ]);
      });

      it("a card with colours of its own gets nothing, so the display is not redrawn for nothing", () => {
        const free = {
          ...SET_UP,
          ...colours,
          clockUseAppColors: false,
          lhmUseAppColors: false,
          rssUseAppColors: false,
          calendarUseAppColors: false,
          uptimekumaUseAppColors: false,
          beszelUseAppColors: false,
          customapiCards: [{ ...HEATING, useAppColors: false }],
        };
        for (const mode of ["clock", "lhm", "rss", "calendar", "uptimekuma", "beszel", "customapi"] as const)
          expect(restyleCall(mode, free)).toEqual([]);
      });

      it("only the sources that have colours of the app have a way to be recoloured", () => {
        const recolourable = MODES.filter((mode) => catalog[mode].spec.restyle !== undefined);
        expect(recolourable.toSorted()).toEqual([
          "beszel",
          "calendar",
          "clock",
          "customapi",
          "lhm",
          "rss",
          "uptimekuma",
        ]);
      });
    });

    it("lhm with the address, theme, cards and history; rss with the feeds, theme and page time", async () => {
      expect(await startCall("lhm", { ...SET_UP, lhmLayout: ["cpu"], lhmHistory: true })).toEqual([
        [
          "lhm:start",
          SET_UP.lhmHost,
          SET_UP.lhmPort,
          SET_UP.appHuePrimary,
          SET_UP.appHueSecondary,
          SET_UP.lhmTheme,
          ["cpu"],
          true,
        ],
      ]);
      expect(await startCall("rss", SET_UP)).toEqual([
        [
          "rss:start",
          SET_UP.rssFeeds,
          SET_UP.appHuePrimary,
          SET_UP.appHueSecondary,
          SET_UP.rssTheme,
          SET_UP.rssPageSeconds,
        ],
      ]);
    });

    it("the calendar with its list and theme", async () => {
      expect(await startCall("calendar", SET_UP)).toEqual([
        [
          "calendar:start",
          SET_UP.calendarList,
          SET_UP.appHuePrimary,
          SET_UP.appHueSecondary,
          SET_UP.calendarTheme,
        ],
      ]);
    });

    it("Uptime Kuma with the address as typed and the theme", async () => {
      expect(await startCall("uptimekuma", SET_UP)).toEqual([
        [
          "uptimekuma:start",
          SET_UP.uptimekumaUrl,
          SET_UP.appHuePrimary,
          SET_UP.appHueSecondary,
          SET_UP.uptimekumaTheme,
        ],
      ]);
    });

    it("Beszel with the address, the server, the theme, the cards and whether graphs are drawn", async () => {
      expect(
        await startCall("beszel", { ...SET_UP, beszelLayout: ["systems"], beszelHistory: false }),
      ).toEqual([
        [
          "beszel:start",
          SET_UP.beszelUrl,
          SET_UP.beszelSystem,
          SET_UP.appHuePrimary,
          SET_UP.appHueSecondary,
          SET_UP.beszelTheme,
          ["systems"],
          false,
        ],
      ]);
    });

    it("the own card of the mode with its id, setup and theme, and not at all when it is gone", async () => {
      expect(await startCall("customapi", SET_UP)).toEqual([
        [
          "customapi:start",
          HEATING.id,
          HEATING.setup,
          SET_UP.appHuePrimary,
          SET_UP.appHueSecondary,
          HEATING.theme,
          HEATING.roundSection,
        ],
      ]);
      await expect(startCall("customapi", DEFAULT_SETTINGS)).rejects.toThrow("does not exist");
      // Its colours can still be asked for: it was deleted a moment ago.
      expect(restyleCall("customapi", DEFAULT_SETTINGS)).toEqual([]);
    });
  });

  describe("knows when a source is set up", () => {
    it("the clock and the host's sensors always", () => {
      expect(ready("clock", DEFAULT_SETTINGS, false)).toBe(true);
      expect(ready("lhm", DEFAULT_SETTINGS, false)).toBe(true);
      expect(ready("lhm", { ...DEFAULT_SETTINGS, lhmHost: "not a host!" }, false)).toBe(false);
    });

    it("the sources without a secret by their settings", () => {
      expect(ready("weather", DEFAULT_SETTINGS, false)).toBe(false);
      expect(ready("weather", SET_UP, false)).toBe(true);
      expect(ready("rss", DEFAULT_SETTINGS, false)).toBe(false);
      expect(ready("rss", SET_UP, false)).toBe(true);
      expect(ready("calendar", DEFAULT_SETTINGS, false)).toBe(false);
      expect(ready("calendar", SET_UP, false)).toBe(true);
    });

    it("Uptime Kuma by the address of a status page", () => {
      expect(ready("uptimekuma", DEFAULT_SETTINGS, false)).toBe(false);
      expect(ready("uptimekuma", SET_UP, false)).toBe(true);
      const dashboard = { ...SET_UP, uptimekumaUrl: "http://192.168.1.10:3001/dashboard" };
      expect(ready("uptimekuma", dashboard, false)).toBe(false);
    });

    it("AdGuard Home by its address, as its login is optional", () => {
      expect(ready("adguardhome", DEFAULT_SETTINGS, false)).toBe(false);
      expect(ready("adguardhome", SET_UP, false)).toBe(true);
    });

    it("exactly the sources that keep a secret are asked for it", () => {
      const withSecret = MODES.filter((mode) => catalog[mode].secret);
      expect(withSecret.toSorted()).toEqual([
        "beszel",
        "customapi",
        "discord",
        "openrouter",
        "pihole",
        "steam",
        "unraid",
      ]);
    });

    it("the Steam card with a SteamID that has spaces around it", () => {
      expect(ready("steam", { ...SET_UP, steamId: " 76561198000000000 " }, true)).toBe(true);
    });

    it("the sources with a secret only when it is stored and their settings fit", () => {
      expect(ready("openrouter", DEFAULT_SETTINGS, true)).toBe(true);
      expect(ready("openrouter", DEFAULT_SETTINGS, false)).toBe(false);
      for (const mode of ["steam", "unraid", "discord", "pihole", "beszel"] as const) {
        expect(catalog[mode].secret).toBe(true);
        expect(ready(mode, SET_UP, true)).toBe(true);
        expect(ready(mode, SET_UP, false)).toBe(false);
        expect(ready(mode, DEFAULT_SETTINGS, true)).toBe(false);
      }
    });
  });
});

/**
 * The sources over a registrar whose modules say whether they hold a secret.
 * @param status the answer of every `<name>:status`
 * @returns the managed sources
 */
function managed(status: () => Promise<unknown>) {
  const ipc = new InProcessIpc();
  vi.spyOn(ipc, "invoke").mockImplementation(status);
  return templateSources(
    {
      ipc,
      env: nodeSourceEnvironment({
        ipc,
        dataDir: "/data",
        safeStorage: {} as SafeStorageLike,
        settings: memorySettings(),
      }),
      browser: {} as CardBrowser,
      templatesDir: "/app/dist/templates",
      display: { submit: vi.fn(), frameSize: () => ({ width: 320, height: 480 }) },
      log: { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    },
    catalog,
  );
}

describe("the sources of the catalog as managed sources", () => {
  it("offer the own cards that have an address, in their order", async () => {
    const some = managed(async () => ({
      hasKey: true,
      encryptionAvailable: true,
      stored: ["00000002", "00000001"],
    }));
    expect(await some.get("customapi")?.usableModes(SET_UP)).toEqual(["customapi:00000001"]);
    const none = managed(() => Promise.reject(new Error("no handler")));
    expect(await none.get("customapi")?.usableModes(SET_UP)).toEqual([]);
  });

  it("ask the module whether it holds a secret", async () => {
    const status = vi.fn(async () => ({ hasKey: true, encryptionAvailable: true }));
    const stored = managed(status);
    expect(await stored.get("openrouter")?.usableModes(DEFAULT_SETTINGS)).toEqual(["openrouter"]);
    expect(status).toHaveBeenCalledExactlyOnceWith("openrouter:status");
    const empty = managed(async () => ({ hasKey: false, encryptionAvailable: true }));
    expect(await empty.get("openrouter")?.usableModes(DEFAULT_SETTINGS)).toEqual([]);
  });

  it("count a module that cannot answer as without a secret, and ask no module that has none", async () => {
    const status = vi.fn(async () => {
      throw new Error("no");
    });
    const sources = managed(status);
    expect(await sources.get("openrouter")?.usableModes(DEFAULT_SETTINGS)).toEqual([]);
    status.mockClear();
    expect(await sources.get("clock")?.usableModes(DEFAULT_SETTINGS)).toEqual(["clock"]);
    expect(status).not.toHaveBeenCalled();
  });
});
