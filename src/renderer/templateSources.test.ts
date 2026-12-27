import { describe, expect, it, vi } from "vitest";

vi.mock("../sources/lhm/options/cards", () => ({ showLhmCards: vi.fn() }));
vi.mock("../sources/mediaplayer/options/priority", () => ({ showMediaplayerPriority: vi.fn() }));
vi.mock("../sources/clock/options/options", () => ({ autoLoadClock: vi.fn(), wireClockControls: vi.fn() }));
vi.mock("../sources/steam/options/options", () => ({
  autoLoadSteam: vi.fn(),
  wireSteamControls: vi.fn(),
  refreshSteamStatus: vi.fn(),
}));
vi.mock("../sources/openrouter/options/options", () => ({
  autoLoadOpenrouter: vi.fn(),
  wireOpenrouterControls: vi.fn(),
  refreshOpenrouterStatus: vi.fn(),
}));
vi.mock("../sources/unraid/options/options", () => ({
  autoLoadUnraid: vi.fn(),
  wireUnraidControls: vi.fn(),
  refreshUnraidStatus: vi.fn(),
}));
vi.mock("../sources/weather/options/options", () => ({
  autoLoadWeather: vi.fn(),
  wireWeatherControls: vi.fn(),
}));
vi.mock("../sources/lhm/options/options", () => ({
  autoLoadLhm: vi.fn(),
  wireLhmControls: vi.fn(),
  refreshLhmStatus: vi.fn(),
}));
vi.mock("../sources/rss/options/options", () => ({ autoLoadRss: vi.fn(), wireRssControls: vi.fn() }));
vi.mock("../sources/calendar/options/options", () => ({
  autoLoadCalendar: vi.fn(),
  wireCalendarControls: vi.fn(),
}));
vi.mock("../sources/uptimekuma/options/options", () => ({
  autoLoadUptimekuma: vi.fn(),
  wireUptimekumaControls: vi.fn(),
}));
vi.mock("../sources/customapi/options/options", () => ({
  autoLoadCustomapi: vi.fn(),
  wireCustomapiControls: vi.fn(),
  refreshCustomapiStatus: vi.fn(),
}));
vi.mock("../sources/discord/options/options", () => ({
  autoLoadDiscord: vi.fn(),
  wireDiscordControls: vi.fn(),
  refreshDiscordStatus: vi.fn(),
}));
vi.mock("../sources/pihole/options/options", () => ({
  piholeActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/adguardhome/options/options", () => ({
  autoLoadAdguardhome: vi.fn(),
  wireAdguardhomeControls: vi.fn(),
  refreshAdguardhomeStatus: vi.fn(),
}));
vi.mock("../sources/mediaplayer/options/options", () => ({
  autoLoadMediaplayer: vi.fn(),
  wireMediaplayerControls: vi.fn(),
}));

import { TEMPLATE_MODES } from "../shared/settings";
import { SECRET_MODES } from "../sources/registry";
import { showLhmCards } from "../sources/lhm/options/cards";
import { showMediaplayerPriority } from "../sources/mediaplayer/options/priority";
import * as adguardhome from "../sources/adguardhome/options/options";
import * as calendar from "../sources/calendar/options/options";
import * as clock from "../sources/clock/options/options";
import * as customapi from "../sources/customapi/options/options";
import * as discord from "../sources/discord/options/options";
import * as lhm from "../sources/lhm/options/options";
import * as mediaplayer from "../sources/mediaplayer/options/options";
import * as openrouter from "../sources/openrouter/options/options";
import { piholeActions } from "../sources/pihole/options/options";
import * as rss from "../sources/rss/options/options";
import * as steam from "../sources/steam/options/options";
import * as unraid from "../sources/unraid/options/options";
import * as uptimekuma from "../sources/uptimekuma/options/options";
import * as weather from "../sources/weather/options/options";
import { TEMPLATE_SOURCES } from "./templateSources";

const modules: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  clock,
  steam,
  openrouter,
  unraid,
  weather,
  lhm,
  rss,
  calendar,
  discord,
  pihole: {
    autoLoadPihole: piholeActions.autoLoad,
    wirePiholeControls: piholeActions.wire,
    refreshPiholeStatus: piholeActions.refreshStatus,
  },
  adguardhome,
  uptimekuma,
  customapi,
  mediaplayer,
};

describe("TEMPLATE_SOURCES", () => {
  it("has a row for every template mode", () => {
    expect(Object.keys(TEMPLATE_SOURCES).toSorted()).toEqual([...TEMPLATE_MODES].toSorted());
  });

  it.each(TEMPLATE_MODES)("%s: the row holds the source's own functions", (mode) => {
    const name = mode[0]!.toUpperCase() + mode.slice(1);
    expect(TEMPLATE_SOURCES[mode].autoLoad).toBe(modules[mode]![`autoLoad${name}`]);
    expect(TEMPLATE_SOURCES[mode].wire).toBe(modules[mode]![`wire${name}Controls`]);
  });

  it("asks for the stored secret of exactly the sources that keep one", () => {
    const asked = TEMPLATE_MODES.filter((mode) => TEMPLATE_SOURCES[mode].refreshStatus !== undefined);
    expect(asked).toEqual([...SECRET_MODES]);
    for (const mode of SECRET_MODES) {
      const name = mode[0]!.toUpperCase() + mode.slice(1);
      expect(TEMPLATE_SOURCES[mode].refreshStatus).toBe(modules[mode]![`refresh${name}Status`]);
    }
  });

  it("shows the cards of LibreHardwareMonitor and the Media Player priority once the settings are there", () => {
    expect(TEMPLATE_SOURCES.lhm.onSettingsShown).toBe(showLhmCards);
    expect(TEMPLATE_SOURCES.mediaplayer.onSettingsShown).toBe(showMediaplayerPriority);
  });
});
