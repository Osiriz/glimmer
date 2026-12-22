import { describe, expect, it } from "vitest";
import { unreadBody } from "../../../testUtils";
import sample from "../fixtures/lhm-data.json";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { LhmApi, LhmApiError, basicAuthHeader } from "./api";

const ORIGIN = "http://localhost:8085";
const LOGIN = "admin:s3cr3t-pässword";
const MAX = 4 * 1024 * 1024;

interface ResOptions {
  /** Raw body text instead of the JSON of `body`. */
  raw?: string;
  headers?: Record<string, string>;
  readError?: Error;
}

// A fake response. The body is served through arrayBuffer() only (json() must never be used).
function res(status: number, body?: unknown, options: ResOptions = {}): FetchResponse {
  const headers = options.headers ?? {};
  const bytes = new TextEncoder().encode(options.raw ?? JSON.stringify(body)).buffer as ArrayBuffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => (options.readError ? Promise.reject(options.readError) : Promise.resolve(bytes)),
  };
}

function setup(handler: () => FetchResponse | Error, login: string | null = null, signal?: AbortSignal) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { api: new LhmApi(fetchFn, ORIGIN, login, signal ?? new AbortController().signal), requests };
}

async function failureOf(promise: Promise<unknown>): Promise<LhmApiError> {
  try {
    await promise;
  } catch (error) {
    return error as LhmApiError;
  }
  throw new Error("expected a failure");
}

describe("basicAuthHeader", () => {
  it("encodes the UTF-8 bytes of user:password", () => {
    expect(basicAuthHeader("admin:pw")).toBe(`Basic ${btoa("admin:pw")}`);
    expect(basicAuthHeader("ä:ö")).toBe(`Basic ${Buffer.from("ä:ö", "utf8").toString("base64")}`);
  });
});

describe("LhmApi.read", () => {
  it("releases the body of a refused answer, and never cancels one it reads", async () => {
    for (const status of [199, 300, 401, 500]) {
      const refused = unreadBody(res(status, {}));
      await expect(setup(() => refused.response).api.read()).rejects.toThrow();
      expect(refused.released(), String(status)).toBe(1);
    }
    const read = unreadBody(res(200, {}));
    await setup(() => read.response)
      .api.read()
      .catch(() => undefined);
    expect(read.released()).toBe(0);
  });

  it("GETs data.json once, refuses redirects and returns the flattened tree", async () => {
    const { api, requests } = setup(() => res(200, sample));
    const tree = await api.read();
    expect(tree.hardware.some((hw) => hw.id === "/amdcpu/0")).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(`${ORIGIN}/data.json`);
    expect(requests[0]?.init).toMatchObject({ method: "GET", redirect: "error" });
    expect(requests[0]?.init.headers?.["Authorization"]).toBeUndefined();
    expect(requests[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends the login as a Basic Auth header", async () => {
    const { api, requests } = setup(() => res(200, sample), LOGIN);
    await api.read();
    expect(requests[0]?.init.headers?.["Authorization"]).toBe(basicAuthHeader(LOGIN));
  });

  it("reports a refused login as auth", async () => {
    for (const status of [401, 403]) {
      const error = await failureOf(setup(() => res(status, "denied"), LOGIN).api.read());
      expect(error).toBeInstanceOf(LhmApiError);
      expect(error).toMatchObject({ kind: "auth", status });
    }
  });

  it("reports other HTTP errors as server", async () => {
    for (const status of [404, 500, 503, 302]) {
      expect(await failureOf(setup(() => res(status, {})).api.read())).toMatchObject({
        kind: "server",
        status,
      });
    }
  });

  it("reports a missing answer (not running, wrong host, timeout, redirect) as network", async () => {
    const error = await failureOf(setup(() => new TypeError("fetch failed")).api.read());
    expect(error).toMatchObject({ kind: "network", status: 0 });
    const reading = await failureOf(setup(() => res(200, {}, { readError: new Error("reset") })).api.read());
    expect(reading).toMatchObject({ kind: "network", status: 200 });
  });

  it("reports foreign, broken and oversized bodies as shape", async () => {
    const cases = [
      res(200, undefined, { raw: "<html>not LHM</html>" }),
      res(200, { some: "json" }),
      res(200, [1, 2]),
      res(200, {}, { headers: { "content-length": String(MAX + 1) } }),
      res(200, undefined, { raw: "x".repeat(MAX + 1) }),
    ];
    for (const response of cases) {
      expect(await failureOf(setup(() => response).api.read())).toMatchObject({ kind: "shape", status: 200 });
    }
  });

  it("never puts the login, URL or body into the error message", async () => {
    const error = await failureOf(setup(() => res(401, { echo: LOGIN }), LOGIN).api.read());
    expect(error.message).not.toContain("s3cr3t");
    expect(error.message).not.toContain("localhost");
    expect(error.message).not.toContain("admin");
  });

  it("passes the stop signal on", async () => {
    const stop = new AbortController();
    const { api, requests } = setup(() => res(200, sample), null, stop.signal);
    await api.read();
    stop.abort();
    expect(requests[0]?.init.signal.aborted).toBe(true);
  });
});

describe("LhmApiError", () => {
  it("is named, and names the kind and the HTTP status in its message", () => {
    const kinds = ["auth", "network", "server", "shape"] as const;
    const messages = kinds.map((kind) => new LhmApiError(kind, 0).message);
    expect(new Set(messages).size).toBe(kinds.length);
    for (const [index, kind] of kinds.entries()) {
      expect(/\(([^)]*)\)/.exec(messages[index] ?? "")?.[1]).toBe(kind);
    }
    expect(/\(([^)]*)\)/.exec(new LhmApiError("server", 503).message)?.[1]).toBe("server 503");
    expect(new LhmApiError("auth", 401).name).toBe("LhmApiError");
  });
});

describe("LhmApi.read: request and status limits", () => {
  it("asks for JSON and names the app, and sends nothing else without a login", async () => {
    const { api, requests } = setup(() => res(200, sample));
    await api.read();
    const headers = requests[0]?.init.headers ?? {};
    expect(headers["Accept"]).toBe("application/json");
    expect(headers["User-Agent"]).toBeTruthy();
    expect(Object.keys(headers).toSorted()).toEqual(["Accept", "User-Agent"]);
  });

  it("accepts the success range 200 to 299 and refuses every status outside of it as server", async () => {
    for (const status of [200, 299]) {
      expect((await setup(() => res(status, sample)).api.read()).hardware.length).toBeGreaterThan(0);
    }
    for (const status of [199, 300]) {
      expect(await failureOf(setup(() => res(status, sample)).api.read())).toMatchObject({
        kind: "server",
        status,
      });
    }
  });
});
