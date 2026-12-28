import { describe, expect, it, vi } from "vitest";

vi.mock("../sources/mediaplayer/options/priority", () => ({ showMediaplayerPriority: vi.fn() }));
vi.mock("../sources/clock/options/options", () => ({ clockActions: { autoLoad: vi.fn(), wire: vi.fn() } }));
vi.mock("../sources/steam/options/options", () => ({
  steamActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/openrouter/options/options", () => ({
  openrouterActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/unraid/options/options", () => ({
  unraidActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/weather/options/options", () => ({
  weatherActions: { autoLoad: vi.fn(), wire: vi.fn() },
}));
vi.mock("../sources/lhm/options/options", () => ({
  lhmActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/rss/options/options", () => ({ rssActions: { autoLoad: vi.fn(), wire: vi.fn() } }));
vi.mock("../sources/calendar/options/options", () => ({
  calendarActions: { autoLoad: vi.fn(), wire: vi.fn() },
}));
vi.mock("../sources/uptimekuma/options/options", () => ({
  uptimekumaActions: { autoLoad: vi.fn(), wire: vi.fn() },
}));
vi.mock("../sources/beszel/options/options", () => ({
  beszelActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/customapi/options/options", () => ({
  autoLoadCustomapi: vi.fn(),
  wireCustomapiControls: vi.fn(),
  refreshCustomapiStatus: vi.fn(),
}));
vi.mock("../sources/discord/options/options", () => ({
  discordActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/pihole/options/options", () => ({
  piholeActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/adguardhome/options/options", () => ({
  adguardhomeActions: { autoLoad: vi.fn(), wire: vi.fn(), refreshStatus: vi.fn() },
}));
vi.mock("../sources/mediaplayer/options/options", () => ({
  autoLoadMediaplayer: vi.fn(),
  wireMediaplayerControls: vi.fn(),
}));

import { TEMPLATE_MODES } from "../shared/settings";
import { SECRET_MODES } from "../sources/registry";
import { showMediaplayerPriority } from "../sources/mediaplayer/options/priority";
import { adguardhomeActions } from "../sources/adguardhome/options/options";
import { beszelActions } from "../sources/beszel/options/options";
import { calendarActions } from "../sources/calendar/options/options";
import { clockActions } from "../sources/clock/options/options";
import * as customapi from "../sources/customapi/options/options";
import { discordActions } from "../sources/discord/options/options";
import { lhmActions } from "../sources/lhm/options/options";
import * as mediaplayer from "../sources/mediaplayer/options/options";
import { openrouterActions } from "../sources/openrouter/options/options";
import { piholeActions } from "../sources/pihole/options/options";
import { rssActions } from "../sources/rss/options/options";
import { steamActions } from "../sources/steam/options/options";
import { unraidActions } from "../sources/unraid/options/options";
import { uptimekumaActions } from "../sources/uptimekuma/options/options";
import { weatherActions } from "../sources/weather/options/options";
import { TEMPLATE_SOURCES, type TemplateSource } from "./templateSources";

// The actions of a form of the shared kind, under the names the other sources export theirs.
const byName = (name: string, actions: TemplateSource) => ({
  [`autoLoad${name}`]: actions.autoLoad,
  [`wire${name}Controls`]: actions.wire,
  [`refresh${name}Status`]: actions.refreshStatus,
});

const modules: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  clock: byName("Clock", clockActions),
  steam: byName("Steam", steamActions),
  openrouter: byName("Openrouter", openrouterActions),
  unraid: byName("Unraid", unraidActions),
  weather: byName("Weather", weatherActions),
  lhm: byName("Lhm", lhmActions),
  rss: byName("Rss", rssActions),
  calendar: byName("Calendar", calendarActions),
  discord: byName("Discord", discordActions),
  pihole: byName("Pihole", piholeActions),
  adguardhome: byName("Adguardhome", adguardhomeActions),
  uptimekuma: byName("Uptimekuma", uptimekumaActions),
  beszel: byName("Beszel", beszelActions),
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

  it("shows the Media Player priority once the settings are there", () => {
    expect(TEMPLATE_SOURCES.mediaplayer.onSettingsShown).toBe(showMediaplayerPriority);
  });
});
