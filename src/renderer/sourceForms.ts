/**
 * The forms of the card sources as one table: the block of the Content Source card that belongs to a source and its
 * saved settings. What a source does (start, wiring) is in templateSources.ts; the two are apart because those modules
 * save the settings (an import cycle).
 */

import type { AppStyle } from "../shared/appearance/appTheme";
import { TEMPLATE_MODES } from "../shared/settings";
import type { SourceSettings, TemplateMode } from "../shared/settings";
import { calendarForm } from "../sources/calendar/options/elements";
import { readCalendarSettings, showCalendarSettings } from "../sources/calendar/options/form";
import { clockForm } from "../sources/clock/options/elements";
import { readClockSettings, showClockSettings } from "../sources/clock/options/form";
import { discordForm } from "../sources/discord/options/elements";
import { readDiscordSettings, showDiscordSettings } from "../sources/discord/options/form";
import { lhmForm } from "../sources/lhm/options/elements";
import { isLhmOffered, readLhmSettings, showLhmSettings } from "../sources/lhm/options/form";
import { mediaplayerForm } from "../sources/mediaplayer/options/elements";
import { readMediaplayerSettings, showMediaplayerSettings } from "../sources/mediaplayer/options/form";
import { openrouterForm } from "../sources/openrouter/options/elements";
import { readOpenrouterSettings, showOpenrouterSettings } from "../sources/openrouter/options/form";
import { adguardhomeForm } from "../sources/adguardhome/options/elements";
import { readAdguardhomeSettings, showAdguardhomeSettings } from "../sources/adguardhome/options/form";
import { piholeForm } from "../sources/pihole/options/elements";
import { readPiholeSettings, showPiholeSettings } from "../sources/pihole/options/form";
import { rssForm } from "../sources/rss/options/elements";
import { readRssSettings, showRssSettings } from "../sources/rss/options/form";
import { steamForm } from "../sources/steam/options/elements";
import { readSteamSettings, showSteamSettings } from "../sources/steam/options/form";
import { unraidForm } from "../sources/unraid/options/elements";
import { readUnraidSettings, showUnraidSettings } from "../sources/unraid/options/form";
import { uptimekumaForm } from "../sources/uptimekuma/options/elements";
import { readUptimekumaSettings, showUptimekumaSettings } from "../sources/uptimekuma/options/form";
import { customapiForm } from "../sources/customapi/options/elements";
import { readCustomapiSettings, showCustomapiSettings } from "../sources/customapi/options/form";
import { weatherForm } from "../sources/weather/options/elements";
import { readWeatherSettings, showWeatherSettings } from "../sources/weather/options/form";

/** The form of one card source. */
export interface SourceForm {
  /** Its block in the Content Source card; only the one of the active mode is shown. */
  readonly section: HTMLElement;
  /**
   * Read its settings from the form.
   * @returns the settings to save
   */
  readonly read: () => Partial<SourceSettings>;
  /**
   * Show saved settings in the form.
   * @param saved the saved settings
   * @param appStyle the colours of the app, for a card that can follow them
   */
  readonly show: (saved: SourceSettings, appStyle: AppStyle) => void;
  /**
   * What the app asks for before it offers the source, besides the `ready` rule of the source table.
   * @returns false to keep it out of the tray menu and the switcher
   */
  readonly offered?: () => boolean;
}

/** The table: a new source does not compile until it has its row. */
export const SOURCE_FORMS: Readonly<Record<TemplateMode, SourceForm>> = {
  clock: { section: clockForm, read: readClockSettings, show: showClockSettings },
  steam: { section: steamForm, read: readSteamSettings, show: showSteamSettings },
  openrouter: { section: openrouterForm, read: readOpenrouterSettings, show: showOpenrouterSettings },
  unraid: { section: unraidForm, read: readUnraidSettings, show: showUnraidSettings },
  weather: { section: weatherForm, read: readWeatherSettings, show: showWeatherSettings },
  lhm: { section: lhmForm, read: readLhmSettings, show: showLhmSettings, offered: isLhmOffered },
  rss: { section: rssForm, read: readRssSettings, show: showRssSettings },
  calendar: { section: calendarForm, read: readCalendarSettings, show: showCalendarSettings },
  discord: { section: discordForm, read: readDiscordSettings, show: showDiscordSettings },
  pihole: { section: piholeForm, read: readPiholeSettings, show: showPiholeSettings },
  adguardhome: { section: adguardhomeForm, read: readAdguardhomeSettings, show: showAdguardhomeSettings },
  uptimekuma: { section: uptimekumaForm, read: readUptimekumaSettings, show: showUptimekumaSettings },
  customapi: { section: customapiForm, read: readCustomapiSettings, show: showCustomapiSettings },
  mediaplayer: { section: mediaplayerForm, read: readMediaplayerSettings, show: showMediaplayerSettings },
};

/**
 * Read the settings of every card source.
 * @returns their settings together (each source returns all of its own)
 */
export function readSourceSettings(): SourceSettings {
  return Object.assign({}, ...TEMPLATE_MODES.map((mode) => SOURCE_FORMS[mode].read())) as SourceSettings;
}

/**
 * Show the saved settings of every card source.
 * @param saved the saved settings
 * @param appStyle the colours of the app
 */
export function showSourceSettings(saved: SourceSettings, appStyle: AppStyle): void {
  for (const mode of TEMPLATE_MODES) SOURCE_FORMS[mode].show(saved, appStyle);
}
