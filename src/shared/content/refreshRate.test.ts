import { describe, expect, it } from "vitest";
import { BuiltInModeSchema } from "../settings";
import { CLOCK_TICK_MS, CLOCK_UPDATE_MS } from "../../sources/clock/intervals";
import { DISCORD_UPDATE_MIN_MS } from "../../sources/discord/intervals";
import { LHM_POLL_INTERVAL_MS } from "../../sources/lhm/intervals";
import { ADGUARDHOME_POLL_INTERVAL_MS } from "../../sources/adguardhome/intervals";
import { MEDIAPLAYER_TICK_MS } from "../../sources/mediaplayer/intervals";
import { OPENROUTER_POLL_INTERVAL_MS } from "../../sources/openrouter/intervals";
import { PIHOLE_POLL_INTERVAL_MS } from "../../sources/pihole/intervals";
import { BESZEL_VALUES_INTERVAL_MS } from "../../sources/beszel/intervals";
import { CALENDAR_POLL_INTERVAL_MS } from "../../sources/calendar/intervals";
import { RSS_POLL_INTERVAL_MS } from "../../sources/rss/intervals";
import { UPTIMEKUMA_POLL_INTERVAL_MS } from "../../sources/uptimekuma/intervals";
import { STEAM_FAST_INTERVAL_MS, STEAM_SLOW_INTERVAL_MS } from "../../sources/steam/intervals";
import { UNRAID_POLL_INTERVAL_MS } from "../../sources/unraid/intervals";
import { WEATHER_POLL_INTERVAL_MS } from "../../sources/weather/intervals";
import { describeRefresh, formatInterval, formatIntervalRange } from "./refreshRate";
import { ownCard } from "../../sources/customapi/testData";
import { digitGroups } from "../../testUtils";

describe("formatInterval", () => {
  it("writes whole minutes from one minute on and seconds otherwise", () => {
    expect(digitGroups(formatInterval(2000))).toEqual(["2"]);
    expect(formatInterval(2000)).toContain("s");
    expect(digitGroups(formatInterval(180_000))).toEqual(["3"]);
    expect(formatInterval(180_000)).toContain("min");
    expect(digitGroups(formatInterval(1_800_000))).toEqual(["30"]);
    // Not a whole number of minutes: seconds stay readable.
    expect(digitGroups(formatInterval(90_000))).toEqual(["90"]);
    expect(formatInterval(90_000)).toContain("s");
    expect(formatInterval(60_000)).toContain("min");
  });
});

describe("formatIntervalRange", () => {
  it("writes the unit once when both ends share it", () => {
    const range = formatIntervalRange(120_000, 600_000);
    expect(digitGroups(range)).toEqual(["2", "10"]);
    expect(range.match(/min/g)).toHaveLength(1);
  });

  it("writes both units when they differ", () => {
    const range = formatIntervalRange(30_000, 600_000);
    expect(digitGroups(range)).toEqual(["30", "10"]);
    expect(range).toContain("s");
    expect(range).toContain("min");
  });
});

describe("describeRefresh", () => {
  it("shows the time to the next image for the gallery", () => {
    const info = describeRefresh("gallery", [], 45);
    expect(digitGroups(info.value)).toEqual(["45"]);
    expect(info.label).not.toBe(describeRefresh("test", [], 45).label);
    expect(digitGroups(describeRefresh("gallery", [], 120).value)).toEqual(["2"]);
  });

  it("shows the interval of each source that asks a server", () => {
    expect(describeRefresh("lhm", [], 30).value).toBe(`every ${formatInterval(LHM_POLL_INTERVAL_MS)}`);
    expect(describeRefresh("rss", [], 30).value).toBe(`every ${formatInterval(RSS_POLL_INTERVAL_MS)}`);
    expect(digitGroups(describeRefresh("rss", [], 30).value)).toEqual(["5"]);
    expect(describeRefresh("calendar", [], 30).value).toBe(
      `every ${formatInterval(CALENDAR_POLL_INTERVAL_MS)}`,
    );
    expect(describeRefresh("openrouter", [], 30).value).toBe(
      `every ${formatInterval(OPENROUTER_POLL_INTERVAL_MS)}`,
    );
    expect(digitGroups(describeRefresh("openrouter", [], 30).value)).toEqual(["5"]);
    expect(describeRefresh("pihole", [], 30).value).toBe(`every ${formatInterval(PIHOLE_POLL_INTERVAL_MS)}`);
    expect(digitGroups(describeRefresh("pihole", [], 30).value)).toEqual(["30"]);
    expect(describeRefresh("adguardhome", [], 30).value).toBe(
      `every ${formatInterval(ADGUARDHOME_POLL_INTERVAL_MS)}`,
    );
    expect(digitGroups(describeRefresh("adguardhome", [], 30).value)).toEqual(["30"]);
    expect(describeRefresh("uptimekuma", [], 30).value).toBe(
      `every ${formatInterval(UPTIMEKUMA_POLL_INTERVAL_MS)}`,
    );
    expect(describeRefresh("beszel", [], 30).value).toBe(
      `every ${formatInterval(BESZEL_VALUES_INTERVAL_MS)}`,
    );
    expect(describeRefresh("mediaplayer", [], 30).value).toContain(formatInterval(MEDIAPLAYER_TICK_MS));
    expect(digitGroups(describeRefresh("mediaplayer", [], 30).value)).toEqual(["1"]);
    expect(describeRefresh("discord", [], 30).value).toContain(formatInterval(DISCORD_UPDATE_MIN_MS));
    expect(digitGroups(describeRefresh("discord", [], 30).value)).toEqual(["3"]);
    expect(describeRefresh("unraid", [], 30).value).toBe(`every ${formatInterval(UNRAID_POLL_INTERVAL_MS)}`);
    expect(describeRefresh("weather", [], 30).value).toBe(
      `every ${formatInterval(WEATHER_POLL_INTERVAL_MS)}`,
    );
    expect(describeRefresh("steam", [], 30).value).toBe(
      `every ${formatIntervalRange(STEAM_FAST_INTERVAL_MS, STEAM_SLOW_INTERVAL_MS)}`,
    );
  });

  it("shows the interval of each own card, and all of them for one that is gone", () => {
    const solar = ownCard("main");
    const heating = { ...ownCard("00000001"), setup: { ...solar.setup, intervalS: 300 } };
    const shown = (mode: "customapi:main" | "customapi:00000001"): string[] =>
      digitGroups(describeRefresh(mode, [solar, heating], 30).value);
    expect(shown("customapi:main")).toEqual(["30"]);
    expect(shown("customapi:00000001")).toEqual(["5"]);
    expect(describeRefresh("customapi:main", [solar], 30).value).toBe(`every ${formatInterval(30_000)}`);
    expect(digitGroups(describeRefresh("customapi:main", [], 30).value)).toEqual(["2", "60"]);
  });

  it("shows that the clock changes once per second, although the page checks the time more often", () => {
    expect(describeRefresh("clock", [], 30).value).toBe(`every ${formatInterval(CLOCK_UPDATE_MS)}`);
    expect(digitGroups(describeRefresh("clock", [], 30).value)).toEqual(["1"]);
    expect(CLOCK_TICK_MS).toBeLessThan(CLOCK_UPDATE_MS);
  });

  it("shows the render interval of the test pattern and the webpage", () => {
    expect(digitGroups(describeRefresh("test", [], 30).value)).toEqual(["1"]);
    expect(describeRefresh("website", [], 30)).toEqual(describeRefresh("test", [], 30));
  });

  it("says something for every content source", () => {
    for (const mode of BuiltInModeSchema.options) {
      const { label, value } = describeRefresh(mode, [], 30);
      expect(label).not.toBe("");
      expect(value).not.toBe("");
    }
  });
});

describe("formatInterval below one minute", () => {
  it("writes an interval of zero in seconds, not in minutes", () => {
    expect(digitGroups(formatInterval(0))).toEqual(["0"]);
    expect(formatInterval(0)).toContain("s");
    expect(formatInterval(0)).not.toContain("min");
  });
});
