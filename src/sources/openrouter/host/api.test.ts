import { describe, expect, it } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { unreadBody } from "../../../testUtils";
import { OpenrouterApi, OpenrouterApiError } from "./api";

const KEY = `sk-or-v1-${"a1B2_-".repeat(10)}`;
// 2026-12-11 15:30 UTC: the day is the 11th, the month started on the 1st.
const NOW = Date.UTC(2026, 11, 11, 15, 30);

const DAILY = {
  data: {
    data: [
      {
        date__day: "2026-12-10T00:00:00Z",
        total_usage: 2.5,
        request_count: 10,
        tokens_prompt: 1000,
        tokens_completion: 200,
      },
      {
        date__day: "2026-12-11T00:00:00Z",
        total_usage: 1.25,
        request_count: 4,
        tokens_prompt: 500,
        tokens_completion: 100,
      },
    ],
  },
};
const MODELS = {
  data: { data: [{ model: "openai/gpt-4o", total_usage: 3.75, tokens_total: 1800 }] },
};
const CREDITS = { data: { total_credits: 50, total_usage: 12.5 } };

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

type Handler = (url: string, body: unknown) => FetchResponse | Error;

// Answers by what is asked: the daily query has no dimensions, the model query has some.
function standard(
  overrides: { daily?: FetchResponse; models?: FetchResponse; credits?: FetchResponse | Error } = {},
): Handler {
  return (url, body) => {
    if (url.endsWith("/credits")) return overrides.credits ?? res(200, CREDITS);
    const dimensions = (body as { dimensions?: string[] }).dimensions;
    return dimensions ? (overrides.models ?? res(200, MODELS)) : (overrides.daily ?? res(200, DAILY));
  };
}

function setup(handler: Handler, signal = new AbortController().signal) {
  const requests: { url: string; init: FetchInit; body: unknown }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : null;
    requests.push({ url, init, body });
    const result = handler(url, body);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { api: new OpenrouterApi(fetchFn, KEY, signal), requests };
}

async function failureOf(promise: Promise<unknown>): Promise<OpenrouterApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof OpenrouterApiError) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("OpenrouterApi.usage", () => {
  it("returns the checked rows and the balance", async () => {
    const { api } = setup(standard());
    const data = await api.usage(NOW);
    expect(data.todayMs).toBe(Date.UTC(2026, 11, 11));
    expect(data.daily).toEqual([
      { dayMs: Date.UTC(2026, 11, 10), cost: 2.5, requests: 10, tokensIn: 1000, tokensOut: 200 },
      { dayMs: Date.UTC(2026, 11, 11), cost: 1.25, requests: 4, tokensIn: 500, tokensOut: 100 },
    ]);
    expect(data.models).toEqual([{ model: "openai/gpt-4o", cost: 3.75, tokens: 1800 }]);
    expect(data.balance).toBe(37.5);
  });

  it("asks only the fixed host, with the key in the header and nowhere else", async () => {
    const { api, requests } = setup(standard());
    await api.usage(NOW);
    expect(requests.map((request) => request.url).toSorted()).toEqual([
      "https://openrouter.ai/api/v1/analytics/query",
      "https://openrouter.ai/api/v1/analytics/query",
      "https://openrouter.ai/api/v1/credits",
    ]);
    for (const request of requests) {
      expect(request.init.redirect).toBe("error");
      expect(request.init.headers?.Authorization).toBe(`Bearer ${KEY}`);
      expect(request.init.headers?.["User-Agent"]).toBe("Glimmer");
      expect(request.init.headers?.Accept).toBe("application/json");
      expect(request.url).not.toContain(KEY);
      expect(JSON.stringify(request.body)).not.toContain(KEY);
    }
  });

  it("posts the daily query from the start of the month through tomorrow's midnight", async () => {
    const { api, requests } = setup(standard());
    await api.usage(NOW);
    const daily = requests.find(
      (request) => request.body !== null && !("dimensions" in (request.body as object)),
    );
    expect(daily?.init.method).toBe("POST");
    expect(daily?.init.headers?.["Content-Type"]).toBe("application/json");
    expect(daily?.body).toEqual({
      metrics: ["total_usage", "request_count", "tokens_prompt", "tokens_completion"],
      granularity: "day",
      time_range: { start: "2026-12-01T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      limit: 100,
    });
  });

  it("reaches back to the start of the month when that is earlier than the last seven days", async () => {
    const { api, requests } = setup(standard());
    await api.usage(Date.UTC(2026, 11, 3, 8));
    const daily = requests.find(
      (request) => request.body !== null && !("dimensions" in (request.body as object)),
    );
    expect(daily?.body).toMatchObject({ time_range: { start: "2026-11-27T00:00:00Z" } });
  });

  it("posts the model query for the month, highest spend first", async () => {
    const { api, requests } = setup(standard());
    await api.usage(NOW);
    const models = requests.find(
      (request) => request.body !== null && "dimensions" in (request.body as object),
    );
    expect(models?.body).toEqual({
      metrics: ["total_usage", "tokens_total"],
      dimensions: ["model"],
      order_by: { field: "total_usage", direction: "desc" },
      time_range: { start: "2026-12-01T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      limit: 10,
    });
  });

  it("reads the balance with a GET", async () => {
    const { api, requests } = setup(standard());
    await api.usage(NOW);
    const credits = requests.find((request) => request.url.endsWith("/credits"));
    expect(credits?.init.method).toBeUndefined();
    expect(credits?.init.body).toBeUndefined();
    expect(credits?.init.headers?.["Content-Type"]).toBeUndefined();
  });

  it("passes the outer abort on to the requests", async () => {
    const controller = new AbortController();
    const { api, requests } = setup(standard(), controller.signal);
    await api.usage(NOW);
    expect(requests.every((request) => !request.init.signal.aborted)).toBe(true);
    controller.abort();
    expect(requests.every((request) => request.init.signal.aborted)).toBe(true);
  });

  it("accepts an empty month (a new account has no rows)", async () => {
    const empty = res(200, { data: { data: [] } });
    const { api } = setup(standard({ daily: empty, models: empty }));
    const data = await api.usage(NOW);
    expect(data.daily).toEqual([]);
    expect(data.models).toEqual([]);
  });

  it("skips single bad rows but fails when none of several fits", async () => {
    const mixed = res(200, { data: { data: [{ nonsense: true }, DAILY.data.data[1]] } });
    expect((await setup(standard({ daily: mixed })).api.usage(NOW)).daily).toHaveLength(1);
    const bad = res(200, { data: { data: [{ nonsense: true }] } });
    expect((await failureOf(setup(standard({ daily: bad })).api.usage(NOW))).kind).toBe("shape");
  });

  it.each([
    [401, "auth"],
    [403, "scope"],
    [429, "rate"],
    [500, "server"],
    [503, "server"],
    [404, "server"],
    [302, "server"],
  ])("maps HTTP %i of an analytics query to %s", async (status, kind) => {
    const { api } = setup(standard({ daily: res(status, { error: "x" }) }));
    const error = await failureOf(api.usage(NOW));
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it("reports a network failure without a status", async () => {
    const { api } = setup(() => new Error("ECONNRESET"));
    const error = await failureOf(api.usage(NOW));
    expect(error.kind).toBe("network");
    expect(error.status).toBe(0);
  });

  it("reports unexpected bodies as shape errors", async () => {
    expect((await failureOf(setup(standard({ models: res(200) })).api.usage(NOW))).kind).toBe("shape");
    expect((await failureOf(setup(standard({ models: res(200, { hello: 1 }) })).api.usage(NOW))).kind).toBe(
      "shape",
    );
  });

  it("treats an oversized body as a shape problem", async () => {
    const big: FetchResponse = { ...res(200, DAILY), headers: { get: () => String(10 * 1024 * 1024) } };
    expect((await failureOf(setup(standard({ daily: big })).api.usage(NOW))).kind).toBe("shape");
  });

  it("reports a failure while reading the body as network, not shape", async () => {
    for (const error of [
      new DOMException("timed out", "TimeoutError"),
      new DOMException("aborted", "AbortError"),
      new TypeError("terminated"),
    ]) {
      const broken: FetchResponse = { ...res(200), arrayBuffer: () => Promise.reject(error) };
      expect((await failureOf(setup(standard({ daily: broken })).api.usage(NOW))).kind).toBe("network");
    }
  });

  describe("the optional balance", () => {
    it.each([
      ["a refusal", res(403, { error: "x" })],
      ["a server error", res(500)],
      ["a network failure", new Error("down")],
      ["a body of the wrong shape", res(200, { data: { total_credits: "many" } })],
      ["a body that is not JSON", res(200)],
    ])("is null after %s, the rest still arrives", async (_name, credits) => {
      const data = await setup(standard({ credits })).api.usage(NOW);
      expect(data.balance).toBeNull();
      expect(data.daily).toHaveLength(2);
      expect(data.models).toHaveLength(1);
    });
  });

  it("never leaks the key in an error", async () => {
    const { api } = setup(standard({ daily: res(401, { error: KEY }) }));
    const error = await failureOf(api.usage(NOW));
    expect(error.message).not.toContain(KEY);
    expect(error.message).toContain("auth");
    expect(error.message).toContain("401");
    expect(new OpenrouterApiError("network", 0).message).not.toContain("0");
  });
});

describe("OpenrouterApi status boundaries", () => {
  it("releases the body of a refused answer, and never cancels one it reads", async () => {
    for (const status of [199, 300, 401, 500]) {
      const refused = unreadBody(res(status, DAILY));
      await failureOf(setup(standard({ daily: refused.response })).api.usage(NOW));
      expect(refused.released(), String(status)).toBe(1);
    }
    for (const status of [200, 299]) {
      const read = unreadBody(res(status, DAILY));
      await setup(standard({ daily: read.response }))
        .api.usage(NOW)
        .catch(() => undefined);
      expect(read.released(), String(status)).toBe(0);
    }
  });

  it.each([199, 300])("does not accept the answer of an HTTP %d, even with a good body", async (status) => {
    const { api } = setup(standard({ daily: res(status, DAILY) }));
    const error = await failureOf(api.usage(NOW));
    expect(error.kind).toBe("server");
    expect(error.status).toBe(status);
  });

  it.each([200, 204, 299])("accepts the answer of an HTTP %d", async (status) => {
    const { api } = setup(standard({ daily: res(status, DAILY) }));
    expect((await api.usage(NOW)).daily).toHaveLength(2);
  });

  it("does not take the balance of an answer that is not a success", async () => {
    const { api } = setup(standard({ credits: res(300, CREDITS) }));
    expect((await api.usage(NOW)).balance).toBeNull();
    const early = setup(standard({ credits: res(199, CREDITS) }));
    expect((await early.api.usage(NOW)).balance).toBeNull();
  });
});

describe("OpenrouterApiError", () => {
  it("is named, and says only the kind and the status", () => {
    const withStatus = new OpenrouterApiError("server", 503);
    const without = new OpenrouterApiError("network", 0);
    expect(withStatus.name).toBe("OpenrouterApiError");
    expect(without.name).toBe("OpenrouterApiError");
    expect(withStatus.message).toMatch(/\(server 503\)$/);
    expect(without.message).toMatch(/\(network\)$/);
  });
});

describe("OpenrouterApi.missing", () => {
  it("is empty for a complete answer", async () => {
    const { api } = setup(standard());
    await api.usage(NOW);
    expect(api.missing).toEqual([]);
  });

  it("names the balance and the rows that could not be used, without their content", async () => {
    const { api } = setup(
      standard({
        daily: res(200, { data: { data: [...DAILY.data.data, { date__day: 5 }] } }),
        credits: res(403, {}),
      }),
    );
    await api.usage(NOW);
    expect(api.missing).toEqual([
      { name: "balance", kind: "scope", report: "scope 403" },
      { name: "days", kind: "shape", report: "1 unreadable" },
    ]);
  });

  it("keeps the order of the names, whichever answer comes first", async () => {
    const slow = res(200, { data: { data: [...DAILY.data.data, { date__day: 5 }] } });
    const read = slow.arrayBuffer;
    slow.arrayBuffer = () => new Promise((resolve) => setImmediate(() => resolve(read())));
    const { api } = setup(
      standard({ daily: slow, models: res(200, { data: { data: [...MODELS.data.data, { model: 5 }] } }) }),
    );
    await api.usage(NOW);
    expect(api.missing.map((section) => section.name)).toEqual(["days", "models"]);
  });

  it("passes a bug on instead of leaving out the balance", async () => {
    const broken = res(200, CREDITS);
    Object.defineProperty(broken, "status", {
      get: () => {
        throw new TypeError("bug");
      },
    });
    const { api } = setup(standard({ credits: broken }));
    await expect(api.usage(NOW)).rejects.toThrow(TypeError);
  });
});

describe("why the balance is missing", () => {
  it("notes credits of the wrong shape as a shape problem", async () => {
    const credits = res(200, { data: { total_credits: "many" } });
    const { api } = setup(standard({ credits }));
    await api.usage(NOW);
    expect(api.missing).toMatchObject([{ name: "balance", kind: "shape" }]);
  });
});
