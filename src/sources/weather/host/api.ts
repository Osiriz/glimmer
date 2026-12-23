/**
 * Clients for the Open-Meteo forecast API (`GET https://api.open-meteo.com/v1/forecast`) and
 * its geocoding API (`GET https://geocoding-api.open-meteo.com/v1/search`), both free and
 * keyless. The coordinates and the search term are the only personal data in the requests,
 * so every failure is reported as a WeatherApiError carrying only a kind and an HTTP
 * status — never a URL, a coordinate, a search term or a body.
 *
 * The network function is injected so the client is unit-tested without a network.
 */

import { buildWeatherPlaces, GeocodingResponseSchema, MAX_PLACES, OpenMeteoResponseSchema } from "../model";
import type {
  OpenMeteoResponse,
  WeatherLocation,
  WeatherPlace,
  WeatherSearch,
  WeatherSearchFailure,
} from "../model";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../../../core/http";
import type { FetchLike, FetchResponse } from "../../../core/http";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";
import { SourceApiError } from "../../../sourcekit/host/polling/sourceApiError";

/** Why a weather call failed. */
export type WeatherErrorKind = "rate" | "network" | "server" | "shape" | "request";

/** A failed weather call; never contains the URL, the coordinates or the search term. */
export class WeatherApiError extends SourceApiError<WeatherErrorKind> {
  /**
   * @param kind the failure category
   * @param status the HTTP status (0 when there was none)
   * @param causeCode why, as a code that is safe to log
   */
  constructor(kind: WeatherErrorKind, status: number, causeCode: string | null = null) {
    super("Weather request", kind, status, causeCode);
    this.name = "WeatherApiError";
  }
}

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const REQUEST_TIMEOUT_MS = 10_000;
/** Largest accepted response body (forecast and place search are a few dozen KiB). */
const MAX_BODY_BYTES = 1024 * 1024;
/** Identifies this app. */
const USER_AGENT = "Glimmer";

/**
 * A coordinate for the URL, rounded to two decimals (about 1 km).
 * @param value degrees
 * @returns the number as text without a stray "-0"
 */
function roundCoordinate(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/**
 * The query string. Coordinates are rounded (see roundCoordinate): enough for a forecast,
 * and less precise than the geocoding result. The time zone (an IANA name) stays encoded.
 * @param location the place
 * @returns the query parameters
 */
function forecastParams(location: WeatherLocation): URLSearchParams {
  return new URLSearchParams({
    latitude: roundCoordinate(location.latitude),
    longitude: roundCoordinate(location.longitude),
    current: "temperature_2m,apparent_temperature,weather_code,is_day,wind_gusts_10m",
    minutely_15: "precipitation",
    hourly: "temperature_2m,weather_code,precipitation_probability,is_day",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,sunrise,sunset",
    timezone: location.timeZone,
    forecast_days: "4",
    forecast_minutely_15: "12",
    forecast_hours: "18",
  });
}

/**
 * GET a URL and read the JSON body.
 * @param fetchFn the network function
 * @param url the request URL (never put into an error)
 * @param signal aborts the request (optional); a timeout is always added
 * @returns the unvalidated body
 * @throws WeatherApiError "rate" for 429, "request" for other 4xx, "server" for other failures,
 *   "network" without a (complete) response, "shape" for a body that is not JSON
 */
async function getJson(fetchFn: FetchLike, url: string, signal?: AbortSignal): Promise<unknown> {
  let response: FetchResponse;
  try {
    response = await fetchFn(url, {
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
  } catch (error) {
    throw new WeatherApiError("network", 0, networkCause(error));
  }
  const status = response.status;
  if (status < 200 || status >= 300) await discardBody(response);
  if (status === 429) throw new WeatherApiError("rate", status);
  if (status >= 400 && status < 500) throw new WeatherApiError("request", status);
  if (status < 200 || status >= 300) throw new WeatherApiError("server", status);
  // Reading the body can still time out / abort / drop (the signal covers it): that is a
  // network failure; only a body that arrived but is not JSON (SyntaxError) is a shape problem.
  try {
    return await readJsonBody(response, MAX_BODY_BYTES);
  } catch (error) {
    throw new WeatherApiError(bodyErrorKind(error), status, networkCause(error));
  }
}

/** Forecast client bound to one place. */
export class WeatherApi {
  private readonly fetchFn: FetchLike;
  private readonly location: WeatherLocation;
  private readonly outerSignal: AbortSignal;

  /**
   * @param fetchFn the network function
   * @param location the place (already validated)
   * @param signal aborts the in-flight request (service stop)
   */
  constructor(fetchFn: FetchLike, location: WeatherLocation, signal: AbortSignal) {
    this.fetchFn = fetchFn;
    this.location = location;
    this.outerSignal = signal;
  }

  /**
   * Fetch the forecast.
   * @returns the validated response
   * @throws WeatherApiError see getJson; "shape" also for a well-formed body of the wrong structure
   */
  async forecast(): Promise<OpenMeteoResponse> {
    const url = `${FORECAST_URL}?${forecastParams(this.location).toString()}`;
    const body = await getJson(this.fetchFn, url, this.outerSignal);
    const parsed = OpenMeteoResponseSchema.safeParse(body);
    if (!parsed.success) throw new WeatherApiError("shape", 200, shapeCause(parsed.error));
    return parsed.data;
  }
}

/**
 * Search places by name.
 * @param fetchFn the network function
 * @param query the search term (already validated: 2 to 80 characters)
 * @returns up to ten places, empty when nothing matches
 * @throws WeatherApiError see getJson; "shape" also for a well-formed body of the wrong structure
 */
export async function searchPlaces(fetchFn: FetchLike, query: string): Promise<WeatherPlace[]> {
  const params = new URLSearchParams({
    name: query,
    count: String(MAX_PLACES),
    language: "en",
    format: "json",
  });
  const body = await getJson(fetchFn, `${GEOCODING_URL}?${params.toString()}`);
  const parsed = GeocodingResponseSchema.safeParse(body);
  if (!parsed.success) throw new WeatherApiError("shape", 200, shapeCause(parsed.error));
  return buildWeatherPlaces(parsed.data);
}

/**
 * The reason code of a failed place search.
 * @param error what the search threw
 * @returns the code the form words
 */
function searchFailure(error: unknown): WeatherSearchFailure {
  if (!(error instanceof WeatherApiError)) return "error";
  if (error.kind === "network") return "unreachable";
  return error.kind === "rate" ? "rate-limited" : "error";
}

/**
 * Search places for the form and turn the outcome into the answer of the channel.
 * @param fetchFn the network function
 * @param query the search term (already validated)
 * @param onFailure told why the search failed, for the log (never the term)
 * @returns the places, or the reason there are none
 */
export async function findPlaces(
  fetchFn: FetchLike,
  query: string,
  onFailure: (report: string) => void,
): Promise<WeatherSearch> {
  try {
    return { ok: true, places: await searchPlaces(fetchFn, query) };
  } catch (error) {
    onFailure(failureReport(error));
    return { ok: false, reason: searchFailure(error) };
  }
}
