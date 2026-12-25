/**
 * What the renderer does with the card sources, as one table, so the code that
 * switches modes, connects the display and starts the app does not branch per source.
 * `Record<TemplateMode, ...>` makes the compiler demand a row for every name
 * listed in `TEMPLATE_MODES`.
 */

import {
  autoLoadAdguardhome,
  refreshAdguardhomeStatus,
  wireAdguardhomeControls,
} from "../sources/adguardhome/options/options";
import { autoLoadCalendar, wireCalendarControls } from "../sources/calendar/options/options";
import { autoLoadClock, wireClockControls } from "../sources/clock/options/options";
import {
  autoLoadDiscord,
  refreshDiscordStatus,
  wireDiscordControls,
} from "../sources/discord/options/options";
import { showLhmCards } from "../sources/lhm/options/cards";
import { autoLoadLhm, refreshLhmStatus, wireLhmControls } from "../sources/lhm/options/options";
import { showMediaplayerPriority } from "../sources/mediaplayer/options/priority";
import { autoLoadMediaplayer, wireMediaplayerControls } from "../sources/mediaplayer/options/options";
import {
  autoLoadOpenrouter,
  refreshOpenrouterStatus,
  wireOpenrouterControls,
} from "../sources/openrouter/options/options";
import { autoLoadPihole, refreshPiholeStatus, wirePiholeControls } from "../sources/pihole/options/options";
import { autoLoadRss, wireRssControls } from "../sources/rss/options/options";
import { autoLoadSteam, refreshSteamStatus, wireSteamControls } from "../sources/steam/options/options";
import { autoLoadUnraid, refreshUnraidStatus, wireUnraidControls } from "../sources/unraid/options/options";
import { autoLoadUptimekuma, wireUptimekumaControls } from "../sources/uptimekuma/options/options";
import {
  autoLoadCustomapi,
  refreshCustomapiStatus,
  wireCustomapiControls,
} from "../sources/customapi/options/options";
import { autoLoadWeather, wireWeatherControls } from "../sources/weather/options/options";
import type { TemplateMode } from "../shared/settings";

/** What the renderer does with one template source. */
export interface TemplateSource {
  /** Start the card from the saved settings when the source is set up. */
  readonly autoLoad: () => Promise<void>;
  /** Wire the source's form and its "card painted" signal. */
  readonly wire: () => void;
  /** Ask whether its secret is stored (only for a source that keeps one): it decides whether the tray menu offers it. */
  readonly refreshStatus?: () => Promise<unknown>;
  /** Runs once after the saved settings were shown in the forms. */
  readonly onSettingsShown?: () => void;
}

export const TEMPLATE_SOURCES: Readonly<Record<TemplateMode, TemplateSource>> = {
  clock: {
    autoLoad: autoLoadClock,
    wire: wireClockControls,
  },
  steam: {
    autoLoad: autoLoadSteam,
    wire: wireSteamControls,
    refreshStatus: refreshSteamStatus,
  },
  openrouter: {
    autoLoad: autoLoadOpenrouter,
    wire: wireOpenrouterControls,
    refreshStatus: refreshOpenrouterStatus,
  },
  unraid: {
    autoLoad: autoLoadUnraid,
    wire: wireUnraidControls,
    refreshStatus: refreshUnraidStatus,
  },
  weather: {
    autoLoad: autoLoadWeather,
    wire: wireWeatherControls,
  },
  lhm: {
    autoLoad: autoLoadLhm,
    wire: wireLhmControls,
    refreshStatus: refreshLhmStatus,
    onSettingsShown: showLhmCards,
  },
  rss: {
    autoLoad: autoLoadRss,
    wire: wireRssControls,
  },
  calendar: {
    autoLoad: autoLoadCalendar,
    wire: wireCalendarControls,
  },
  discord: {
    autoLoad: autoLoadDiscord,
    wire: wireDiscordControls,
    refreshStatus: refreshDiscordStatus,
  },
  pihole: {
    autoLoad: autoLoadPihole,
    wire: wirePiholeControls,
    refreshStatus: refreshPiholeStatus,
  },
  adguardhome: {
    autoLoad: autoLoadAdguardhome,
    wire: wireAdguardhomeControls,
    refreshStatus: refreshAdguardhomeStatus,
  },
  uptimekuma: {
    autoLoad: autoLoadUptimekuma,
    wire: wireUptimekumaControls,
  },
  customapi: {
    autoLoad: autoLoadCustomapi,
    wire: wireCustomapiControls,
    refreshStatus: refreshCustomapiStatus,
  },
  mediaplayer: {
    autoLoad: autoLoadMediaplayer,
    wire: wireMediaplayerControls,
    onSettingsShown: showMediaplayerPriority,
  },
};
