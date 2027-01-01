import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import { PLACEHOLDER } from "../../sourcekit/format";
import type { ForecastCard } from "./model";
import { buildRoundWeatherView, buildWeatherView, weatherGroup } from "./view";
import type { WeatherGroup } from "./view";

const H = 3_600_000;
const Q = 900_000;
// 6 December 2026, 00:00 local wall time.
const DAY0 = Date.UTC(2026, 11, 6);

// The real clock that is 10:20 local at the given offset (default: UTC+1).
function clock(hour: number, minute: number, offsetSeconds = 3600): number {
  return DAY0 + hour * H + minute * 60_000 - offsetSeconds * 1000;
}

function card(overrides: Partial<ForecastCard> = {}): ForecastCard {
  return {
    kind: "forecast",
    stale: false,
    label: "Berlin",
    utcOffsetSeconds: 3600,
    current: {
      tempC: 6,
      feelsC: 2,
      code: 0,
      isDay: true,
      gustKmh: 41,
      sunriseMs: DAY0 + 8 * H + 3 * 60_000,
      sunsetMs: DAY0 + 15 * H + 55 * 60_000,
    },
    // 10:00 .. 27:00 (hourly)
    hourly: Array.from({ length: 18 }, (_, i) => ({
      wallMs: DAY0 + (10 + i) * H,
      tempC: i,
      code: 3,
      isDay: i < 6,
      probPct: i === 0 ? null : i * 5,
    })),
    // 10:30 .. 13:15 (every quarter hour)
    minutely: Array.from({ length: 12 }, (_, i) => ({ wallMs: DAY0 + 10 * H + 2 * Q + i * Q, mm: 0 })),
    daily: [0, 1, 2, 3].map((i) => ({
      wallMs: DAY0 + i * 24 * H,
      code: 61,
      minC: 2 + i,
      maxC: 7 + i,
      probPct: 30,
    })),
    ...overrides,
  };
}

const raining = (mm: number[]) =>
  card({ minutely: mm.map((value, i) => ({ wallMs: DAY0 + 10 * H + 2 * Q + i * Q, mm: value })) });

describe("weatherGroup", () => {
  const cases: [WeatherGroup, number[]][] = [
    ["clear", [0, 1]],
    ["partly-cloudy", [2]],
    ["overcast", [3]],
    ["fog", [45, 48]],
    ["drizzle", [51, 53, 55, 61, 80]],
    ["rain", [63, 65, 81, 82]],
    ["freezing", [56, 57, 66, 67]],
    ["snow", [71, 73, 75, 77, 85, 86]],
    ["thunderstorm", [95, 96, 99]],
  ];

  it.each(cases)("maps the %s codes", (group, codes) => {
    for (const code of codes) {
      expect(weatherGroup(code, true).group).toBe(group);
      expect(weatherGroup(code, false).group).toBe(group);
    }
  });

  it("uses the group as icon and sky, except for clear weather which has day and night variants", () => {
    expect(weatherGroup(0, true)).toEqual({ group: "clear", icon: "clear", sky: "clear-day" });
    expect(weatherGroup(1, false)).toEqual({ group: "clear", icon: "clear-night", sky: "clear-night" });
    expect(weatherGroup(95, false)).toEqual({
      group: "thunderstorm",
      icon: "thunderstorm",
      sky: "thunderstorm",
    });
    expect(weatherGroup(2, true)).toEqual({
      group: "partly-cloudy",
      icon: "partly-cloudy",
      sky: "partly-cloudy",
    });
  });

  it("treats unknown, negative and fractional codes as overcast", () => {
    for (const code of [4, 44, 100, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(weatherGroup(code, true)).toEqual({ group: "overcast", icon: "overcast", sky: "overcast" });
    }
  });
});

describe("buildWeatherView hero", () => {
  it("carries temperatures, icon, group and sun times", () => {
    const view = buildWeatherView(card(), clock(10, 20));
    expect(digitGroups(view.hero.tempText)).toEqual(["6"]);
    expect(digitGroups(view.hero.feelsText ?? "")).toEqual(["2"]);
    expect(digitGroups(view.hero.gustText ?? "")).toEqual(["41"]);
    expect(view.hero.sunriseText).toBe("08:03");
    expect(view.sunsetText).toBe("15:55");
    expect(view.hero.group).toBe("clear");
    expect(view.hero.icon).toBe("clear");
    expect(view.sky).toBe("clear-day");
    expect(view.day).toBe(true);
    expect(view.stale).toBe(false);
    expect(view.hero.labelText).not.toBe("");
    expect(view.titleText).toContain("Berlin");
  });

  it("writes negative temperatures with their sign", () => {
    const base = card();
    const view = buildWeatherView(
      card({ current: { ...base.current, tempC: -3, feelsC: -9 } }),
      clock(10, 20),
    );
    expect(view.hero.tempText).toContain("-3");
    expect(view.hero.feelsText).toContain("-9");
  });

  it("shows gusts only above 40 km/h", () => {
    const base = card().current;
    const gust = (gustKmh: number | null) =>
      buildWeatherView(card({ current: { ...base, gustKmh } }), clock(10, 20)).hero.gustText;
    expect(gust(40)).toBeNull();
    expect(gust(41)).not.toBeNull();
    expect(gust(null)).toBeNull();
  });

  it("uses placeholders for unknown values and has no feels-like text", () => {
    const base = card().current;
    const view = buildWeatherView(
      card({ current: { ...base, feelsC: null, sunriseMs: null, sunsetMs: null } }),
      clock(10, 20),
    );
    expect(view.hero.feelsText).toBeNull();
    expect(view.hero.sunriseText).toBe(PLACEHOLDER);
    expect(view.sunsetText).toBe(PLACEHOLDER);
  });

  it("switches to the night look and passes on the stale flag", () => {
    const base = card().current;
    const view = buildWeatherView(card({ stale: true, current: { ...base, isDay: false } }), clock(10, 20));
    expect(view).toMatchObject({ sky: "clear-night", day: false, stale: true });
    expect(view.hero.icon).toBe("clear-night");
  });

  it("describes a rainy sky by its group", () => {
    const base = card().current;
    const view = buildWeatherView(card({ current: { ...base, code: 65 } }), clock(10, 20));
    expect(view).toMatchObject({ sky: "rain", hero: { group: "rain", icon: "rain" } });
  });
});

describe("buildWeatherView hourly", () => {
  it("starts after the current local hour and takes every third entry", () => {
    const view = buildWeatherView(card(), clock(10, 20));
    // Entries 11:00, 14:00, 17:00, 20:00, 23:00, 02:00.
    expect(view.hourly.map((slot) => digitGroups(slot.timeText))).toEqual([
      ["11", "00"],
      ["14", "00"],
      ["17", "00"],
      ["20", "00"],
      ["23", "00"],
      ["02", "00"],
    ]);
    expect(view.hourly.map((slot) => digitGroups(slot.tempText))).toEqual([
      ["1"],
      ["4"],
      ["7"],
      ["10"],
      ["13"],
      ["16"],
    ]);
    expect(view.hourly.map((slot) => digitGroups(slot.probText))).toEqual([
      ["5"],
      ["20"],
      ["35"],
      ["50"],
      ["65"],
      ["80"],
    ]);
  });

  it("uses the place's clock, not the machine's", () => {
    // 10:20 UTC is 15:20 at UTC+5: the first slot is 16:00.
    const view = buildWeatherView(card({ utcOffsetSeconds: 5 * 3600 }), clock(10, 20, 0));
    expect(view.hourly[0]?.timeText).toContain("16");
  });

  it("marks night slots with the moon icon and unknown probability with the placeholder", () => {
    const sunny = card().hourly.map((entry) => ({ ...entry, code: 0, probPct: null }));
    const view = buildWeatherView(card({ hourly: sunny }), clock(10, 20));
    expect(view.hourly.map((slot) => slot.icon)).toEqual([
      "clear",
      "clear",
      "clear-night",
      "clear-night",
      "clear-night",
      "clear-night",
    ]);
    expect(view.hourly.every((slot) => slot.probText === PLACEHOLDER)).toBe(true);
    expect(view.hourly[0]?.group).toBe("clear");
  });

  it("shows fewer slots when the data runs out and none when everything is in the past", () => {
    const short = card().hourly.slice(0, 5);
    expect(buildWeatherView(card({ hourly: short }), clock(10, 20)).hourly).toHaveLength(2);
    expect(buildWeatherView(card({ hourly: short }), clock(23, 59)).hourly).toEqual([]);
    expect(buildWeatherView(card({ hourly: [] }), clock(10, 20)).hourly).toEqual([]);
  });

  it("shows at most eight slots, a full day in steps of three hours", () => {
    const long = Array.from({ length: 40 }, (_, i) => ({
      ...card().hourly[0]!,
      wallMs: DAY0 + (10 + i) * H,
    }));
    const view = buildWeatherView(card({ hourly: long }), clock(10, 20));
    expect(view.hourly).toHaveLength(8);
    expect(digitGroups(view.hourly[7]?.timeText ?? "")).toEqual(["08", "00"]);
  });

  it("skips the entry of the current hour exactly on the hour", () => {
    const view = buildWeatherView(card(), clock(11, 0));
    expect(view.hourly[0]?.timeText).toContain("12");
  });
});

describe("buildWeatherView radar", () => {
  it("announces a dry spell until the end of the two hours when nothing falls", () => {
    // Now 10:20: the quarter is 10:15, so the window is 10:30 .. 12:15.
    const view = buildWeatherView(card(), clock(10, 20));
    expect(view.radar.bars).toEqual(Array.from({ length: 8 }, () => 0));
    expect(view.radar.dryUntilText).toBe("12:15");
    expect(digitGroups(view.radar.maxText)).toEqual(["0", "0"]);
  });

  it("scales the bars against the larger of the window maximum and 1 mm", () => {
    const light = buildWeatherView(raining([0.5, 0.25, 0, 0, 0, 0, 0, 0, 9, 9, 9, 9]), clock(10, 20));
    expect(light.radar.bars).toEqual([0.5, 0.25, 0, 0, 0, 0, 0, 0]);
    expect(digitGroups(light.radar.maxText)).toEqual(["0", "5"]);
    expect(light.radar.dryUntilText).toBeNull();

    const heavy = buildWeatherView(raining([0, 2, 4, 1, 0, 0, 0, 0]), clock(10, 20));
    expect(heavy.radar.bars).toEqual([0, 0.5, 1, 0.25, 0, 0, 0, 0]);
    expect(digitGroups(heavy.radar.maxText)).toEqual(["4", "0"]);
  });

  it("only looks at entries after the current quarter", () => {
    // 10:30 is not "after" the quarter that starts at 10:30: the first bar is 10:45.
    const view = buildWeatherView(raining([9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), clock(10, 30));
    expect(view.radar.bars).toEqual(Array.from({ length: 8 }, () => 0));
    expect(view.radar.dryUntilText).toBe("12:30");
  });

  it("keeps as many bars as the data has (a stale card)", () => {
    const view = buildWeatherView(card(), clock(12, 20));
    expect(view.radar.bars).toHaveLength(4);
    expect(view.radar.dryUntilText).toBe("13:15");
  });

  it("has no bars and no dry text without data", () => {
    for (const now of [clock(10, 20), clock(20, 0)]) {
      const view = buildWeatherView(card({ minutely: now === clock(10, 20) ? [] : card().minutely }), now);
      expect(view.radar).toEqual({ bars: [], maxText: PLACEHOLDER, dryUntilText: null });
    }
  });
});

describe("buildWeatherView days", () => {
  it("names today and the weekdays that follow", () => {
    const view = buildWeatherView(card(), clock(10, 20));
    expect(view.days).toHaveLength(4);
    // 6 Dec 2026 is a Sunday.
    expect(view.days[1]?.nameText).toBe("Mon");
    expect(view.days[2]?.nameText).toBe("Tue");
    expect(view.days[0]?.nameText).not.toBe(view.days[1]?.nameText);
    expect(digitGroups(view.days[0]?.rangeText ?? "")).toEqual(["2", "7"]);
    expect(digitGroups(view.days[2]?.rangeText ?? "")).toEqual(["4", "9"]);
    expect(digitGroups(view.days[0]?.probText ?? "")).toEqual(["30"]);
    expect(view.days[0]).toMatchObject({ group: "drizzle", icon: "drizzle" });
  });

  it("covers every weekday name", () => {
    const names = new Set<string>();
    for (let i = 0; i < 7; i++) {
      const daily = [{ wallMs: DAY0 + (i + 1) * 24 * H, code: 0, minC: 0, maxC: 1, probPct: null }];
      const view = buildWeatherView(card({ daily }), clock(10, 20));
      names.add(view.days[0]?.nameText ?? "");
    }
    expect(names.size).toBe(7);
  });

  it("draws clear days with the day icon and shows the placeholder for an unknown probability", () => {
    const daily = [{ wallMs: DAY0, code: 0, minC: -1, maxC: 1, probPct: null }];
    const view = buildWeatherView(card({ daily }), clock(10, 20));
    expect(view.days[0]).toMatchObject({ icon: "clear", probText: PLACEHOLDER });
    expect(view.days[0]?.rangeText).toContain("-1");
  });

  it("skips days that are already over (a stale card) and does not call a later day 'today'", () => {
    const view = buildWeatherView(card(), clock(10, 20) + 24 * H);
    expect(view.days).toHaveLength(3);
    const names = view.days.map((day) => day.nameText);
    expect(new Set(names).size).toBe(3);
    const missingToday = buildWeatherView(card({ daily: card().daily.slice(1) }), clock(10, 20));
    expect(missingToday.days[0]?.nameText).toBe("Mon");
  });

  it("shows at most seven days", () => {
    const daily = Array.from({ length: 9 }, (_, i) => ({ ...card().daily[0]!, wallMs: DAY0 + i * 24 * H }));
    expect(buildWeatherView(card({ daily }), clock(10, 20)).days).toHaveLength(7);
  });

  it("has no rows without data", () => {
    expect(buildWeatherView(card({ daily: [] }), clock(10, 20)).days).toEqual([]);
  });
});

describe("buildRoundWeatherView", () => {
  it("shows the place, current weather, today's range, and three later forecasts", () => {
    const forecast = card();
    const view = buildWeatherView(forecast, clock(12, 40));
    const round = buildRoundWeatherView(forecast, view, clock(12, 40));
    expect(round).toMatchObject({
      titleText: "Berlin",
      tempText: "6°",
      icon: "clear",
      conditionText: "Clear",
      dailyRangeText: "2° / 7°",
      stale: false,
    });
    expect(round.hours.map((hour) => [hour.timeText, hour.tempText, hour.icon])).toEqual([
      ["13:00", "3°", "overcast"],
      ["16:00", "6°", "overcast"],
      ["19:00", "9°", "overcast"],
    ]);
    expect(round.sunStrokes).toHaveLength(2);
    expect(round.sunPosition).not.toBeNull();
    expect(round.sunPosition?.x).toBeGreaterThan(320);
    expect(round.sunPosition?.x).toBeLessThan(340);
    expect(round.sunPosition?.y).toBeGreaterThan(20);
    expect(round.sunPosition?.y).toBeLessThan(45);
  });

  it("keeps the sun path at night and omits the sun marker", () => {
    const base = card();
    const forecast = card({ current: { ...base.current, isDay: false } });
    const round = buildRoundWeatherView(forecast, buildWeatherView(forecast, clock(10, 20)), clock(10, 20));
    expect(round.sunStrokes).toHaveLength(1);
    expect(round.sunPosition).toBeNull();
  });

  it.each([
    ["before sunrise", clock(6, 0)],
    ["after sunset", clock(18, 0)],
  ])("does not place the sun %s", (_label, now) => {
    const forecast = card();
    const round = buildRoundWeatherView(forecast, buildWeatherView(forecast, now), now);
    expect(round.sunStrokes).toHaveLength(1);
    expect(round.sunPosition).toBeNull();
  });

  it.each([
    ["missing sunrise", { sunriseMs: null, sunsetMs: DAY0 + 15 * H }],
    ["missing sunset", { sunriseMs: DAY0 + 8 * H, sunsetMs: null }],
    ["reversed times", { sunriseMs: DAY0 + 16 * H, sunsetMs: DAY0 + 8 * H }],
    ["extreme duration", { sunriseMs: DAY0, sunsetMs: DAY0 + DAY0 }],
    ["cross-day times", { sunriseMs: DAY0 + 23 * H, sunsetMs: DAY0 + 25 * H }],
    ["non-finite time", { sunriseMs: Number.NaN, sunsetMs: DAY0 + 15 * H }],
  ])("keeps the track and omits the marker for %s", (_label, times) => {
    const base = card().current;
    const forecast = card({ current: { ...base, ...times } });
    const round = buildRoundWeatherView(forecast, buildWeatherView(forecast, clock(10, 20)), clock(10, 20));
    expect(round.sunStrokes).toHaveLength(1);
    expect(round.sunPosition).toBeNull();
  });

  it("omits today's range and stops the hourly strip when data is unavailable", () => {
    const forecast = card({ daily: [], hourly: [] });
    const round = buildRoundWeatherView(forecast, buildWeatherView(forecast, clock(10, 20)), clock(10, 20));
    expect(round.dailyRangeText).toBeNull();
    expect(round.hours).toEqual([]);
  });

  it("clamps the marker at sunrise and sunset", () => {
    const base = card().current;
    const forecast = card({ current: { ...base, sunriseMs: DAY0 + 8 * H, sunsetMs: DAY0 + 16 * H } });
    const atSunrise = buildRoundWeatherView(forecast, buildWeatherView(forecast, clock(8, 0)), clock(8, 0));
    const atSunset = buildRoundWeatherView(forecast, buildWeatherView(forecast, clock(16, 0)), clock(16, 0));
    expect(atSunrise.sunPosition).not.toBeNull();
    expect(atSunrise.sunStrokes).toHaveLength(1);
    expect(atSunset.sunPosition).not.toBeNull();
    expect(atSunset.sunStrokes).toHaveLength(2);
  });
});

describe("buildWeatherView determinism", () => {
  it("gives the same result for the same inputs", () => {
    expect(buildWeatherView(card(), clock(10, 20))).toEqual(buildWeatherView(card(), clock(10, 20)));
  });
});

describe("survivors of the mutation run", () => {
  it("starts the strip with the very first entry when it is already after the current hour", () => {
    // Now 09:20 local: the entries start at 10:00 and every third one follows.
    const view = buildWeatherView(card(), clock(9, 20));
    expect(view.hourly.map((slot) => digitGroups(slot.timeText))).toEqual([
      ["10", "00"],
      ["13", "00"],
      ["16", "00"],
      ["19", "00"],
      ["22", "00"],
      ["01", "00"],
    ]);
  });

  it("calls the current day by something other than its weekday name, and the others by their weekday", () => {
    const view = buildWeatherView(card(), clock(10, 20));
    // 6 December 2026 is a Sunday.
    const today = view.days[0]?.nameText ?? "";
    expect(today).not.toBe("");
    expect(today).not.toBe("Sun");
    expect(view.days.map((day) => day.nameText).slice(1)).toEqual(["Mon", "Tue", "Wed"]);
  });

  it("starts at today's row when earlier days are still in the card", () => {
    // Now is Monday 7 December: the Sunday row is dropped and Monday is the first row.
    const view = buildWeatherView(card(), clock(10, 20) + 24 * H);
    const names = view.days.map((day) => day.nameText);
    expect(names).toHaveLength(3);
    expect(names).not.toContain("Sun");
    expect(names[0]).not.toBe("Mon");
    expect(names[0]).not.toBe("");
    expect(names.slice(1)).toEqual(["Tue", "Wed"]);
    expect(view.days.map((day) => digitGroups(day.rangeText))).toEqual([
      ["3", "8"],
      ["4", "9"],
      ["5", "10"],
    ]);
  });

  it("drops every row of an old card when all its days are over", () => {
    expect(buildWeatherView(card(), clock(10, 20) + 5 * 24 * H).days).toEqual([]);
  });
});

const withSun = (sunriseMs: number, sunsetMs: number) =>
  card({ current: { ...card().current, sunriseMs, sunsetMs } });
const roundAt = (forecast: ForecastCard, now: number) =>
  buildRoundWeatherView(forecast, buildWeatherView(forecast, now), now);
const end = (d: string) => d.split(/[MA]/).at(-1)?.split(" ").slice(-2).map(Number);

describe("buildRoundWeatherView sun path", () => {
  it.each([
    ["sunrise equal to sunset", DAY0 + 12 * H, DAY0 + 12 * H, clock(12, 0)],
    ["a sunset on the next day", DAY0 + 23 * H, DAY0 + 25 * H, clock(24, 0)],
  ])("places no sun for %s, although the clock is inside the range", (_label, sunrise, sunset, now) => {
    const round = roundAt(withSun(sunrise, sunset), now);
    expect(round.sunStrokes).toHaveLength(1);
    expect(round.sunPosition).toBeNull();
  });

  it("lights the track up to the marker: half of the day ends at the top", () => {
    const round = roundAt(withSun(DAY0 + 8 * H, DAY0 + 16 * H), clock(12, 0));
    const [track, lit] = round.sunStrokes;
    expect(round.sunPosition).toEqual({ x: 240, y: 16 });
    expect(end(lit?.d ?? "")).toEqual([240, 16]);
    expect(lit?.width).toBe(track?.width);
    expect(track?.width).toBeGreaterThan(0);
    expect(lit?.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(lit?.color).not.toBe(track?.color);
  });

  it("draws the track along the whole way the sun takes", () => {
    const [track, lit] = roundAt(withSun(DAY0 + 8 * H, DAY0 + 16 * H), clock(16, 0)).sunStrokes;
    expect(track?.d).toBe(lit?.d);
    expect(track?.d).not.toBe("");
  });

  it("shows no range for today when the forecast starts tomorrow", () => {
    const forecast = card({ daily: card().daily.slice(1) });
    expect(roundAt(forecast, clock(10, 20)).dailyRangeText).toBeNull();
  });
});
