/**
 * The template-based content sources (Steam, OpenRouter, Unraid, Weather, LibreHardwareMonitor, RSS, Discord,
 * Pi-hole, AdGuard Home, Uptime Kuma, Media player, Clock). Every
 * source has the same shape: a template view (its own host) plus an IPC module
 * that stores its secret, runs its polling service and feeds the host.
 * What a source is made of is in the shared table (src/sources/registry.ts); here is only which module runs it.
 */

import type { BrowserWindow } from "electron";
import { TEMPLATE_PRELOAD_PATH, templateUrl } from "./appInfo";
import { registerAdguardhomeIpc } from "../sources/adguardhome/host/ipc";
import { registerBeszelIpc } from "../sources/beszel/host/ipc";
import { registerClockIpc } from "../sources/clock/host/ipc";
import { registerDiscordIpc } from "../sources/discord/host/ipc";
import type { IsMainRenderer } from "../core/ipcAuth";
import { registerLhmIpc } from "../sources/lhm/host/ipc";
import { registerMediaplayerIpc } from "../sources/mediaplayer/hostWindows/ipc";
import { registerOpenrouterIpc } from "../sources/openrouter/host/ipc";
import { registerPiholeIpc } from "../sources/pihole/host/ipc";
import { registerCalendarIpc } from "../sources/calendar/host/ipc";
import { registerRssIpc } from "../sources/rss/host/ipc";
import type { SourceEnvironment } from "../sourcekit/host/sourceEnvironment";
import { registerSteamIpc } from "../sources/steam/host/ipc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../sourcekit/host/templateSourceIpc";
import { networkCause } from "../core/http";
import { TemplateHost } from "./templateView";
import { registerUnraidIpc } from "../sources/unraid/host/ipc";
import { registerUptimekumaIpc } from "../sources/uptimekuma/host/ipc";
import { registerCustomapiIpc } from "../sources/customapi/host/ipc";
import { registerWeatherIpc } from "../sources/weather/host/ipc";
import { TEMPLATE_MODES } from "../shared/settings";
import type { TemplateMode } from "../shared/settings";
import { SOURCES } from "../sources/registry";
import type { SourceLog } from "../sourcekit/host/polling/outageLog";

/** Registers the IPC of a source; a platform-neutral module also takes the environment. */
type RegisterSource = (
  options: TemplateSourceOptions<BrowserWindow>,
  env: SourceEnvironment,
) => TemplateSourceHandle;

/** The module of every card source. */
const REGISTER: Readonly<Record<TemplateMode, RegisterSource>> = {
  clock: registerClockIpc,
  steam: registerSteamIpc,
  openrouter: registerOpenrouterIpc,
  unraid: registerUnraidIpc,
  weather: registerWeatherIpc,
  lhm: registerLhmIpc,
  rss: registerRssIpc,
  calendar: registerCalendarIpc,
  discord: registerDiscordIpc,
  pihole: registerPiholeIpc,
  adguardhome: registerAdguardhomeIpc,
  uptimekuma: registerUptimekumaIpc,
  beszel: registerBeszelIpc,
  customapi: registerCustomapiIpc,
  mediaplayer: registerMediaplayerIpc,
};

/** Dependencies of the content sources. */
export interface ContentSourcesOptions {
  readonly isMainRenderer: IsMainRenderer;
  readonly getMainWindow: () => BrowserWindow | null;
  readonly log: SourceLog;
  /** The platform environment every source module gets (built once by main). */
  readonly env: SourceEnvironment;
}

/** Control handle of all registered sources. */
export interface ContentSources {
  /** Repaint every template view (after a change of the display mode). */
  invalidate(): void;
  /** Refresh every source soon (system resumed from sleep). */
  refreshSoon(): void;
  /** Stop every source before the app quits; resolves once their clean-up (the Pi-hole logout) is done. */
  stopAll(): Promise<void>;
}

/**
 * Create the template hosts and register the IPC channels of every source.
 * @param options the sender check, window accessor, logger and platform environment
 * @returns the control handle
 */
export function registerContentSources(options: ContentSourcesOptions): ContentSources {
  const { env, ...sourceOptions } = options;
  const registered = TEMPLATE_MODES.map((mode) => {
    const pageUrl = templateUrl(SOURCES[mode].templateDir);
    const host = new TemplateHost({
      preloadPath: TEMPLATE_PRELOAD_PATH,
      pageUrl,
      cardSchema: SOURCES[mode].cardSchema,
      log: (message) => sourceOptions.log.warn(`${mode}: ${message}`),
    });
    const handle = REGISTER[mode]({ ...sourceOptions, host, pageUrl }, env);
    return { mode, host, handle };
  });
  return {
    invalidate: () => registered.forEach(({ host }) => host.invalidate()),
    refreshSoon: () => registered.forEach(({ handle }) => handle.refreshSoon()),
    stopAll: async () => {
      // allSettled: one failing source must not keep the others (or the quit) waiting.
      const results = await Promise.allSettled(registered.map(({ handle }) => handle.stop()));
      for (const [index, result] of results.entries()) {
        if (result.status === "fulfilled") continue;
        const cause = networkCause(result.reason) ?? "unknown";
        options.log.warn(`${registered[index]!.mode}: could not be stopped cleanly (${cause}).`);
      }
    },
  };
}
