import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { unreadBody } from "../../../testUtils";
import { ANSWER_MAX_BYTES, CustomapiError, loginHeaders, requestAnswer } from "./api";
import type { Connection } from "../connection";

const CONNECTION: Connection = {
  address: "http://192.0.2.1/private?key=secret",
  login: { type: "header", name: "X-API-Key", value: "token" },
};

interface ResOptions {
  headers?: Record<string, string>;
  readError?: Error;
}

function res(status: number, body: string | Uint8Array, options: ResOptions = {}): FetchResponse {
  const headers = options.headers ?? {};
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      options.readError
        ? Promise.reject(options.readError)
        : Promise.resolve(Uint8Array.from(bytes).buffer as ArrayBuffer),
  };
}

function ask(
  answer: FetchResponse | Error,
  signal = new AbortController().signal,
  connection: Connection = CONNECTION,
) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    if (init.signal.aborted) return Promise.reject(init.signal.reason as Error);
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { answer: requestAnswer(fetchFn, connection, signal), requests };
}

async function failureOf(answer: FetchResponse | Error, signal?: AbortSignal): Promise<CustomapiError> {
  try {
    await ask(answer, signal).answer;
  } catch (error) {
    if (error instanceof CustomapiError) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("requestAnswer", () => {
  it("asks once with the login and never follows a redirect", async () => {
    const { answer, requests } = ask(res(200, '{"power":5}'));
    await expect(answer).resolves.toEqual({ format: "json", data: { power: 5 } });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(CONNECTION.address);
    expect(requests[0]?.init).toMatchObject({ method: "GET", redirect: "error" });
    expect(requests[0]?.init.headers).toMatchObject({
      Accept: expect.stringContaining("application/json"),
      "User-Agent": "Glimmer",
      "X-API-Key": "token",
    });
  });

  it("puts a token into the address and into no header", async () => {
    const connection: Connection = {
      address: "http://192.0.2.1/%7Btoken%7D/x",
      login: { type: "address", value: "a b" },
    };
    const { answer, requests } = ask(res(200, "{}"), undefined, connection);
    await answer;
    expect(requests[0]?.url).toBe("http://192.0.2.1/a%20b/x");
    expect(Object.keys(requests[0]?.init.headers ?? {})).toEqual(["Accept", "User-Agent"]);
  });

  it("reads XML in the character set it names", async () => {
    const source = '<?xml version="1.0" encoding="ISO-8859-1"?><a>K\u00fcche</a>';
    const latin = Uint8Array.from(source, (character) => character.charCodeAt(0));
    await expect(ask(res(200, latin)).answer).resolves.toEqual({ format: "xml", data: "Küche" });
  });

  it.each([
    [401, "refused"],
    [403, "refused"],
    [404, "notFound"],
    [410, "notFound"],
    [429, "rate"],
    [300, "server"],
    [302, "server"],
    [500, "server"],
    [199, "server"],
  ])("HTTP %s is %s", async (status, kind) => {
    const { response, released } = unreadBody(res(status, "{}"));
    expect(await failureOf(response)).toMatchObject({ kind, status });
    expect(released()).toBe(1);
  });

  it.each([
    ["<!DOCTYPE html><html></html>", "html"],
    ["hello", "shape"],
    ["", "shape"],
    ["<a>".repeat(100), "tooLarge"],
    // One long list beside many empty ones.
    [
      `{"a":[${"0,".repeat(9999)}0]${Array.from({ length: 50 }, (_, index) => `,"${index}":[]`).join("")}}`,
      "tooLarge",
    ],
    [`"${"a".repeat(ANSWER_MAX_BYTES)}"`, "tooLarge"],
  ])("does not take an answer it cannot use (%#)", async (body, kind) => {
    expect(await failureOf(res(200, body))).toMatchObject({ kind, status: 200 });
  });

  it("reports a request or a body that breaks as a network failure", async () => {
    const reset = Object.assign(new Error("x"), { code: "ECONNRESET" });
    expect(await failureOf(reset)).toMatchObject({ kind: "network", status: 0, causeCode: "ECONNRESET" });
    expect(await failureOf(res(200, "{}", { readError: reset }))).toMatchObject({
      kind: "network",
      causeCode: "ECONNRESET",
    });
  });

  it("ends with the signal", async () => {
    expect(await failureOf(res(200, "{}"), AbortSignal.abort())).toMatchObject({ kind: "network" });
  });

  it("tells nothing about the address, the login or the answer", async () => {
    for (const answer of [
      new Error("http://192.0.2.1/private secret"),
      res(401, "secret"),
      res(200, "secret"),
    ]) {
      const failure = await failureOf(answer);
      expect(`${failure.name} ${failure.message} ${JSON.stringify(failure)}`).not.toMatch(
        /secret|private|token|192/,
      );
    }
  });
});

describe("loginHeaders", () => {
  it("sends what the login needs", () => {
    expect(loginHeaders({ type: "none" })).toEqual({});
    expect(loginHeaders({ type: "header", name: "X-API-Key", value: "abc" })).toEqual({ "X-API-Key": "abc" });
    const { Authorization } = loginHeaders({ type: "basic", user: "me", password: "pass:wörd" });
    expect(Authorization).toBe(`Basic ${Buffer.from("me:pass:wörd").toString("base64")}`);
  });
});

describe("an address that leads elsewhere", () => {
  it.each([
    new TypeError("fetch failed", { cause: new Error("unexpected redirect") }),
    new Error("Attempted to redirect, but redirect policy was 'error'"),
  ])("is told apart from no answer (%#)", async (error) => {
    expect(await failureOf(error)).toMatchObject({ kind: "redirect", status: 0, causeCode: null });
  });
});

const waitOf = async (status: number, header?: string) => {
  const headers: Record<string, string> = header === undefined ? {} : { "retry-after": header };
  return (await failureOf(res(status, "{}", { headers }))).retryAfterMs;
};

describe("Retry-After", () => {
  beforeEach(() => vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12) }));
  afterEach(() => vi.useRealTimers());

  it("is read as seconds or as a date after 429", async () => {
    expect(await waitOf(429, "120")).toBe(120_000);
    expect(await waitOf(429, " 120 ")).toBe(120_000);
    expect(await waitOf(429, "Fri, 25 Dec 2026 12:05:00 GMT")).toBe(300_000);
  });

  it.each([undefined, "", "0", "-5", "1.5", "soon", "1 Jan 2027", "Fri, 25 Dec 2026 11:00:00 GMT"])(
    "is ignored when it is %j",
    async (header) => {
      expect(await waitOf(429, header)).toBeNull();
    },
  );

  it("counts for 429 only", async () => {
    expect(await waitOf(503, "120")).toBeNull();
  });
});

const neverAnswers: FetchLike = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason as Error));
  });

describe("the time limit", () => {
  it("ends a request that is not answered after ten seconds", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    const failure = requestAnswer(neverAnswers, CONNECTION, new AbortController().signal).catch(
      (error: unknown) => error,
    );
    limit.abort();
    expect(await failure).toMatchObject({ kind: "network" });
    expect(timeout).toHaveBeenCalledWith(10_000);
    timeout.mockRestore();
  });
});
