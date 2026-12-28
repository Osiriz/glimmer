import { describe, expect, it } from "vitest";
import {
  ForecastCardSchema,
  GeocodingResponseSchema,
  MAX_PLACES,
  OpenMeteoResponseSchema,
  WeatherCardSchema,
  WeatherPlaceSchema,
  WeatherPlacesSchema,
  WeatherSearchQuerySchema,
  WeatherSearchSchema,
  buildForecastCard,
  buildWeatherPlaces,
} from "./model";
import { messageCard } from "../../sourcekit/messageCard";
import type { ForecastCard, OpenMeteoResponse } from "./model";

describe("WeatherSearchSchema", () => {
  it("accepts the places found or the reason why there are none, and nothing else", () => {
    const place = {
      name: "Berlin",
      detail: "Germany",
      latitude: 52.5,
      longitude: 13.4,
      timeZone: "Europe/Berlin",
    };
    for (const answer of [
      { ok: true, places: [place] },
      { ok: true, places: [] },
      { ok: false, reason: "rate-limited" },
    ]) {
      expect(WeatherSearchSchema.parse(answer)).toEqual(answer);
    }
    for (const answer of [{ ok: true }, { ok: false }, { ok: false, reason: "x" }, { places: [] }]) {
      expect(WeatherSearchSchema.safeParse(answer).success).toBe(false);
    }
  });
});

// A real-shaped answer: Berlin, 6 December 2026, 10:15 local (offset 1 h), 18 hourly entries.
function rawBody(): Record<string, unknown> {
  return {
    utc_offset_seconds: 3600,
    current: {
      time: "2026-12-06T10:15",
      temperature_2m: 5.6,
      apparent_temperature: 2.4,
      weather_code: 3,
      is_day: 1,
      wind_gusts_10m: 45.5,
    },
    minutely_15: {
      time: ["2026-12-06T10:30", "2026-12-06T10:45", "2026-12-06T11:00"],
      precipitation: [0, 0.34567, 1.5],
    },
    hourly: {
      time: ["2026-12-06T10:00", "2026-12-06T11:00", "2026-12-06T12:00"],
      temperature_2m: [5.4, 6.5, 7.49],
      weather_code: [3, 61, 80],
      precipitation_probability: [10, 60.4, null],
      is_day: [1, 1, 0],
    },
    daily: {
      time: ["2026-12-06", "2026-12-07"],
      temperature_2m_max: [7.4, 9.6],
      temperature_2m_min: [2.5, -0.4],
      weather_code: [3, 71],
      precipitation_probability_max: [20, 120],
      sunrise: ["2026-12-06T08:03", "2026-12-07T08:04"],
      sunset: ["2026-12-06T15:55", "2026-12-07T15:54"],
    },
  };
}

function parse(body: Record<string, unknown> = rawBody()): OpenMeteoResponse {
  return OpenMeteoResponseSchema.parse(body);
}

// A real-shaped geocoding result (Berlin).
function rawResult(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 2950159,
    name: "Berlin",
    latitude: 52.52437,
    longitude: 13.41053,
    elevation: 74,
    feature_code: "PPLC",
    country_code: "DE",
    timezone: "Europe/Berlin",
    population: 3426354,
    country: "Germany",
    admin1: "State of Berlin",
    ...extra,
  };
}

function places(...results: unknown[]) {
  return buildWeatherPlaces(GeocodingResponseSchema.parse({ results }));
}

describe("WeatherSearchQuerySchema", () => {
  it("trims and accepts 2 to 80 characters", () => {
    expect(WeatherSearchQuerySchema.parse("  Berlin ")).toBe("Berlin");
    expect(WeatherSearchQuerySchema.safeParse("Ab").success).toBe(true);
    expect(WeatherSearchQuerySchema.safeParse("a".repeat(80)).success).toBe(true);
  });

  it("rejects empty, single-character, blank and oversized terms and non-strings", () => {
    for (const value of ["", "a", "  a  ", "   ", "a".repeat(81), 5, null, undefined]) {
      expect(WeatherSearchQuerySchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("WeatherPlaceSchema", () => {
  const place = {
    name: " Berlin ",
    detail: "Germany",
    latitude: 52.52,
    longitude: 13.41,
    timeZone: "Europe/Berlin",
  };

  it("trims the texts and accepts the limits", () => {
    expect(WeatherPlaceSchema.parse(place).name).toBe("Berlin");
    expect(WeatherPlaceSchema.safeParse({ ...place, detail: "" }).success).toBe(true);
    expect(
      WeatherPlaceSchema.safeParse({ ...place, name: "n".repeat(40), detail: "d".repeat(80) }).success,
    ).toBe(true);
    expect(WeatherPlaceSchema.safeParse({ ...place, latitude: -90, longitude: 180 }).success).toBe(true);
  });

  it("rejects unusable names, details, coordinates and time zones", () => {
    for (const bad of [
      { name: "" },
      { name: "   " },
      { name: "n".repeat(41) },
      { detail: "d".repeat(81) },
      { latitude: 90.1 },
      { latitude: -90.1 },
      { longitude: 180.1 },
      { longitude: -180.1 },
      { latitude: Number.NaN },
      { latitude: "52" },
      { timeZone: "auto" },
      { timeZone: "" },
      { timeZone: "Mars/Olympus" },
      { timeZone: "Europe/Berlin&x=1" },
      { timeZone: "../etc" },
      { timeZone: "a".repeat(65) },
      { timeZone: "Europe/Berlin\n" },
      { timeZone: 5 },
    ]) {
      expect(WeatherPlaceSchema.safeParse({ ...place, ...bad }).success).toBe(false);
    }
  });

  it("knows IANA zones including offsets and nested names", () => {
    for (const timeZone of ["UTC", "America/Argentina/Buenos_Aires", "Etc/GMT+5", "Asia/Calcutta"]) {
      expect(WeatherPlaceSchema.safeParse({ ...place, timeZone }).success).toBe(true);
    }
  });

  it("limits a list to ten places", () => {
    const parsed = WeatherPlaceSchema.parse(place);
    expect(WeatherPlacesSchema.safeParse(Array.from({ length: MAX_PLACES }, () => parsed)).success).toBe(
      true,
    );
    expect(WeatherPlacesSchema.safeParse(Array.from({ length: MAX_PLACES + 1 }, () => parsed)).success).toBe(
      false,
    );
  });
});

describe("GeocodingResponseSchema", () => {
  it("treats an absent results key as an empty list", () => {
    expect(GeocodingResponseSchema.parse({ generationtime_ms: 0.2 }).results).toEqual([]);
  });

  it("rejects a body that is not an object or has a non-list results key", () => {
    for (const value of [null, 5, "x", [], { results: "x" }, { results: {} }]) {
      expect(GeocodingResponseSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("buildWeatherPlaces", () => {
  it("maps a result to a place, joining region and country", () => {
    expect(places(rawResult())).toEqual([
      {
        name: "Berlin",
        detail: "State of Berlin, Germany",
        latitude: 52.52437,
        longitude: 13.41053,
        timeZone: "Europe/Berlin",
      },
    ]);
  });

  it("copes with a missing region or country", () => {
    expect(places(rawResult({ admin1: undefined }))[0]?.detail).toBe("Germany");
    expect(places(rawResult({ country: undefined }))[0]?.detail).toBe("State of Berlin");
    expect(places(rawResult({ admin1: null, country: 5 }))[0]?.detail).toBe("");
    expect(places(rawResult({ admin1: "  ", country: " Germany " }))[0]?.detail).toBe("Germany");
  });

  it("trims and shortens names and details to their limits", () => {
    const [place] = places(
      rawResult({ name: `  ${"n".repeat(60)}  `, admin1: "r".repeat(70), country: "c".repeat(70) }),
    );
    expect(place?.name).toBe("n".repeat(40));
    expect(place?.detail).toHaveLength(80);
  });

  it("drops results without a usable name, coordinates or time zone and keeps the others", () => {
    const found = places(
      rawResult({ name: "" }),
      rawResult({ name: "   " }),
      rawResult({ name: 5 }),
      rawResult({ latitude: 95 }),
      rawResult({ longitude: "8" }),
      rawResult({ timezone: undefined }),
      rawResult({ timezone: "Mars/Olympus" }),
      null,
      "text",
      rawResult({ name: "Keeper" }),
    );
    expect(found.map((place) => place.name)).toEqual(["Keeper"]);
  });

  it("returns at most ten places", () => {
    const many = Array.from({ length: 25 }, (_, index) => rawResult({ name: `Place ${index}` }));
    const found = places(...many);
    expect(found).toHaveLength(MAX_PLACES);
    expect(found[9]?.name).toBe("Place 9");
  });

  it("returns an empty list for no results", () => {
    expect(places()).toEqual([]);
  });
});

describe("OpenMeteoResponseSchema", () => {
  it("accepts a real-shaped answer", () => {
    const response = parse();
    expect(response.current.temperature_2m).toBe(5.6);
    expect(response.hourly?.time).toHaveLength(3);
  });

  it.each([
    ["current", (body: Record<string, unknown>) => delete body["current"]],
    ["offset", (body: Record<string, unknown>) => delete body["utc_offset_seconds"]],
    ["fractional offset", (body: Record<string, unknown>) => (body["utc_offset_seconds"] = 1.5)],
    ["huge offset", (body: Record<string, unknown>) => (body["utc_offset_seconds"] = 90_000)],
    [
      "code not integer",
      (body: Record<string, unknown>) => ((body["current"] as Record<string, unknown>)["weather_code"] = 1.5),
    ],
    [
      "is_day 2",
      (body: Record<string, unknown>) => ((body["current"] as Record<string, unknown>)["is_day"] = 2),
    ],
    [
      "no temperature",
      (body: Record<string, unknown>) =>
        delete (body["current"] as Record<string, unknown>)["temperature_2m"],
    ],
    [
      "bad current time",
      (body: Record<string, unknown>) => ((body["current"] as Record<string, unknown>)["time"] = "soon"),
    ],
  ])("rejects a response with a broken required part: %s", (_name, mutate) => {
    const body = rawBody();
    mutate(body);
    expect(OpenMeteoResponseSchema.safeParse(body).success).toBe(false);
  });

  it("rejects non-objects", () => {
    for (const value of [null, 5, "x", [], undefined]) {
      expect(OpenMeteoResponseSchema.safeParse(value).success).toBe(false);
    }
  });

  it("accepts null in the nullable current values", () => {
    const body = rawBody();
    Object.assign(body["current"] as object, { apparent_temperature: null, wind_gusts_10m: null });
    const response = parse(body);
    expect(response.current.apparent_temperature).toBeNull();
    expect(response.current.wind_gusts_10m).toBeNull();
  });

  it("turns a missing or malformed optional block into null without touching the others", () => {
    const body = rawBody();
    delete body["minutely_15"];
    body["hourly"] = { time: "not an array" };
    body["daily"] = null;
    const response = parse(body);
    expect(response.minutely_15).toBeNull();
    expect(response.hourly).toBeNull();
    expect(response.daily).toBeNull();
    expect(response.current.temperature_2m).toBe(5.6);
  });

  it("drops a block with an unusable time stamp or value", () => {
    const body = rawBody();
    (body["hourly"] as Record<string, unknown>)["time"] = ["2026-12-06 10:00"];
    (body["minutely_15"] as Record<string, unknown>)["precipitation"] = ["wet"];
    const response = parse(body);
    expect(response.hourly).toBeNull();
    expect(response.minutely_15).toBeNull();
  });

  it("keeps the daily block when only a sunrise entry is garbage", () => {
    const body = rawBody();
    (body["daily"] as Record<string, unknown>)["sunrise"] = ["garbage", null];
    expect(parse(body).daily?.sunrise).toEqual([null, null]);
  });
});

describe("buildForecastCard", () => {
  it("builds a card that satisfies its own schema", () => {
    const card = buildForecastCard(parse(), false, "Berlin");
    expect(ForecastCardSchema.safeParse(card).success).toBe(true);
    expect(WeatherCardSchema.safeParse(card).success).toBe(true);
    expect(card.kind).toBe("forecast");
    expect(card.stale).toBe(false);
    expect(card.label).toBe("Berlin");
    expect(card.utcOffsetSeconds).toBe(3600);
  });

  it("rounds the current values to whole numbers", () => {
    const { current } = buildForecastCard(parse(), false, "x");
    expect(current).toMatchObject({ tempC: 6, feelsC: 2, code: 3, isDay: true, gustKmh: 46 });
  });

  it("reads today's sunrise and sunset as wall time", () => {
    const { current } = buildForecastCard(parse(), false, "x");
    expect(current.sunriseMs).toBe(Date.UTC(2026, 11, 6, 8, 3));
    expect(current.sunsetMs).toBe(Date.UTC(2026, 11, 6, 15, 55));
  });

  it("keeps null for unknown optional current values and a night flag", () => {
    const body = rawBody();
    Object.assign(body["current"] as object, { apparent_temperature: null, wind_gusts_10m: null, is_day: 0 });
    const { current } = buildForecastCard(parse(body), true, "x");
    expect(current).toMatchObject({ feelsC: null, gustKmh: null, isDay: false });
  });

  it("builds the hourly, minutely and daily lists", () => {
    const card = buildForecastCard(parse(), false, "x");
    expect(card.hourly).toEqual([
      { wallMs: Date.UTC(2026, 11, 6, 10), tempC: 5, code: 3, isDay: true, probPct: 10 },
      { wallMs: Date.UTC(2026, 11, 6, 11), tempC: 7, code: 61, isDay: true, probPct: 60 },
      { wallMs: Date.UTC(2026, 11, 6, 12), tempC: 7, code: 80, isDay: false, probPct: null },
    ]);
    expect(card.minutely).toEqual([
      { wallMs: Date.UTC(2026, 11, 6, 10, 30), mm: 0 },
      { wallMs: Date.UTC(2026, 11, 6, 10, 45), mm: 0.35 },
      { wallMs: Date.UTC(2026, 11, 6, 11, 0), mm: 1.5 },
    ]);
    expect(card.daily).toEqual([
      { wallMs: Date.UTC(2026, 11, 6), code: 3, minC: 3, maxC: 7, probPct: 20 },
      { wallMs: Date.UTC(2026, 11, 7), code: 71, minC: 0, maxC: 10, probPct: 100 },
    ]);
  });

  it("never produces -0 or a probability outside 0..100", () => {
    const body = rawBody();
    Object.assign(body["daily"] as object, {
      temperature_2m_min: [-0.4, -0.4],
      precipitation_probability_max: [-5, 140],
    });
    const card = buildForecastCard(parse(body), false, "x");
    expect(Object.is(card.daily[0]?.minC, 0)).toBe(true);
    expect(card.daily.map((day) => day.probPct)).toEqual([0, 100]);
  });

  it("clamps negative precipitation and gusts", () => {
    const body = rawBody();
    (body["minutely_15"] as Record<string, unknown>)["precipitation"] = [-1, 0, 0];
    (body["current"] as Record<string, unknown>)["wind_gusts_10m"] = -3;
    const card = buildForecastCard(parse(body), false, "x");
    expect(card.minutely[0]?.mm).toBe(0);
    expect(card.current.gustKmh).toBe(0);
  });

  it("drops entries with gaps, impossible dates or missing partners and pairs the rest by index", () => {
    const body = rawBody();
    body["hourly"] = {
      time: [
        "2026-12-06T10:00",
        "2026-12-06T24:00",
        "2026-12-06T11:00",
        "2026-02-31T11:00",
        "2026-12-06T12:00",
        "2026-12-06T13:00",
      ],
      temperature_2m: [1, 2, null, 4, 5],
      weather_code: [0, 0, 0, 0, null, 0],
      precipitation_probability: [],
      is_day: [1],
    };
    body["minutely_15"] = {
      time: ["2026-12-06T10:30", "2026-13-06T10:45", "2026-12-06T11:00", "2026-12-06T11:15"],
      precipitation: [0.1, 0.2, null],
    };
    body["daily"] = {
      time: ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-00-10"],
      temperature_2m_max: [1, 2, null, 4, 5],
      temperature_2m_min: [0, 1, 2, null],
      weather_code: [1, 2, 3, 4, 5],
      precipitation_probability_max: [],
      sunrise: [null],
      sunset: [],
    };
    const card = buildForecastCard(parse(body), false, "x");
    expect(card.hourly.map((entry) => [entry.tempC, entry.isDay, entry.probPct])).toEqual([[1, true, null]]);
    expect(card.minutely).toEqual([{ wallMs: Date.UTC(2026, 11, 6, 10, 30), mm: 0.1 }]);
    expect(card.daily.map((day) => [day.wallMs, day.minC, day.maxC, day.probPct])).toEqual([
      [Date.UTC(2026, 11, 5), 0, 1, null],
      [Date.UTC(2026, 11, 6), 1, 2, null],
    ]);
    expect(card.current.sunriseMs).toBeNull();
    expect(card.current.sunsetMs).toBeNull();
  });

  it("has no sunrise when the daily block lacks today, and empty lists without optional blocks", () => {
    const body = rawBody();
    (body["daily"] as Record<string, unknown>)["time"] = ["2026-12-07", "2026-12-08"];
    expect(buildForecastCard(parse(body), false, "x").current.sunriseMs).toBeNull();

    const bare = rawBody();
    bare["hourly"] = null;
    bare["minutely_15"] = null;
    bare["daily"] = null;
    const card = buildForecastCard(parse(bare), false, "x");
    expect([card.hourly, card.minutely, card.daily]).toEqual([[], [], []]);
    expect(card.current.sunsetMs).toBeNull();
  });

  it("keeps the card bounded and the label within its limit", () => {
    const times = Array.from(
      { length: 100 },
      (_, i) => `2026-12-${String((i % 28) + 1).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00`,
    );
    const body = rawBody();
    body["hourly"] = {
      time: times,
      temperature_2m: times.map(() => 1),
      weather_code: times.map(() => 1),
      precipitation_probability: [],
      is_day: [],
    };
    body["minutely_15"] = { time: times, precipitation: times.map(() => 0) };
    const dates = Array.from({ length: 30 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    body["daily"] = {
      time: dates,
      temperature_2m_max: dates.map(() => 1),
      temperature_2m_min: dates.map(() => 0),
      weather_code: dates.map(() => 1),
      precipitation_probability_max: [],
      sunrise: [],
      sunset: [],
    };
    const card: ForecastCard = buildForecastCard(parse(body), false, "L".repeat(100));
    expect(card.hourly).toHaveLength(24);
    expect(card.minutely).toHaveLength(16);
    expect(card.daily).toHaveLength(7);
    expect(card.label).toHaveLength(40);
    expect(ForecastCardSchema.safeParse(card).success).toBe(true);
  });
});

describe("messageCard", () => {
  it("is valid as a weather card", () => {
    const card = messageCard("offline", "t", "d");
    expect(WeatherCardSchema.parse(card)).toEqual(card);
    expect(WeatherCardSchema.safeParse({ kind: "other" }).success).toBe(false);
  });
});

describe("survivors of the mutation run: time zone, schemas and card limits", () => {
  const place = {
    name: "Berlin",
    detail: "Germany",
    latitude: 52.52,
    longitude: 13.41,
    timeZone: "Europe/Berlin",
  };

  it("rejects a time zone the runtime knows but whose characters are outside the allowed set", () => {
    // "+01:00" is an offset zone that Intl accepts; only the character check (no colon) keeps it out.
    expect(WeatherPlaceSchema.safeParse({ ...place, timeZone: "+01:00" }).success).toBe(false);
    expect(WeatherPlaceSchema.safeParse({ ...place, timeZone: "x/+01:00" }).success).toBe(false);
  });

  it("trims the detail before checking its length", () => {
    expect(WeatherPlaceSchema.parse({ ...place, detail: "  Germany  " }).detail).toBe("Germany");
    expect(WeatherPlaceSchema.safeParse({ ...place, detail: `${"d".repeat(80)}  ` }).success).toBe(true);
  });

  it("keeps the content of a parsed forecast card", () => {
    const card = buildForecastCard(parse(), false, "Berlin");
    expect(ForecastCardSchema.parse(card)).toEqual(card);
    expect(WeatherCardSchema.parse(card)).toEqual(card);
  });

  it("limits the lists of a card to 24, 16 and 7 entries and refuses negative precipitation", () => {
    const card = buildForecastCard(parse(), false, "x");
    const hourly = card.hourly[0];
    const minutely = card.minutely[0];
    const daily = card.daily[0];
    if (hourly === undefined || minutely === undefined || daily === undefined) throw new Error("fixture");
    const withLists = (hours: number, minutes: number, days: number): unknown => ({
      ...card,
      hourly: Array.from({ length: hours }, () => hourly),
      minutely: Array.from({ length: minutes }, () => minutely),
      daily: Array.from({ length: days }, () => daily),
    });
    expect(ForecastCardSchema.safeParse(withLists(24, 16, 7)).success).toBe(true);
    expect(ForecastCardSchema.safeParse(withLists(25, 16, 7)).success).toBe(false);
    expect(ForecastCardSchema.safeParse(withLists(24, 17, 7)).success).toBe(false);
    expect(ForecastCardSchema.safeParse(withLists(24, 16, 8)).success).toBe(false);
    expect(
      ForecastCardSchema.safeParse({ ...card, minutely: [{ wallMs: minutely.wallMs, mm: -0.1 }] }).success,
    ).toBe(false);
  });

  it("requires the whole time text in the response, at both ends", () => {
    for (const time of [
      "x2026-12-06T10:15",
      "12026-12-06T10:15",
      "2026-12-06T10:15Z",
      "2026-12-06T10:15:00",
      "2026-12-06T10:15 ",
    ]) {
      const body = rawBody();
      (body["current"] as Record<string, unknown>)["time"] = time;
      expect(OpenMeteoResponseSchema.safeParse(body).success).toBe(false);
    }
    for (const time of ["2026-12-06", "2026-12-06T10:15"]) {
      const body = rawBody();
      (body["current"] as Record<string, unknown>)["time"] = time;
      expect(OpenMeteoResponseSchema.safeParse(body).success).toBe(true);
    }
  });

  it("drops a daily entry with an impossible date or a missing weather code even when the rest is complete", () => {
    const body = rawBody();
    body["daily"] = {
      time: ["2026-12-05", "2026-02-31", "2026-12-07", "2026-12-08"],
      temperature_2m_max: [1, 2, 3, 4],
      temperature_2m_min: [0, 1, 2, 3],
      weather_code: [1, 2, null, 4],
      precipitation_probability_max: [10, 20, 30, 40],
      sunrise: [],
      sunset: [],
    };
    const card = buildForecastCard(parse(body), false, "x");
    expect(card.daily.map((day) => day.wallMs)).toEqual([Date.UTC(2026, 11, 5), Date.UTC(2026, 11, 8)]);
  });
});
