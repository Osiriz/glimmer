/**
 * Weather content source: the Open-Meteo response schemas (place search and forecast),
 * the forecast card the Weather template shows, and the rules for the picked place.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested
 * in Node and shared by the main process (builds the card) and the template
 * page (renders it, type-only).
 *
 * The data comes from the free Open-Meteo APIs (no key, no account). The search term
 * and the coordinates leave the machine; they are never logged and never put into a
 * card message.
 */

import * as z from "zod";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/** IANA names ("Europe/Berlin", "Etc/GMT+5", "America/Port-au-Prince"): a safe character set, bounded. */
const TIMEZONE_PATTERN = /^[A-Za-z0-9_+\-/]{1,64}$/;

/** Longest place name (also the card label) and longest place detail ("State, Country"). */
const MAX_NAME = 40;
const MAX_DETAIL = 80;
/** Most places a search returns (the request asks for the same number). */
export const MAX_PLACES = 10;

/**
 * Whether a time zone can be used: an IANA name the runtime knows.
 * The name travels in a URL, so the character set is checked first.
 * @param timeZone the time zone name
 * @returns true for a known IANA zone
 */
function isValidTimeZone(timeZone: string): boolean {
  if (!TIMEZONE_PATTERN.test(timeZone)) return false;
  try {
    return new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone.length > 0;
  } catch {
    return false;
  }
}

/** What the user types into the place search: 2 to 80 characters (a single character finds nothing). */
export const WeatherSearchQuerySchema = z.string().trim().min(2).max(80);

/** A place the user picked: where the forecast is wanted and how to show it. */
export const WeatherPlaceSchema = z.object({
  /** Name for the card header and the list. */
  name: z.string().trim().min(1).max(MAX_NAME),
  /** Region and country ("State of Berlin, Germany"), may be empty. */
  detail: z.string().trim().max(MAX_DETAIL),
  /** Degrees north, -90..90. */
  latitude: z.number().min(-90).max(90),
  /** Degrees east, -180..180. */
  longitude: z.number().min(-180).max(180),
  /** IANA time zone name of the place. */
  timeZone: z.string().refine(isValidTimeZone),
});
export type WeatherPlace = z.infer<typeof WeatherPlaceSchema>;

/** The list a search returns over IPC (validated again in the renderer). */
export const WeatherPlacesSchema = z.array(WeatherPlaceSchema).max(MAX_PLACES);

/** Why a place search failed (codes; the form words them). */
const WEATHER_SEARCH_FAILURES = ["unreachable", "rate-limited", "error"] as const;
export type WeatherSearchFailure = (typeof WEATHER_SEARCH_FAILURES)[number];

/** The answer of the place search: the places found, or why there are none. */
export const WeatherSearchSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), places: WeatherPlacesSchema }),
  z.object({ ok: z.literal(false), reason: z.enum(WEATHER_SEARCH_FAILURES) }),
]);
export type WeatherSearch = z.infer<typeof WeatherSearchSchema>;

/** Where the forecast is wanted: a place without its detail line (the card shows only the name). */
export type WeatherLocation = Omit<WeatherPlace, "detail">;

/**
 * The geocoding response. `results` is absent when nothing matches. A single result is
 * checked on its own (see buildWeatherPlaces), so one odd entry does not hide the others.
 */
export const GeocodingResponseSchema = z.object({
  results: z.array(z.unknown()).default([]),
});
export type GeocodingResponse = z.infer<typeof GeocodingResponseSchema>;

/** The used fields of one geocoding result; region and country are optional. */
const GeocodingResultSchema = z.object({
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
  admin1: z.string().optional().catch(undefined),
  country: z.string().optional().catch(undefined),
});

/**
 * The places of a geocoding response.
 * @param response the validated response
 * @returns up to ten places; results without a usable name, coordinates or time zone are dropped
 */
export function buildWeatherPlaces(response: GeocodingResponse): WeatherPlace[] {
  const places: WeatherPlace[] = [];
  for (const raw of response.results) {
    const result = GeocodingResultSchema.safeParse(raw);
    if (!result.success) continue;
    const { name, latitude, longitude, timezone, admin1, country } = result.data;
    const place = WeatherPlaceSchema.safeParse({
      name: name.trim().slice(0, MAX_NAME),
      detail: [admin1, country]
        .map((part) => part?.trim() ?? "")
        .filter((part) => part !== "")
        .join(", ")
        .slice(0, MAX_DETAIL),
      latitude,
      longitude,
      timeZone: timezone,
    });
    if (place.success) places.push(place.data);
    if (places.length === MAX_PLACES) break;
  }
  return places;
}

// ---------------------------------------------------------------------------
// The forecast card
// ---------------------------------------------------------------------------

const Int = z.number().int();
const Percent = z.number().int().min(0).max(100);

/** Most entries a card carries (the request asks for fewer; a hostile answer cannot blow the card up). */
const MAX_HOURLY = 24;
const MAX_MINUTELY = 16;
const MAX_DAILY = 7;

/**
 * The forecast the template renders. All times are "wall" milliseconds: the local
 * date and time of the place read as if they were UTC (`Date.UTC`), so the view can
 * format them with the `getUTC*` methods without any time zone database. The view
 * needs `utcOffsetSeconds` once, to turn the real clock into the same scale.
 *
 * Values are rounded (whole degrees, whole km/h) on purpose: the display is slow
 * (see docs/architecture.md), so the card must only change when something visible changes.
 */
export const ForecastCardSchema = z.object({
  kind: z.literal("forecast"),
  /** True when the latest refresh failed and the numbers may be outdated. */
  stale: z.boolean(),
  /** Place name for the header. */
  label: z.string().max(MAX_NAME),
  /** Offset of the place from UTC in seconds, at the time of the response. */
  utcOffsetSeconds: Int,
  current: z.object({
    tempC: Int,
    feelsC: Int.nullable(),
    /** WMO weather code. */
    code: Int,
    isDay: z.boolean(),
    gustKmh: Int.nullable(),
    /** Today's sunrise/sunset (wall ms), null when unknown (e.g. polar day). */
    sunriseMs: z.number().nullable(),
    sunsetMs: z.number().nullable(),
  }),
  hourly: z
    .array(
      z.object({
        wallMs: z.number(),
        tempC: Int,
        code: Int,
        isDay: z.boolean(),
        probPct: Percent.nullable(),
      }),
    )
    .max(MAX_HOURLY),
  /** Precipitation (mm) of the 15 minutes that END at `wallMs`. */
  minutely: z.array(z.object({ wallMs: z.number(), mm: z.number().min(0) })).max(MAX_MINUTELY),
  daily: z
    .array(
      z.object({
        wallMs: z.number(),
        code: Int,
        minC: Int,
        maxC: Int,
        probPct: Percent.nullable(),
      }),
    )
    .max(MAX_DAILY),
});
export type ForecastCard = z.infer<typeof ForecastCardSchema>;

/** Everything the template can be asked to show. */
export const WeatherCardSchema = z.discriminatedUnion("kind", [ForecastCardSchema, MessageCardSchema]);
export type WeatherCard = z.infer<typeof WeatherCardSchema>;

// ---------------------------------------------------------------------------
// Open-Meteo response and its mapping to the card
// ---------------------------------------------------------------------------

/** "2026-12-06T10:15" (current, hourly, minutely, sunrise/sunset) or "2026-12-06" (daily). */
const TimeText = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/);
/** A value series; a gap is null. The series of one block may differ in length. */
const Values = z.array(z.number().nullable());

/**
 * The forecast response (only the used fields). The `current` block is required: without
 * it there is nothing to show. The other blocks are lenient (a missing or malformed block
 * becomes null and the card simply has an empty section), like the Unraid sections.
 */
export const OpenMeteoResponseSchema = z.object({
  utc_offset_seconds: z.number().int().min(-86_400).max(86_400),
  current: z.object({
    time: TimeText,
    temperature_2m: z.number(),
    apparent_temperature: z.number().nullable(),
    weather_code: z.number().int(),
    is_day: z.union([z.literal(0), z.literal(1)]),
    wind_gusts_10m: z.number().nullable(),
  }),
  minutely_15: z
    .object({ time: z.array(TimeText), precipitation: Values })
    .nullable()
    .catch(null),
  hourly: z
    .object({
      time: z.array(TimeText),
      temperature_2m: Values,
      weather_code: Values,
      precipitation_probability: Values,
      is_day: Values,
    })
    .nullable()
    .catch(null),
  daily: z
    .object({
      time: z.array(TimeText),
      temperature_2m_max: Values,
      temperature_2m_min: Values,
      weather_code: Values,
      precipitation_probability_max: Values,
      sunrise: z.array(TimeText.nullable().catch(null)),
      sunset: z.array(TimeText.nullable().catch(null)),
    })
    .nullable()
    .catch(null),
});
export type OpenMeteoResponse = z.infer<typeof OpenMeteoResponseSchema>;

/**
 * Local date/time text as wall milliseconds.
 * @param text "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" (already shape-checked)
 * @returns the wall milliseconds, or null for an impossible date or time (month 13, 24:00, ...)
 */
function parseWallMs(text: string): number | null {
  const [date = "", time = "00:00"] = text.split("T");
  const ms = Date.parse(`${date}T${time}:00Z`);
  // Date.parse rolls some impossible days over (Feb 31): only a text that survives the round trip counts.
  if (Number.isNaN(ms) || !new Date(ms).toISOString().startsWith(`${date}T${time}`)) return null;
  return ms;
}

/**
 * The value at an index of a series.
 * @param values the series
 * @param index the position
 * @returns the value, or null for a gap or a missing entry (shorter series)
 */
function valueAt(values: readonly (number | null)[], index: number): number | null {
  return values[index] ?? null;
}

/**
 * Round to a whole number (never -0, so a card compares equal to a hand-written one).
 * @param value a finite number
 * @returns the rounded value
 */
function roundInt(value: number): number {
  return Math.round(value) + 0;
}

/**
 * A probability for the card.
 * @param value the percentage (null for a gap)
 * @returns whole percent inside 0..100, or null
 */
function toProbability(value: number | null): number | null {
  return value === null ? null : Math.min(100, Math.max(0, roundInt(value)));
}

/**
 * Build the forecast card.
 * @param response the validated Open-Meteo response
 * @param stale whether the numbers are known to be outdated
 * @param label the place name for the header
 * @returns the card for the template
 */
export function buildForecastCard(response: OpenMeteoResponse, stale: boolean, label: string): ForecastCard {
  const { current, hourly, minutely_15: minutely, daily } = response;

  const hourlyCard: ForecastCard["hourly"] = [];
  if (hourly !== null) {
    for (const [index, time] of hourly.time.entries()) {
      const wallMs = parseWallMs(time);
      const temp = valueAt(hourly.temperature_2m, index);
      const code = valueAt(hourly.weather_code, index);
      if (wallMs === null || temp === null || code === null) continue;
      hourlyCard.push({
        wallMs,
        tempC: roundInt(temp),
        code: roundInt(code),
        isDay: valueAt(hourly.is_day, index) === 1,
        probPct: toProbability(valueAt(hourly.precipitation_probability, index)),
      });
    }
  }

  const minutelyCard: ForecastCard["minutely"] = [];
  if (minutely !== null) {
    for (const [index, time] of minutely.time.entries()) {
      const wallMs = parseWallMs(time);
      const mm = valueAt(minutely.precipitation, index);
      if (wallMs === null || mm === null) continue;
      minutelyCard.push({ wallMs, mm: Math.max(0, Math.round(mm * 100) / 100) });
    }
  }

  const dailyCard: ForecastCard["daily"] = [];
  let sunriseMs: number | null = null;
  let sunsetMs: number | null = null;
  if (daily !== null) {
    const today = parseWallMs(current.time.slice(0, 10));
    for (const [index, time] of daily.time.entries()) {
      const wallMs = parseWallMs(time);
      if (wallMs === null) continue;
      if (wallMs === today) {
        sunriseMs = parseWallMs(daily.sunrise[index] ?? "");
        sunsetMs = parseWallMs(daily.sunset[index] ?? "");
      }
      const min = valueAt(daily.temperature_2m_min, index);
      const max = valueAt(daily.temperature_2m_max, index);
      const code = valueAt(daily.weather_code, index);
      if (min === null || max === null || code === null) continue;
      dailyCard.push({
        wallMs,
        code: roundInt(code),
        minC: roundInt(min),
        maxC: roundInt(max),
        probPct: toProbability(valueAt(daily.precipitation_probability_max, index)),
      });
    }
  }

  const gust = current.wind_gusts_10m;
  return {
    kind: "forecast",
    stale,
    label: label.slice(0, MAX_NAME),
    utcOffsetSeconds: response.utc_offset_seconds,
    current: {
      tempC: roundInt(current.temperature_2m),
      feelsC: current.apparent_temperature === null ? null : roundInt(current.apparent_temperature),
      code: current.weather_code,
      isDay: current.is_day === 1,
      gustKmh: gust === null ? null : Math.max(0, roundInt(gust)),
      sunriseMs,
      sunsetMs,
    },
    hourly: hourlyCard.slice(0, MAX_HOURLY),
    minutely: minutelyCard.slice(0, MAX_MINUTELY),
    daily: dailyCard.slice(0, MAX_DAILY),
  };
}
