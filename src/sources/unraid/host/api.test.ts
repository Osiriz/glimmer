import { describe, expect, it } from "vitest";
import { unreadBody } from "../../../testUtils";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { UNRAID_QUERY, UnraidApi, UnraidApiError } from "./api";

const KEY = `${"k3Y-".repeat(12)}secret`;
const ORIGIN = "http://tower.local:8080";
const DATA = {
  info: { os: { hostname: "tower", uptime: "2026-12-01T08:00:00.000Z" }, cpu: { threads: 8 } },
  metrics: { cpu: { percentTotal: 12 }, memory: { total: "1000", used: "500", percentTotal: 50 } },
  array: {
    state: "STARTED",
    capacity: { kilobytes: { free: "10", used: "20", total: "30" } },
    disks: [{ temp: 31 }, { temp: null }],
  },
  docker: { containers: [{ state: "RUNNING" }] },
  vms: { domains: [] },
};
const MAX = 256 * 1024;

interface ResOptions {
  /** Raw body bytes/text instead of the JSON of `body`. */
  raw?: string | ArrayBuffer;
  headers?: Record<string, string>;
  readError?: Error;
}

// Build a fake response. The body is served through arrayBuffer() only (json() must never be used).
function res(status: number, body?: unknown, options: ResOptions = {}): FetchResponse {
  const headers = options.headers ?? {};
  const bytes =
    options.raw instanceof ArrayBuffer
      ? options.raw
      : new TextEncoder().encode(options.raw ?? JSON.stringify(body)).buffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      options.readError ? Promise.reject(options.readError) : Promise.resolve(bytes as ArrayBuffer),
  };
}

function setup(handler: () => FetchResponse | Error, signal = new AbortController().signal) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { api: new UnraidApi(fetchFn, ORIGIN, KEY, signal), requests };
}

async function failureOf(promise: Promise<unknown>): Promise<UnraidApiError> {
  try {
    await promise;
  } catch (error) {
    return error as UnraidApiError;
  }
  throw new Error("expected a failure");
}

const kindOf = async (handler: () => FetchResponse | Error) =>
  (await failureOf(setup(handler).api.status())).kind;

describe("UNRAID_QUERY", () => {
  it("asks for exactly the verified fields", () => {
    expect(UNRAID_QUERY.replace(/\s+/g, " ")).toBe(
      "query Dashboard { info { os { hostname uptime } cpu { threads } versions { core { unraid } } } " +
        "metrics { cpu { percentTotal } memory { total used percentTotal } } " +
        "array { state capacity { kilobytes { free used total } } parityCheckStatus { status progress running } disks { temp } caches { name fsSize fsFree fsUsed } } " +
        "docker { containers { state } } vms { domains { state } } " +
        "cpuSensors: metrics { temperature { sensors { type current { value unit } } } } }",
    );
  });
});

describe("UnraidApi.status", () => {
  it("releases the body of a refused answer, and never cancels one it reads", async () => {
    for (const status of [199, 300, 403, 500]) {
      const refused = unreadBody(res(status, {}));
      await expect(setup(() => refused.response).api.status()).rejects.toThrow();
      expect(refused.released(), String(status)).toBe(1);
    }
    const read = unreadBody(res(200, {}));
    await setup(() => read.response)
      .api.status()
      .catch(() => undefined);
    expect(read.released()).toBe(0);
  });

  it("posts the query to /graphql with the key header and returns the normalized data", async () => {
    const { api, requests } = setup(() => res(200, { data: DATA }));
    const data = await api.status();
    expect(data.info?.hostname).toBe("tower");
    expect(data.array?.capacity).toEqual({ free: 10, used: 20, total: 30 });
    expect(requests).toHaveLength(1);
    const { url, init } = requests[0]!;
    expect(url).toBe(`${ORIGIN}/graphql`);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-api-key": KEY,
      "User-Agent": "Glimmer",
    });
    expect(JSON.parse(init.body ?? "")).toEqual({ query: UNRAID_QUERY });
    expect(init.signal.aborted).toBe(false);
  });

  it("passes the outer abort on to the request", async () => {
    const controller = new AbortController();
    const { api, requests } = setup(() => res(200, { data: DATA }), controller.signal);
    await api.status();
    controller.abort();
    expect(requests[0]!.init.signal.aborted).toBe(true);
  });

  it.each([
    [401, "auth"],
    [403, "auth"],
    [500, "server"],
    [503, "server"],
    [404, "server"],
    [429, "server"],
    [400, "server"],
    [302, "server"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const error = await failureOf(setup(() => res(status, { errors: [] })).api.status());
    expect(error).toBeInstanceOf(UnraidApiError);
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it("reports a network failure (including a refused redirect) without a status", async () => {
    const error = await failureOf(setup(() => new TypeError("fetch failed")).api.status());
    expect(error.kind).toBe("network");
    expect(error.status).toBe(0);
  });

  describe("GraphQL errors", () => {
    it("tolerates partial errors while data is usable", async () => {
      const body = {
        data: { ...DATA, vms: null },
        errors: [{ message: "x", extensions: { code: "INTERNAL" } }],
      };
      const data = await setup(() => res(200, body)).api.status();
      expect(data.vms).toBeNull();
      expect(data.docker).toEqual(["RUNNING"]);
    });

    it.each(["UNAUTHENTICATED", "FORBIDDEN"])("maps %s without data to auth", async (code) => {
      const body = { data: null, errors: [{ message: "nope", extensions: { code } }] };
      const error = await failureOf(setup(() => res(200, body)).api.status());
      expect(error.kind).toBe("auth");
      expect(error.status).toBe(200);
    });

    it("finds the auth code among other errors and in a data object without usable sections", async () => {
      const errors = [
        "junk",
        { extensions: null },
        { extensions: { code: 5 } },
        { extensions: { code: "FORBIDDEN" } },
      ];
      expect(await kindOf(() => res(200, { data: null, errors }))).toBe("auth");
      expect(await kindOf(() => res(200, { data: { info: null, array: null }, errors }))).toBe("auth");
    });

    it("treats other errors or none without data as a shape problem", async () => {
      const other = { data: null, errors: [{ extensions: { code: "INTERNAL_SERVER_ERROR" } }] };
      expect(await kindOf(() => res(200, other))).toBe("shape");
      expect(await kindOf(() => res(200, { data: null }))).toBe("shape");
      expect(await kindOf(() => res(200, { data: null, errors: [] }))).toBe("shape");
      expect(await kindOf(() => res(200, { errors: [{ extensions: { code: "X" } }] }))).toBe("shape");
      expect(await kindOf(() => res(200, { data: null, errors: "boom" }))).toBe("shape");
      expect(await kindOf(() => res(200, { data: null, errors: {} }))).toBe("shape");
    });

    it("lets usable data win over an auth error on a single field", async () => {
      const body = { data: DATA, errors: [{ extensions: { code: "FORBIDDEN" } }] };
      expect((await setup(() => res(200, body)).api.status()).info?.hostname).toBe("tower");
    });
  });

  describe("hostile bodies", () => {
    it.each([
      ["a number", "5"],
      ["a string", '"text"'],
      ["null", "null"],
      ["an array", "[]"],
      ["an array of envelopes", '[{"data":{}}]'],
      ["true", "true"],
    ])("rejects %s as a shape error", async (_name, raw) => {
      expect(await kindOf(() => res(200, undefined, { raw }))).toBe("shape");
    });

    it("rejects data of the wrong type or without any usable section", async () => {
      for (const data of [5, "x", [], [DATA], {}, { info: 3, array: "x" }, { unknown: 1 }]) {
        expect(await kindOf(() => res(200, { data }))).toBe("shape");
      }
    });

    it.each(["", "not json", "{", "<html>login</html>", "\u0000"])("rejects invalid JSON %j", async (raw) => {
      expect(await kindOf(() => res(200, undefined, { raw }))).toBe("shape");
    });

    it("rejects invalid UTF-8 that does not parse", async () => {
      const bytes = new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]).buffer;
      expect(await kindOf(() => res(200, undefined, { raw: bytes }))).toBe("shape");
    });

    it("rejects an oversized declared content-length without reading the body", async () => {
      let read = false;
      const response = res(200, { data: DATA }, { headers: { "content-length": String(MAX + 1) } });
      const spied: FetchResponse = {
        ...response,
        arrayBuffer: () => {
          read = true;
          return response.arrayBuffer();
        },
      };
      expect(await kindOf(() => spied)).toBe("shape");
      expect(read).toBe(false);
    });

    it("accepts a body at exactly the limit", async () => {
      const filler = " ".repeat(MAX - JSON.stringify({ data: DATA }).length);
      const raw = JSON.stringify({ data: DATA }) + filler;
      expect(raw.length).toBe(MAX);
      const data = await setup(() =>
        res(200, undefined, { raw, headers: { "content-length": String(MAX) } }),
      ).api.status();
      expect(data.info?.hostname).toBe("tower");
    });

    it("measures the real size when content-length lies or is missing", async () => {
      const huge = JSON.stringify({ data: DATA }) + " ".repeat(MAX);
      expect(await kindOf(() => res(200, undefined, { raw: huge }))).toBe("shape");
      expect(
        await kindOf(() => res(200, undefined, { raw: huge, headers: { "content-length": "100" } })),
      ).toBe("shape");
    });

    it("ignores a non-numeric content-length and relies on the measured size", async () => {
      const response = res(200, { data: DATA }, { headers: { "content-length": "lots" } });
      expect((await setup(() => response).api.status()).info?.hostname).toBe("tower");
    });

    it("reports a failure while reading the body (timeout/abort/drop) as network, not shape", async () => {
      for (const readError of [
        new DOMException("timed out", "TimeoutError"),
        new DOMException("aborted", "AbortError"),
        new TypeError("terminated"),
      ]) {
        expect(await kindOf(() => res(200, undefined, { readError }))).toBe("network");
      }
    });
  });

  it("never leaks the key, URL or body in an error", async () => {
    const hostile = {
      data: null,
      errors: [{ message: `${KEY} ${ORIGIN}`, extensions: { code: "UNAUTHENTICATED" } }],
    };
    for (const handler of [
      () => res(401, hostile),
      () => res(500, hostile),
      () => res(200, hostile),
      () => res(200, undefined, { raw: `${KEY} ${ORIGIN}` }),
      () => new Error(`${KEY} ${ORIGIN}`),
    ]) {
      const error = await failureOf(setup(handler).api.status());
      expect(error.message).not.toContain(KEY);
      expect(error.message).not.toContain("tower");
      expect(error.message).toContain(error.kind);
    }
    // The message names the category and a status; without a status no number appears.
    expect(new UnraidApiError("auth", 401).message).toContain("401");
    expect(new UnraidApiError("network", 0).message).not.toContain("0");
    expect(new UnraidApiError("auth", 401).name).toBe("UnraidApiError");
  });
});

describe("UnraidApi.status: the HTTP success range", () => {
  const ok = { data: DATA };

  it.each([
    [100, "server"],
    [199, "server"],
    [300, "server"],
    [301, "server"],
  ])("refuses HTTP %i even with a usable body", async (status, kind) => {
    const error = await failureOf(setup(() => res(status, ok)).api.status());
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it.each([200, 201, 204, 299])("accepts HTTP %i with a usable body", async (status) => {
    const data = await setup(() => res(status, ok)).api.status();
    expect(data.info?.hostname).toBe("tower");
  });
});

describe("UnraidApiError", () => {
  it("names the kind, and the status only when there is one", () => {
    expect(new UnraidApiError("server", 503).message).toMatch(/\(server 503\)$/);
    expect(new UnraidApiError("network", 0).message).toMatch(/\(network\)$/);
    expect(new UnraidApiError("shape", 200).message).toMatch(/\(shape 200\)$/);
  });
});

const missingOf = async (body: unknown) => {
  const { api } = setup(() => res(200, body));
  await api.status();
  return api.missing;
};

const sectionError = (section: string, code?: string) => ({
  message: "secret text",
  path: [section, "domains"],
  ...(code === undefined ? {} : { extensions: { code } }),
});

describe("UnraidApi.missing", () => {
  it("is empty for a complete answer and for a service the server does not have", async () => {
    expect(await missingOf({ data: DATA })).toEqual([]);
    expect(await missingOf({ data: { ...DATA, vms: null, docker: undefined } })).toEqual([]);
  });

  it("names a section the server refused with its error code, but no unknown text", async () => {
    const missing = await missingOf({
      data: { ...DATA, docker: null, vms: null, array: null },
      errors: [
        sectionError("docker", "FORBIDDEN"),
        sectionError("vms", "tower.local is off"),
        sectionError("array"),
        { message: "x" },
      ],
    });
    expect(missing.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "array", kind: "unknown error", report: "unknown error" },
      { name: "docker", kind: "FORBIDDEN", report: "FORBIDDEN" },
      { name: "vms", kind: "unknown error", report: "unknown error" },
    ]);
  });

  it("names a section that arrived in an unknown form", async () => {
    expect(await missingOf({ data: { ...DATA, docker: "nope" } })).toEqual([
      { name: "docker", kind: "shape", report: "shape" },
    ]);
  });

  it("does not take missing sensors for a failure", async () => {
    expect(await missingOf({ data: { ...DATA, cpuSensors: "nope" } })).toEqual([]);
  });
});
