/**
 * View model of the Weather card: every text, icon name and bar value the template
 * shows, derived from the card and the current time. Pure and DOM-free (no `Intl`,
 * no `toLocale*`: the output is the same on every machine), so the template page only
 * writes strings into elements and the logic is unit-tested.
 *
 * Imports from model.ts are type-only, so the template bundle does not pull in zod.
 */

import { arcPath, roundPoint, ROUND_TRACK } from "../../sourcekit/roundShapes";
import type { RoundStroke } from "../../sourcekit/roundShapes";
import { PLACEHOLDER } from "../../sourcekit/format";
import type { ForecastCard } from "./model";

/** The weather classes the card distinguishes (WMO codes are folded into these). */
export type WeatherGroup =
  "clear" | "partly-cloudy" | "overcast" | "fog" | "drizzle" | "rain" | "freezing" | "snow" | "thunderstorm";

/** Icon to draw: the group's icon, with a moon variant of "clear" at night. */
export type IconName = WeatherGroup | "clear-night";

/** Sky backdrop: "clear" is split into day and night, the others follow the group. */
export type SkyName = Exclude<WeatherGroup, "clear"> | "clear-day" | "clear-night";

/** Classification of one weather code. */
export interface WeatherLook {
  readonly group: WeatherGroup;
  readonly icon: IconName;
  readonly sky: SkyName;
}

/** WMO weather interpretation codes (Open-Meteo) per group. Anything else counts as overcast. */
const CODES: Readonly<Record<Exclude<WeatherGroup, "overcast">, readonly number[]>> = {
  clear: [0, 1],
  "partly-cloudy": [2],
  fog: [45, 48],
  drizzle: [51, 53, 55, 61, 80],
  rain: [63, 65, 81, 82],
  freezing: [56, 57, 66, 67],
  snow: [71, 73, 75, 77, 85, 86],
  thunderstorm: [95, 96, 99],
};

const GROUP_BY_CODE: ReadonlyMap<number, WeatherGroup> = new Map(
  Object.entries(CODES).flatMap(([group, codes]) =>
    codes.map((code): [number, WeatherGroup] => [code, group as WeatherGroup]),
  ),
);

/** Short condition text of each group. */
const GROUP_LABELS: Readonly<Record<WeatherGroup, string>> = {
  clear: "Clear",
  "partly-cloudy": "Partly cloudy",
  overcast: "Overcast",
  fog: "Fog",
  drizzle: "Drizzle",
  rain: "Rain",
  freezing: "Freezing",
  snow: "Snow",
  thunderstorm: "Thunderstorm",
};

/**
 * Classify a WMO weather code.
 * @param code the WMO code (unknown, negative or fractional values count as overcast)
 * @param isDay whether it is daytime (only changes clear weather)
 * @returns the group, the icon to draw and the sky backdrop
 */
export function weatherGroup(code: number, isDay: boolean): WeatherLook {
  const group = GROUP_BY_CODE.get(code) ?? "overcast";
  if (group === "clear") {
    return isDay
      ? { group, icon: "clear", sky: "clear-day" }
      : { group, icon: "clear-night", sky: "clear-night" };
  }
  return { group, icon: group, sky: group };
}

/** The big block at the top. */
export interface HeroView {
  readonly sunriseText: string;
  /** Temperature, e.g. "6°". */
  readonly tempText: string;
  /** Apparent temperature, null when unknown. */
  readonly feelsText: string | null;
  /** Wind gusts, only when they are strong (above 40 km/h), else null. */
  readonly gustText: string | null;
  readonly icon: IconName;
  readonly labelText: string;
  readonly group: WeatherGroup;
}

/** One slot of the hourly strip. */
export interface HourView {
  readonly timeText: string;
  readonly icon: IconName;
  readonly group: WeatherGroup;
  readonly probText: string;
  readonly tempText: string;
}

/** The rain radar of the next two hours. */
export interface RadarView {
  /** One bar per 15 minutes, 0..1 (1 = the larger of the window's maximum and 1 mm). */
  readonly bars: readonly number[];
  readonly maxText: string;
  /** End of the window (HH:mm) when no rain is expected in it, else null. */
  readonly dryUntilText: string | null;
}

/** One row of the daily outlook. */
export interface DayView {
  readonly nameText: string;
  readonly icon: IconName;
  readonly group: WeatherGroup;
  readonly probText: string;
  /** "2° / 7°" (low / high). */
  readonly rangeText: string;
}

/** Everything the template shows. */
export interface WeatherView {
  readonly sky: SkyName;
  /** Daytime at the place (drives the colours of the card). */
  readonly day: boolean;
  /** The numbers are known to be outdated. */
  readonly stale: boolean;
  readonly titleText: string;
  readonly hero: HeroView;
  /** Up to eight slots, three hours apart; the page shows as many as its width holds. */
  readonly hourly: readonly HourView[];
  readonly radar: RadarView;
  /** Up to seven days; the page shows as many as its height holds. */
  readonly days: readonly DayView[];
  readonly sunsetText: string;
  /** Compact view for a round display. */
  readonly round: RoundWeatherView;
}

/** The compact weather display for a round screen. */
export interface RoundWeatherView {
  readonly titleText: string;
  readonly tempText: string;
  readonly icon: IconName;
  readonly conditionText: string;
  readonly dailyRangeText: string | null;
  readonly hours: readonly HourView[];
  readonly sunStrokes: readonly RoundStroke[];
  /** Centre of the sun marker, or null when it is not daytime or the sun times are unusable. */
  readonly sunPosition: { readonly x: number; readonly y: number } | null;
  readonly stale: boolean;
}

const HOUR_MS = 3_600_000;
const QUARTER_MS = 900_000;
const DAY_MS = 86_400_000;
const ROUND_SUN_START = 225;
const ROUND_SUN_SWEEP = 270;
const ROUND_SUN_RADIUS = 224;
const ROUND_SUN_WIDTH = 14;
const SUN_COLOR = "#ffc93c";
const SUN_TRACK = ROUND_TRACK;
/**
 * A day of forecast in steps of three hours: the most slots the widest and tallest layouts show. The slots a
 * layout hides only ever change together with its first one (and hidden days with today's row), so they
 * cause no repaint of their own.
 */
const HOURLY_SLOTS = 8;
const HOURLY_STEP = 3;
const RADAR_BARS = 8;
const DAYS_SHOWN = 7;
/** Gusts are only worth a line above this speed (km/h). */
const GUST_NOTICE_KMH = 40;
const WEEKDAYS = "SunMonTueWedThuFriSat";

/**
 * Two-digit number.
 * @param value 0..99
 * @returns the zero-padded text
 */
function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Clock text of a wall time.
 * @param wallMs local wall-clock milliseconds (null when unknown)
 * @returns "HH:mm" (24 h), or the placeholder
 */
function clockText(wallMs: number | null): string {
  if (wallMs === null) return PLACEHOLDER;
  const date = new Date(wallMs);
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/**
 * Rain probability text.
 * @param percent the probability (null when unknown)
 * @returns e.g. "30%", or the placeholder
 */
function probText(percent: number | null): string {
  return percent === null ? PLACEHOLDER : `${percent}%`;
}

/**
 * The hourly strip: the first entry after the current local hour, then every third one.
 * @param card the forecast card
 * @param nowLocal the current time on the wall-clock scale
 * @returns up to eight slots (fewer when the data runs out)
 */
function hourlyView(card: ForecastCard, nowLocal: number): HourView[] {
  const thisHour = Math.floor(nowLocal / HOUR_MS) * HOUR_MS;
  const first = card.hourly.findIndex((entry) => entry.wallMs > thisHour);
  const slots: HourView[] = [];
  if (first < 0) return slots;
  for (let slot = 0; slot < HOURLY_SLOTS; slot++) {
    const entry = card.hourly[first + slot * HOURLY_STEP];
    if (entry === undefined) break;
    const look = weatherGroup(entry.code, entry.isDay);
    slots.push({
      timeText: clockText(entry.wallMs),
      icon: look.icon,
      group: look.group,
      probText: probText(entry.probPct),
      tempText: `${entry.tempC}°`,
    });
  }
  return slots;
}

/**
 * The rain radar. Each minutely value is the precipitation of the 15 minutes that END at
 * its time stamp, so the next two hours are the first eight entries after the current quarter.
 * @param card the forecast card
 * @param nowLocal the current time on the wall-clock scale
 * @returns the bars and texts (no bars when the window has no data)
 */
function radarView(card: ForecastCard, nowLocal: number): RadarView {
  const quarter = Math.floor(nowLocal / QUARTER_MS) * QUARTER_MS;
  const window = card.minutely.filter((entry) => entry.wallMs > quarter).slice(0, RADAR_BARS);
  const last = window.at(-1);
  if (last === undefined) return { bars: [], maxText: PLACEHOLDER, dryUntilText: null };
  const maxMm = Math.max(...window.map((entry) => entry.mm));
  const scale = Math.max(maxMm, 1);
  return {
    bars: window.map((entry) => Math.min(1, entry.mm / scale)),
    maxText: `max ${maxMm.toFixed(1)} mm`,
    dryUntilText: maxMm === 0 ? clockText(last.wallMs) : null,
  };
}

/**
 * The daily outlook: today and the following days.
 * @param card the forecast card
 * @param nowLocal the current time on the wall-clock scale
 * @returns up to seven rows
 */
function daysView(card: ForecastCard, nowLocal: number): DayView[] {
  const today = Math.floor(nowLocal / DAY_MS) * DAY_MS;
  return card.daily
    .filter((entry) => entry.wallMs >= today)
    .slice(0, DAYS_SHOWN)
    .map((entry) => {
      const look = weatherGroup(entry.code, true);
      const weekday = new Date(entry.wallMs).getUTCDay() * 3;
      return {
        nameText: entry.wallMs === today ? "Today" : WEEKDAYS.slice(weekday, weekday + 3),
        icon: look.icon,
        group: look.group,
        probText: probText(entry.probPct),
        rangeText: `${entry.minC}° / ${entry.maxC}°`,
      };
    });
}

/**
 * Everything the template shows for a forecast card.
 * @param card the forecast card
 * @param now the real clock (epoch ms); the place's offset is applied here
 * @returns the view model
 */
export function buildWeatherView(card: ForecastCard, now: number): WeatherView {
  const nowLocal = now + card.utcOffsetSeconds * 1000;
  const { current } = card;
  const look = weatherGroup(current.code, current.isDay);
  const view = {
    sky: look.sky,
    day: current.isDay,
    stale: card.stale,
    titleText: card.label,
    hero: {
      sunriseText: clockText(current.sunriseMs),
      tempText: `${current.tempC}°`,
      feelsText: current.feelsC === null ? null : `feels like ${current.feelsC}°`,
      gustText:
        current.gustKmh !== null && current.gustKmh > GUST_NOTICE_KMH
          ? `Gusts ${current.gustKmh} km/h`
          : null,
      icon: look.icon,
      labelText: GROUP_LABELS[look.group],
      group: look.group,
    },
    hourly: hourlyView(card, nowLocal),
    radar: radarView(card, nowLocal),
    days: daysView(card, nowLocal),
    sunsetText: clockText(current.sunsetMs),
  };
  return { ...view, round: buildRoundWeatherView(card, view, now) };
}

/**
 * Build the compact weather view for a round display.
 * @param card the forecast
 * @param view its already-built view model
 * @param now the real clock (epoch ms)
 * @returns the round view, with no sun marker when daylight cannot be established
 */
export function buildRoundWeatherView(
  card: ForecastCard,
  view: Pick<WeatherView, "titleText" | "hero" | "hourly" | "days" | "stale">,
  now: number,
): RoundWeatherView {
  const sunrise = card.current.sunriseMs;
  const sunset = card.current.sunsetMs;
  const nowLocal = now + card.utcOffsetSeconds * 1000;
  const validSunTimes =
    sunrise !== null &&
    sunset !== null &&
    Number.isFinite(sunrise) &&
    Number.isFinite(sunset) &&
    sunset > sunrise &&
    Math.floor(sunrise / DAY_MS) === Math.floor(sunset / DAY_MS) &&
    sunset - sunrise <= DAY_MS;
  const sunStrokes: RoundStroke[] = [
    {
      d: arcPath(ROUND_SUN_RADIUS, ROUND_SUN_START, ROUND_SUN_START + ROUND_SUN_SWEEP),
      color: SUN_TRACK,
      width: ROUND_SUN_WIDTH,
    },
  ];
  let sunPosition: RoundWeatherView["sunPosition"] = null;
  if (
    validSunTimes &&
    Number.isFinite(nowLocal) &&
    card.current.isDay &&
    nowLocal >= sunrise &&
    nowLocal <= sunset
  ) {
    const progress = (nowLocal - sunrise) / (sunset - sunrise);
    if (progress > 0) {
      sunStrokes.push({
        d: arcPath(ROUND_SUN_RADIUS, ROUND_SUN_START, ROUND_SUN_START + ROUND_SUN_SWEEP * progress),
        color: SUN_COLOR,
        width: ROUND_SUN_WIDTH,
      });
    }
    const [x = "240", y = "240"] = roundPoint(
      ROUND_SUN_START + ROUND_SUN_SWEEP * progress,
      ROUND_SUN_RADIUS,
    ).split(" ");
    sunPosition = { x: Number(x), y: Number(y) };
  }
  const today = view.days.find((day) => day.nameText === "Today");
  return {
    titleText: view.titleText,
    tempText: view.hero.tempText,
    icon: view.hero.icon,
    conditionText: view.hero.labelText,
    dailyRangeText: today?.rangeText ?? null,
    hours: view.hourly.slice(0, 3),
    sunStrokes,
    sunPosition,
    stale: view.stale,
  };
}
