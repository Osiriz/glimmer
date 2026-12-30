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
import { registerBeszelIpc } from "../../../src/sources/beszel/host/ipc";
import { registerCustomapiIpc } from "../../../src/sources/customapi/host/ipc";
import { cardOf, startableModes } from "../../../src/sources/customapi/ownCards";
import { registerWeatherIpc } from "../../../src/sources/weather/host/ipc";
import { cardColors } from "../../../src/sourcekit/form/cardLook";
import type { ColorKeys } from "../../../src/sourcekit/form/cardLook";
import type { AppStyle } from "../../../src/shared/appearance/appTheme";
import { CLOCK_COLORS } from "../../../src/sources/clock/settings";
import { clockStyle } from "../../../src/sources/clock/start";
import { LHM_COLORS } from "../../../src/sources/lhm/settings";
import { lhmStart, lhmStyle } from "../../../src/sources/lhm/start";
import { RSS_COLORS } from "../../../src/sources/rss/settings";
import { rssStart, rssStyle } from "../../../src/sources/rss/start";
import { CALENDAR_COLORS } from "../../../src/sources/calendar/settings";
import { calendarStart, calendarStyle } from "../../../src/sources/calendar/start";
import { UPTIMEKUMA_COLORS } from "../../../src/sources/uptimekuma/settings";
import { uptimekumaStart, uptimekumaStyle } from "../../../src/sources/uptimekuma/start";
import { BESZEL_COLORS } from "../../../src/sources/beszel/settings";
import { beszelStart, beszelStyle } from "../../../src/sources/beszel/start";
import { openrouterStart } from "../../../src/sources/openrouter/start";
import { weatherStart } from "../../../src/sources/weather/start";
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
 * The colours of the app.
 * @param settings the settings
 * @returns its two slider positions
 */
const appColors = (settings: AppSettings): AppStyle => ({
  primary: settings.appHuePrimary,
  secondary: settings.appHueSecondary,
});

/**
 * How a card with colours of its own starts and is recoloured.
 * @param mode the source
 * @param keys the settings of its colours
 * @param start works out the arguments of its start
 * @param style works out the arguments that recolour it
 * @returns the two calls
 */
function colored(
  mode: ServerTemplateMode,
  keys: ColorKeys,
  start: (settings: AppSettings, colors: AppStyle) => readonly unknown[],
  style: (settings: AppSettings, colors: AppStyle) => readonly unknown[],
): Pick<SourceStart, "start" | "restyle"> {
  return {
    start: (ipc, settings) =>
      ipc.invoke(`${mode}:start`, ...start(settings, cardColors(settings, keys, appColors(settings)))),
    restyle: (ipc, settings) => {
      // The card's own colours do not change with the app's (a repaint costs about two seconds on the serial link).
      if (settings[keys.follow]) ipc.send(`${mode}:setStyle`, ...style(settings, appColors(settings)));
    },
  };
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
      ...colored("clock", CLOCK_COLORS, clockStyle, clockStyle),
    },
    steam: {
      name: "Steam card",
      register: registerSteamIpc,
      start: (ipc, settings) => ipc.invoke("steam:start", settings.steamId),
    },
    openrouter: {
      name: "OpenRouter card",
      register: registerOpenrouterIpc,
      start: (ipc, settings) => ipc.invoke("openrouter:start", ...openrouterStart(settings)),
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
        const args = weatherStart(settings);
        if (args === null) return Promise.reject(new Error("No place is chosen."));
        return ipc.invoke("weather:start", ...args);
      },
    },
    lhm: {
      name: "LibreHardwareMonitor card",
      register: registerLhmIpc,
      // `localhost` (the default address) is this host: its sensors answer, every other address goes to the network.
      environment: (env) => ({ ...env, fetchFn: hostFetch(env.fetchFn, parts.tree) }),
      ...colored("lhm", LHM_COLORS, lhmStart, lhmStyle),
    },
    rss: {
      name: "RSS card",
      register: registerRssIpc,
      ...colored("rss", RSS_COLORS, rssStart, rssStyle),
    },
    calendar: {
      name: "Calendar card",
      register: registerCalendarIpc,
      ...colored("calendar", CALENDAR_COLORS, calendarStart, calendarStyle),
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
      ...colored("uptimekuma", UPTIMEKUMA_COLORS, uptimekumaStart, uptimekumaStyle),
    },
    beszel: {
      name: "Beszel card",
      register: registerBeszelIpc,
      ...colored("beszel", BESZEL_COLORS, beszelStart, beszelStyle),
    },
    customapi: {
      name: "Custom API card",
      register: registerCustomapiIpc,
      start: (ipc, settings, mode) => {
        const card = cardOf(settings.customapiCards, mode);
        if (card === undefined) return Promise.reject(new Error("This card does not exist."));
        const own = { primary: card.hue, secondary: card.hue2 };
        const { primary, secondary } = card.useAppColors ? appColors(settings) : own;
        return ipc.invoke(
          "customapi:start",
          card.id,
          card.setup,
          primary,
          secondary,
          card.theme,
          card.roundSection,
        );
      },
      restyle: (ipc, settings, mode) => {
        const card = cardOf(settings.customapiCards, mode);
        if (!card?.useAppColors) return;
        ipc.send(
          "customapi:setStyle",
          settings.appHuePrimary,
          settings.appHueSecondary,
          card.theme,
          card.roundSection,
        );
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
