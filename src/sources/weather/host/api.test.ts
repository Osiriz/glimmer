import { describe, expect, it, vi } from "vitest";
import type { WeatherLocation } from "../model";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { unreadBody } from "../../../testUtils";
import { findPlaces, searchPlaces, WeatherApi, WeatherApiError } from "./api";

const LOCATION: WeatherLocation = {
  latitude: 52.516275,
  longitude: 13.377704,
  timeZone: "Europe/Berlin",
  name: "Berlin",
};
const BODY = {
  utc_offset_seconds: 3600,
  current: {
    time: "2026-12-06T10:15",
    temperature_2m: 5.6,
    apparent_temperature: 2.4,
    weather_code: 3,
    is_day: 1,
    wind_gusts_10m: 12,
  },
};

// Build a fake response; `body === undefined` simulates a non-JSON body.
function res(status: number, body?: unknown): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      Promise.resolve(
        new TextEncoder().encode(body === undefined ? "not json" : JSON.stringify(body)).buffer,
      ),
  };
}

function setup(
  handler: () => FetchResponse | Error,
  signal = new AbortController().signal,
  location = LOCATION,
) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { api: new WeatherApi(fetchFn, location, signal), requests };
}

async function failureOf(promise: Promise<unknown>): Promise<WeatherApiError> {
  try {
    await promise;
  } catch (error) {
    return error as WeatherApiError;
  }
  throw new Error("expected a failure");
}

describe("WeatherApi.forecast", () => {
  it("returns the parsed body", async () => {
    const { api } = setup(() => res(200, BODY));
    const forecast = await api.forecast();
    expect(forecast.current.temperature_2m).toBe(5.6);
  });

  it("asks the fixed Open-Meteo host with the documented parameters", async () => {
    const { api, requests } = setup(() => res(200, BODY));
    await api.forecast();
    expect(requests).toHaveLength(1);
    const url = new URL(requests[0]!.url);
    expect(url.protocol).toBe("https:");
    expect(url.host).toBe("api.open-meteo.com");
    expect(url.pathname).toBe("/v1/forecast");
    expect(url.username).toBe("");
    const params = url.searchParams;
    expect(params.get("current")).toBe(
      "temperature_2m,apparent_temperature,weather_code,is_day,wind_gusts_10m",
    );
    expect(params.get("minutely_15")).toBe("precipitation");
    expect(params.get("hourly")).toBe("temperature_2m,weather_code,precipitation_probability,is_day");
    expect(params.get("daily")).toBe(
      "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,sunrise,sunset",
    );
    expect(params.get("timezone")).toBe("Europe/Berlin");
    expect(params.get("forecast_days")).toBe("7");
    expect(params.get("forecast_minutely_15")).toBe("12");
    expect(params.get("forecast_hours")).toBe("24");
    expect([...params.keys()].toSorted()).toEqual(
      [
        "current",
        "daily",
        "forecast_days",
        "forecast_hours",
        "forecast_minutely_15",
        "hourly",
        "latitude",
        "longitude",
        "minutely_15",
        "timezone",
      ].toSorted(),
    );
  });

  it("sends the coordinates rounded to two decimals", async () => {
    const { api, requests } = setup(() => res(200, BODY));
    await api.forecast();
    const params = new URL(requests[0]!.url).searchParams;
    expect(params.get("latitude")).toBe("52.52");
    expect(params.get("longitude")).toBe("13.38");
    expect(requests[0]!.url).not.toContain("52.516");
    expect(requests[0]!.url).not.toContain("377704");
  });

  it("rounds negative and tiny coordinates without a stray minus sign", async () => {
    const place = { ...LOCATION, latitude: -33.8688, longitude: -0.001 };
    const { api, requests } = setup(() => res(200, BODY), undefined, place);
    await api.forecast();
    const params = new URL(requests[0]!.url).searchParams;
    expect(params.get("latitude")).toBe("-33.87");
    expect(params.get("longitude")).toBe("0");
  });

  it("keeps the time zone encoded in the query", async () => {
    const place = { ...LOCATION, timeZone: "America/Argentina/Buenos_Aires" };
    const { api, requests } = setup(() => res(200, BODY), undefined, place);
    await api.forecast();
    expect(requests[0]!.url).toContain("timezone=America%2FArgentina%2FBuenos_Aires");
    expect(new URL(requests[0]!.url).searchParams.get("timezone")).toBe("America/Argentina/Buenos_Aires");
  });

  it("cannot be redirected to another host or parameter by a hostile zone text", async () => {
    const place = { ...LOCATION, timeZone: "x&latitude=1#@evil.example/" };
    const { api, requests } = setup(() => res(200, BODY), undefined, place);
    await api.forecast();
    const url = new URL(requests[0]!.url);
    expect(url.host).toBe("api.open-meteo.com");
    expect(url.searchParams.getAll("latitude")).toEqual(["52.52"]);
    expect(url.hash).toBe("");
  });

  it("identifies the app and asks for JSON, without credentials", async () => {
    const { api, requests } = setup(() => res(200, BODY));
    await api.forecast();
    expect(requests[0]!.init.headers).toEqual({
      "User-Agent": "Glimmer",
      Accept: "application/json",
    });
    expect(requests[0]!.init.signal.aborted).toBe(false);
  });

  it("passes the outer abort on to the request", async () => {
    const controller = new AbortController();
    const { api, requests } = setup(() => res(200, BODY), controller.signal);
    await api.forecast();
    controller.abort();
    expect(requests[0]!.init.signal.aborted).toBe(true);
  });

  it.each([
    [429, "rate"],
    [400, "request"],
    [404, "request"],
    [499, "request"],
    [500, "server"],
    [503, "server"],
    [302, "server"],
    [199, "server"],
    [300, "server"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const { api } = setup(() => res(status, { error: "x" }));
    const error = await failureOf(api.forecast());
    expect(error).toBeInstanceOf(WeatherApiError);
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it("releases the unread body of an error answer", async () => {
    let cancelled = 0;
    const answer: FetchResponse = {
      ...res(503),
      body: {
        getReader: () => ({
          read: () => Promise.resolve({ done: true }),
          cancel: () => {
            cancelled++;
            return Promise.resolve();
          },
        }),
      },
    };
    const { api } = setup(() => answer);
    expect((await failureOf(api.forecast())).kind).toBe("server");
    expect(cancelled).toBe(1);
  });

  it("reports a network failure without a status", async () => {
    const { api } = setup(() => new Error("ECONNRESET"));
    const error = await failureOf(api.forecast());
    expect(error.kind).toBe("network");
    expect(error.status).toBe(0);
  });

  it("reports a body that is not JSON as a shape error", async () => {
    const error = await failureOf(setup(() => res(200)).api.forecast());
    expect(error.kind).toBe("shape");
    expect(error.status).toBe(200);
  });

  it("reports an unexpected structure as a shape error", async () => {
    for (const body of [{ hello: "world" }, null, [], "text", { ...BODY, current: null }]) {
      expect((await failureOf(setup(() => res(200, body)).api.forecast())).kind).toBe("shape");
    }
  });

  it("treats an oversized body as a shape problem", async () => {
    const response: FetchResponse = { ...res(200), headers: { get: () => String(10 * 1024 * 1024) } };
    expect((await failureOf(setup(() => response).api.forecast())).kind).toBe("shape");
  });

  it("reports a failure while reading the body (timeout/abort/drop) as network, not shape", async () => {
    for (const error of [
      new DOMException("timed out", "TimeoutError"),
      new DOMException("aborted", "AbortError"),
      new TypeError("terminated"),
    ]) {
      const response: FetchResponse = { ...res(200), arrayBuffer: () => Promise.reject(error) };
      const failure = await failureOf(setup(() => response).api.forecast());
      expect(failure.kind).toBe("network");
    }
  });

  it("never leaks coordinates or the URL in an error", async () => {
    const { api } = setup(() => res(500, { error: "52.52" }));
    const error = await failureOf(api.forecast());
    expect(error.message).not.toMatch(/52|13\.|open-meteo|http/i);
    expect(error.message).toContain("server");
    expect(error.message).toContain("500");
    const network = new WeatherApiError("network", 0).message;
    expect(network).toContain("network");
    expect(network).not.toContain("0");
  });

  it("names the failure classes distinguishably", () => {
    const kinds = ["rate", "network", "server", "shape", "request"] as const;
    const messages = kinds.map((kind) => new WeatherApiError(kind, 0).message);
    expect(new Set(messages).size).toBe(kinds.length);
  });
});

const RESULT = {
  id: 2950159,
  name: "Berlin",
  latitude: 52.52437,
  longitude: 13.41053,
  timezone: "Europe/Berlin",
  country: "Germany",
  admin1: "State of Berlin",
};

const answered = (response: FetchResponse | Error): FetchLike =>
  vi.fn(() => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response)));

describe("findPlaces", () => {
  it("answers with the places", async () => {
    const onFailure = vi.fn();
    const answer = await findPlaces(answered(res(200, { results: [RESULT] })), "Berlin", onFailure);
    expect(answer).toMatchObject({ ok: true, places: [{ name: "Berlin" }] });
    expect(onFailure).not.toHaveBeenCalled();
  });

  it.each([
    [new Error("offline Berlin"), "unreachable", "network Error"],
    [res(429), "rate-limited", "rate 429"],
    [res(503), "error", "server 503"],
    [res(200, []), "error", "shape 200 at top (invalid_type)"],
  ])(
    "answers with a reason code and reports the cause without the term (%#)",
    async (response, reason, report) => {
      const onFailure = vi.fn();
      expect(await findPlaces(answered(response), "Berlin", onFailure)).toEqual({ ok: false, reason });
      expect(onFailure.mock.calls).toEqual([[report]]);
    },
  );

  it("reports a bug as internal", async () => {
    const onFailure = vi.fn();
    const broken = {
      get status(): number {
        throw new TypeError("Berlin");
      },
    } as unknown as FetchResponse;
    expect(await findPlaces(answered(broken), "Berlin", onFailure)).toEqual({ ok: false, reason: "error" });
    expect(onFailure.mock.calls).toEqual([["internal TypeError"]]);
  });
});

describe("searchPlaces", () => {
  // The search term the tests must never find in an error.
  const TERM = "Berlin";

  function searchSetup(handler: () => FetchResponse | Error) {
    const requests: { url: string; init: FetchInit }[] = [];
    const fetchFn: FetchLike = (url, init) => {
      requests.push({ url, init });
      const result = handler();
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    };
    return { run: (query = TERM) => searchPlaces(fetchFn, query), requests };
  }

  it("returns the places of the answer", async () => {
    const { run } = searchSetup(() => res(200, { results: [RESULT], generationtime_ms: 0.2 }));
    expect(await run()).toEqual([
      {
        name: "Berlin",
        detail: "State of Berlin, Germany",
        latitude: 52.52437,
        longitude: 13.41053,
        timeZone: "Europe/Berlin",
      },
    ]);
  });

  it("returns an empty list when the results key is absent", async () => {
    const { run } = searchSetup(() => res(200, { generationtime_ms: 0.19 }));
    expect(await run("Nowhereville")).toEqual([]);
  });

  it("asks the fixed geocoding host with the documented parameters", async () => {
    const { run, requests } = searchSetup(() => res(200, { results: [] }));
    await run("São Paulo & more=1");
    expect(requests).toHaveLength(1);
    const url = new URL(requests[0]!.url);
    expect(url.protocol).toBe("https:");
    expect(url.host).toBe("geocoding-api.open-meteo.com");
    expect(url.pathname).toBe("/v1/search");
    expect(url.username).toBe("");
    expect(url.hash).toBe("");
    const params = url.searchParams;
    expect(params.get("name")).toBe("São Paulo & more=1");
    expect(params.get("count")).toBe("10");
    expect(params.get("language")).toBe("en");
    expect(params.get("format")).toBe("json");
    expect([...params.keys()].toSorted()).toEqual(["count", "format", "language", "name"]);
  });

  it("identifies the app, asks for JSON and bounds the request in time", async () => {
    const { run, requests } = searchSetup(() => res(200, { results: [] }));
    await run();
    expect(requests[0]!.init.headers).toEqual({
      "User-Agent": "Glimmer",
      Accept: "application/json",
    });
    expect(requests[0]!.init.signal.aborted).toBe(false);
  });

  it.each([
    [429, "rate"],
    [400, "request"],
    [404, "request"],
    [500, "server"],
    [503, "server"],
    [302, "server"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const error = await failureOf(searchSetup(() => res(status, { error: true, reason: TERM })).run());
    expect(error).toBeInstanceOf(WeatherApiError);
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it("reports a network failure, a non-JSON body and an unexpected structure", async () => {
    const network = await failureOf(searchSetup(() => new Error(`ECONNRESET ${TERM}`)).run());
    expect([network.kind, network.status]).toEqual(["network", 0]);
    expect((await failureOf(searchSetup(() => res(200)).run())).kind).toBe("shape");
    for (const body of [null, [], "text", { results: "x" }]) {
      expect((await failureOf(searchSetup(() => res(200, body)).run())).kind).toBe("shape");
    }
  });

  it("never leaks the search term or the URL in an error", async () => {
    for (const handler of [
      () => res(400, { error: true, reason: TERM }),
      () => res(500, TERM),
      () => new Error(TERM),
      () => res(200, { results: TERM }),
    ]) {
      const error = await failureOf(searchSetup(handler).run());
      expect(error.message).not.toMatch(new RegExp(`${TERM}|open-meteo|http|geocoding`, "i"));
    }
  });
});

describe("survivors of the mutation run", () => {
  it("names the error class and echoes the kind alone when there is no status", () => {
    const error = new WeatherApiError("network", 0);
    expect(error.name).toBe("WeatherApiError");
    expect(error.message).toContain("(network)");
    expect(new WeatherApiError("server", 502).message).toContain("(server 502)");
  });

  it("refuses redirects, so a forecast request cannot be sent elsewhere", async () => {
    const { api, requests } = setup(() => res(200, BODY));
    await api.forecast();
    expect(requests.length).toBe(1);
    expect(requests[0]!.init.redirect).toBe("error");
  });
});

describe("WeatherApi status limits", () => {
  it.each([199, 300])("fails on HTTP %i as a server error and releases the body", async (status) => {
    const answer = unreadBody(res(status, BODY));
    const { api } = setup(() => answer.response);
    expect((await failureOf(api.forecast())).kind).toBe("server");
    expect(answer.released()).toBe(1);
  });

  it("does not throw away the body of a good answer", async () => {
    let cancelled = 0;
    const chunks = [new TextEncoder().encode(JSON.stringify(BODY))];
    const response: FetchResponse = {
      ...res(200),
      body: {
        getReader: () => ({
          read: () => {
            const value = chunks.shift();
            return Promise.resolve(value ? { done: false, value } : { done: true });
          },
          cancel: () => {
            cancelled++;
            return Promise.resolve();
          },
        }),
      },
    };
    const { api } = setup(() => response);
    expect((await api.forecast()).current.temperature_2m).toBe(5.6);
    expect(cancelled).toBe(0);
  });
});
