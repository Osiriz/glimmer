import { describe, expect, it } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { unreadBody } from "../../../testUtils";
import { HEARTBEAT_MAX_BYTES, PAGE_MAX_BYTES, UptimekumaApi, UptimekumaApiError } from "./api";

const ADDRESS = { origin: "http://192.0.2.1:3001", slug: "private-slug" };
const PAGE = { publicGroupList: [{ monitorList: [{ id: 1, name: "NAS" }] }] };
const BEATS = { heartbeatList: { 1: [] }, uptimeList: { "1_24": 1 } };

interface ResOptions {
  /** Raw body text instead of the JSON of `body`. */
  raw?: string;
  headers?: Record<string, string>;
  readError?: Error;
}

function res(status: number, body?: unknown, options: ResOptions = {}): FetchResponse {
  const headers = options.headers ?? {};
  const bytes = new TextEncoder().encode(options.raw ?? JSON.stringify(body)).buffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      options.readError ? Promise.reject(options.readError) : Promise.resolve(bytes as ArrayBuffer),
  };
}

function setup(answer: FetchResponse | Error, signal = new AbortController().signal) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    if (init.signal.aborted) return Promise.reject(init.signal.reason as Error);
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { api: new UptimekumaApi(fetchFn, ADDRESS, signal), requests };
}

async function failureOf(answer: FetchResponse | Error, of: "page" | "heartbeats" = "page") {
  try {
    await setup(answer).api[of]();
  } catch (error) {
    return error as UptimekumaApiError;
  }
  throw new Error("expected a failure");
}

describe("UptimekumaApi", () => {
  it("asks for the monitors of the page", async () => {
    const { api, requests } = setup(res(200, PAGE));
    await expect(api.page()).resolves.toEqual([{ id: 1, name: "NAS" }]);
    expect(requests.map(({ url }) => url)).toEqual([`${ADDRESS.origin}/api/status-page/private-slug`]);
    expect(requests[0]?.init).toMatchObject({ method: "GET", redirect: "error" });
    expect(requests[0]?.init.headers).toEqual({ Accept: "application/json", "User-Agent": "Glimmer" });
  });

  it("asks for the checks and reads the time of the server", async () => {
    const headers = { date: "Fri, 25 Dec 2026 12:00:00 GMT" };
    const { api, requests } = setup(res(200, BEATS, { headers }));
    const { checks, serverTime } = await api.heartbeats();
    expect([...checks.keys()]).toEqual([1]);
    expect(serverTime).toBe(Date.UTC(2026, 11, 25, 12));
    expect(requests.map(({ url }) => url)).toEqual([
      `${ADDRESS.origin}/api/status-page/heartbeat/private-slug`,
    ]);
  });

  it.each([[{}], [{ date: "soon" }]])("does without the time of the server: %j", async (headers) => {
    const { serverTime } = await setup(res(200, BEATS, { headers })).api.heartbeats();
    expect(serverTime).toBeNull();
  });

  it.each([
    [404, "notFound"],
    [403, "server"],
    [503, "server"],
    [302, "server"],
    [300, "server"],
    [199, "server"],
  ])("HTTP %s is %s", async (status, kind) => {
    const { response, released } = unreadBody(res(status, {}));
    expect(await failureOf(response)).toMatchObject({ kind, status });
    expect(released()).toBe(1);
  });

  it("reports a request or a body that breaks as a network failure", async () => {
    const reset = Object.assign(new Error("x"), { code: "ECONNRESET" });
    expect(await failureOf(reset)).toMatchObject({ kind: "network", status: 0, causeCode: "ECONNRESET" });
    expect(await failureOf(res(200, null, { readError: reset }))).toMatchObject({
      kind: "network",
      causeCode: "ECONNRESET",
    });
  });

  it("reports a foreign, a broken and an oversized answer as the wrong shape", async () => {
    expect(await failureOf(res(200, { hello: 1 }))).toMatchObject({ kind: "shape", status: 200 });
    expect((await failureOf(res(200, null, { raw: "<html>" }))).kind).toBe("shape");
    for (const [of, limit, body] of [
      ["page", PAGE_MAX_BYTES, PAGE],
      ["heartbeats", HEARTBEAT_MAX_BYTES, BEATS],
    ] as const) {
      const sized = (bytes: number) => res(200, body, { headers: { "content-length": String(bytes) } });
      expect((await failureOf(sized(limit + 1), of)).kind).toBe("shape");
      await expect(setup(sized(limit)).api[of]()).resolves.toBeDefined();
    }
  });

  it("never carries the address, the page or a part of the answer", async () => {
    for (const [answer, of] of [
      [new Error(`${ADDRESS.origin}/${ADDRESS.slug} NAS`), "page"],
      [res(200, { publicGroupList: { NAS: 1 } }), "page"],
      [res(200, { heartbeatList: "NAS" }), "heartbeats"],
      [res(200, { heartbeatList: null, NAS: 1 }), "heartbeats"],
      [res(404, { msg: "NAS" }), "page"],
    ] as const) {
      const error = await failureOf(answer, of);
      expect(error).toBeInstanceOf(UptimekumaApiError);
      expect(error.name).toBe("UptimekumaApiError");
      expect(`${error.message} ${error.causeCode}`).not.toMatch(/192\.0\.2|private|NAS/);
    }
  });

  it("ends with the stop of the service", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(setup(res(200, PAGE), controller.signal).api.page()).rejects.toMatchObject({
      kind: "network",
    });
  });
});
