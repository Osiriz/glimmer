/**
 * The card sources of the server: for each screen mode the exe's own module
 * and how the exe's renderer starts it from the settings. The page, the secret and when a source counts as set up come
 * from the source table that both variants share (src/sources/registry.ts).
 *
 * The Media Player and the Windows colours are not here: they need Windows (the source table says so).
 */

import { registerAdguardhomeIpc } from "../../../src/sources/adguardhome/host/ipc";
import { registerCalendarIpc } from "../../../src/sources/calendar/host/ipc";
import { registerClockIpc } from "../../../src/sources/clock/host/ipc";
import { registerDiscordIpc } from "../../../src/sources/discord/host/ipc";
import { registerLhmIpc } from "../../../src/sources/lhm/host/ipc";
import { registerOpenrouterIpc } from "../../../src/sources/openrouter/host/ipc";
import { registerPiholeIpc } from "../../../src/sources/pihole/host/ipc";
import { registerRssIpc } from "../../../src/sources/rss/host/ipc";
import { registerSteamIpc } from "../../../src/sources/steam/host/ipc";
import { registerUnraidIpc } from "../../../src/sources/unraid/host/ipc";
import { registerUptimekumaIpc } from "../../../src/sources/uptimekuma/host/ipc";
import { registerCustomapiIpc } from "../../../src/sources/customapi/host/ipc";
import { cardOf, startableModes } from "../../../src/sources/customapi/ownCards";
import { registerWeatherIpc } from "../../../src/sources/weather/host/ipc";
import { parseBudget } from "../../../src/sources/openrouter/model";
import type { AppSettings, TemplateMode } from "../../../src/shared/settings";
import { SOURCES } from "../../../src/sources/registry";
import { hostFetch } from "../sensors/hostFetch";
import type { SecretStatus } from "./secretStatus";
import type { ServerScreenMode } from "./sourceTable";
import type { TemplateSourceSpec } from "./templateSource";

/** The template modes the server offers: all but the Media Player. */
export type ServerTemplateMode = Exclude<TemplateMode, "mediaplayer">;

/** One card source. */
export interface CatalogEntry {
  readonly spec: TemplateSourceSpec;
  /** Whether the source needs a secret (its `<name>:status` says whether one is stored). */
  readonly secret: boolean;
  /**
   * The screen modes of the source that are set up, so that the switcher may show them.
   * @param settings the settings
   * @param secret what the module says about its secret
   * @returns the modes that can be started, in order
   */
  readonly usableModes: (settings: AppSettings, secret: SecretStatus) => readonly ServerScreenMode[];
}

/**
 * What the source table does not say about a source: its module and how the server starts it. A source with one screen
 * mode has the name of that mode; one with several says which of them can be started.
 */
type SourceStart = Omit<TemplateSourceSpec, "prefix" | "templateDir" | "cardSchema"> &
  Partial<Pick<CatalogEntry, "usableModes">>;

/** What the sources need from the server beyond the common parts. */
export interface CatalogParts {
  /** Builds the host's sensor tree (`data.json`) for the LHM card. */
  readonly tree: () => Promise<unknown>;
}

/**
 * The accent colours of a card: the app's while "use the app colors" is ticked, else the card's own.
 * @param follows the box of the card
 * @param settings the settings
 * @param own the card's own two slider positions
 * @returns the two positions
 */
function accents(
  follows: boolean,
  settings: AppSettings,
  own: readonly [number, number],
): readonly [number, number] {
  return follows ? [settings.appHuePrimary, settings.appHueSecondary] : own;
}

/**
 * How the server starts each source.
 * @param parts what they need from the server
 * @returns one entry per template mode
 */
function sourceStarts(parts: CatalogParts): Record<ServerTemplateMode, SourceStart> {
  return {
    clock: {
      name: "Clock",
      register: registerClockIpc,
      start: (ipc, settings) => {
        const [primary, secondary] = accents(settings.clockUseAppColors, settings, [
          settings.clockHuePrimary,
          settings.clockHueSecondary,
        ]);
        return ipc.invoke("clock:start", primary, secondary, settings.clockMinimal);
      },
      restyle: (ipc, settings) => {
        // The card's own colours do not change with the app's (a repaint costs about two seconds on the serial link).
        if (!settings.clockUseAppColors) return;
        ipc.send("clock:setStyle", settings.appHuePrimary, settings.appHueSecondary, settings.clockMinimal);
      },
    },
    steam: {
      name: "Steam card",
      register: registerSteamIpc,
      start: (ipc, settings) => ipc.invoke("steam:start", settings.steamId),
    },
    openrouter: {
      name: "OpenRouter card",
      register: registerOpenrouterIpc,
      start: (ipc, settings) => {
        // A budget that is not an amount does not stop the card: it shows no budget (as in the exe).
        const budget = parseBudget(settings.openrouterBudget);
        return ipc.invoke("openrouter:start", budget.ok ? budget.value : null);
      },
    },
    unraid: {
      name: "Unraid card",
      register: registerUnraidIpc,
      start: (ipc, settings) => ipc.invoke("unraid:start", settings.unraidUrl),
    },
    weather: {
      name: "Weather card",
      register: registerWeatherIpc,
      start: (ipc, settings) => {
        const place = settings.weatherPlace;
        if (place === null) return Promise.reject(new Error("No place is chosen."));
        return ipc.invoke("weather:start", place.latitude, place.longitude, place.timeZone, place.name);
      },
    },
    lhm: {
      name: "LibreHardwareMonitor card",
      register: registerLhmIpc,
      // `localhost` (the default address) is this host: its sensors answer, every other address goes to the network.
      environment: (env) => ({ ...env, fetchFn: hostFetch(env.fetchFn, parts.tree) }),
      start: (ipc, settings) => {
        const [hue, hue2] = accents(settings.lhmUseAppColors, settings, [settings.lhmHue, settings.lhmHue2]);
        return ipc.invoke(
          "lhm:start",
          settings.lhmHost,
          settings.lhmPort,
          hue,
          hue2,
          settings.lhmTheme,
          settings.lhmLayout,
          settings.lhmHistory,
        );
      },
      restyle: (ipc, settings) => {
        if (!settings.lhmUseAppColors) return;
        ipc.send("lhm:setStyle", settings.appHuePrimary, settings.appHueSecondary, settings.lhmTheme);
      },
    },
    rss: {
      name: "RSS card",
      register: registerRssIpc,
      start: (ipc, settings) => {
        const [hue, hue2] = accents(settings.rssUseAppColors, settings, [settings.rssHue, settings.rssHue2]);
        return ipc.invoke(
          "rss:start",
          settings.rssFeeds,
          hue,
          hue2,
          settings.rssTheme,
          settings.rssPageSeconds,
        );
      },
      restyle: (ipc, settings) => {
        if (!settings.rssUseAppColors) return;
        ipc.send("rss:setStyle", settings.appHuePrimary, settings.appHueSecondary, settings.rssTheme);
      },
    },
    calendar: {
      name: "Calendar card",
      register: registerCalendarIpc,
      start: (ipc, settings) => {
        const [hue, hue2] = accents(settings.calendarUseAppColors, settings, [
          settings.calendarHue,
          settings.calendarHue2,
        ]);
        return ipc.invoke("calendar:start", settings.calendarList, hue, hue2, settings.calendarTheme);
      },
      restyle: (ipc, settings) => {
        if (!settings.calendarUseAppColors) return;
        ipc.send(
          "calendar:setStyle",
          settings.appHuePrimary,
          settings.appHueSecondary,
          settings.calendarTheme,
        );
      },
    },
    discord: {
      name: "Discord card",
      register: registerDiscordIpc,
      start: (ipc, settings) =>
        ipc.invoke("discord:start", settings.discordGuildId, settings.discordChannelId),
    },
    pihole: {
      name: "Pi-hole card",
      register: registerPiholeIpc,
      start: (ipc, settings) => ipc.invoke("pihole:start", settings.piholeUrl),
    },
    adguardhome: {
      name: "AdGuard Home card",
      register: registerAdguardhomeIpc,
      start: (ipc, settings) => ipc.invoke("adguardhome:start", settings.adguardhomeUrl),
    },
    uptimekuma: {
      name: "Uptime Kuma card",
      register: registerUptimekumaIpc,
      start: (ipc, settings) => {
        const [hue, hue2] = accents(settings.uptimekumaUseAppColors, settings, [
          settings.uptimekumaHue,
          settings.uptimekumaHue2,
        ]);
        return ipc.invoke("uptimekuma:start", settings.uptimekumaUrl, hue, hue2, settings.uptimekumaTheme);
      },
      restyle: (ipc, settings) => {
        if (!settings.uptimekumaUseAppColors) return;
        ipc.send(
          "uptimekuma:setStyle",
          settings.appHuePrimary,
          settings.appHueSecondary,
          settings.uptimekumaTheme,
        );
      },
    },
    customapi: {
      name: "Custom API card",
      register: registerCustomapiIpc,
      start: (ipc, settings, mode) => {
        const card = cardOf(settings.customapiCards, mode);
        if (card === undefined) return Promise.reject(new Error("This card does not exist."));
        const [hue, hue2] = accents(card.useAppColors, settings, [card.hue, card.hue2]);
        return ipc.invoke("customapi:start", card.id, card.setup, hue, hue2, card.theme);
      },
      restyle: (ipc, settings, mode) => {
        const card = cardOf(settings.customapiCards, mode);
        if (!card?.useAppColors) return;
        ipc.send("customapi:setStyle", settings.appHuePrimary, settings.appHueSecondary, card.theme);
      },
      usableModes: ({ customapiCards }, { stored = [] }) => startableModes(customapiCards, stored),
    },
  };
}

/**
 * The sources of the server.
 * @param parts what they need from the server
 * @returns one entry per template mode, in menu order
 */
export function sourceCatalog(parts: CatalogParts): Record<ServerTemplateMode, CatalogEntry> {
  const entries = Object.entries(sourceStarts(parts)) as [ServerTemplateMode, SourceStart][];
  return Object.fromEntries(
    entries.map(([mode, { usableModes, ...start }]): [ServerTemplateMode, CatalogEntry] => {
      const { templateDir, cardSchema, secret, ready } = SOURCES[mode];
      return [
        mode,
        {
          spec: { ...start, prefix: mode, templateDir, cardSchema },
          secret: secret !== null && !secret.optional,
          usableModes:
            usableModes ??
            ((settings, { hasKey }) => (ready(settings, hasKey) ? [mode as ServerScreenMode] : [])),
        },
      ];
    }),
  ) as Record<ServerTemplateMode, CatalogEntry>;
}
