import { beforeEach, describe, expect, it, vi } from "vitest";
import { unreadBody } from "../../../testUtils";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { checkFeed, fetchFeed, RssApiError } from "./api";
import type { RssErrorKind } from "./api";

const URL_OK = "https://example.org/feed.xml";
const FEED = `<?xml version="1.0"?><rss><channel><title>News</title><item><title>One</title></item><item><title>Two</title></item></channel></rss>`;

interface ResOptions {
  headers?: Record<string, string>;
  readError?: Error;
  bytes?: Uint8Array;
}

// A fake response. The body is served through arrayBuffer() only (json() must never be used).
function res(status: number, body = FEED, options: ResOptions = {}): FetchResponse {
  const headers = options.headers ?? {};
  const bytes = options.bytes ?? new TextEncoder().encode(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      options.readError
        ? Promise.reject(options.readError)
        : Promise.resolve(
            bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
          ),
  };
}

function setup(handler: () => FetchResponse | Error) {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetchFn: FetchLike = (url, init) => {
    requests.push({ url, init });
    const result = handler();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { fetchFn, requests };
}

async function kindOf(promise: Promise<unknown>): Promise<RssErrorKind> {
  try {
    await promise;
  } catch (error) {
    return (error as RssApiError).kind;
  }
  throw new Error("expected a failure");
}

describe("fetchFeed", () => {
  it("releases the body of a refused answer, and never cancels one it reads", async () => {
    for (const status of [199, 300, 429, 500]) {
      const refused = unreadBody(res(status, FEED));
      await expect(
        fetchFeed(setup(() => refused.response).fetchFn, URL_OK, new AbortController().signal),
      ).rejects.toThrow();
      expect(refused.released(), String(status)).toBe(1);
    }
    const read = unreadBody(res(200, FEED));
    await fetchFeed(setup(() => read.response).fetchFn, URL_OK, new AbortController().signal).catch(
      () => undefined,
    );
    expect(read.released()).toBe(0);
  });

  it("GETs the address once, follows redirects without credentials and parses the feed", async () => {
    const { fetchFn, requests } = setup(() => res(200));
    const feed = await fetchFeed(fetchFn, URL_OK);
    expect(feed.title).toBe("News");
    expect(feed.entries).toHaveLength(2);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(URL_OK);
    expect(requests[0]?.init.redirect).toBe("follow");
    expect(requests[0]?.init.signal).toBeInstanceOf(AbortSignal);
    expect(Object.keys(requests[0]?.init.headers ?? {}).toSorted()).toEqual(["Accept", "User-Agent"]);
  });

  it("is aborted together with the caller's signal", async () => {
    const abort = new AbortController();
    const { fetchFn, requests } = setup(() => res(200));
    await fetchFeed(fetchFn, URL_OK, abort.signal);
    abort.abort();
    expect(requests[0]?.init.signal.aborted).toBe(true);
  });

  it("reads a feed in the encoding its declaration names", async () => {
    const head = [
      ...new TextEncoder().encode('<?xml version="1.0" encoding="ISO-8859-1"?><rss><channel><title>'),
    ];
    const tail = [...new TextEncoder().encode("</title></channel></rss>")];
    const bytes = new Uint8Array([...head, 0xe4, ...tail]);
    const { fetchFn } = setup(() => res(200, "", { bytes }));
    expect((await fetchFeed(fetchFn, URL_OK)).title).toBe("ä");
  });

  it("reads a feed without a declaration in the charset of its Content-Type header", async () => {
    const bytes = new Uint8Array(Buffer.from("<rss><channel><title>Grüße</title></channel></rss>", "latin1"));
    const headers = { "content-type": "application/rss+xml; charset=windows-1252" };
    const { fetchFn } = setup(() => res(200, "", { bytes, headers }));
    expect((await fetchFeed(fetchFn, URL_OK)).title).toBe("Grüße");
  });

  it("reports the failure categories", async () => {
    const cases: [() => FetchResponse | Error, RssErrorKind][] = [
      [() => res(429), "rate"],
      [() => res(404), "http"],
      [() => res(503), "http"],
      [() => res(304), "http"],
      [() => new Error("offline"), "network"],
      [() => res(200, FEED, { readError: new Error("reset") }), "network"],
      [() => res(200, FEED, { headers: { "content-length": String(50 * 1024 * 1024) } }), "too-large"],
      [() => res(200, "<html><body>hi</body></html>"), "shape"],
      [() => res(200, "{}"), "shape"],
    ];
    for (const [handler, kind] of cases) {
      const { fetchFn } = setup(handler);
      expect(await kindOf(fetchFeed(fetchFn, URL_OK))).toBe(kind);
    }
  });

  it("never puts the address or a body into an error", async () => {
    const { fetchFn } = setup(() => res(404, "secret body"));
    try {
      await fetchFeed(fetchFn, "https://example.org/feed?token=abc");
    } catch (error) {
      expect((error as Error).message).not.toContain("token");
      expect((error as Error).message).not.toContain("secret");
      expect((error as RssApiError).status).toBe(404);
      expect((error as Error).name).toBe("RssApiError");
    }
  });
});

describe("checkFeed", () => {
  const onFailure = vi.fn<(report: string) => void>();
  beforeEach(() => onFailure.mockClear());

  it("accepts an address that answers with a feed", async () => {
    const { fetchFn } = setup(() => res(200));
    expect(await checkFeed(fetchFn, ` ${URL_OK} `, onFailure)).toEqual({
      ok: true,
      title: "News",
      entries: 2,
    });
  });

  it("accepts a feed without entries", async () => {
    const { fetchFn } = setup(() => res(200, "<rss><channel><title>Empty</title></channel></rss>"));
    expect(await checkFeed(fetchFn, URL_OK, onFailure)).toEqual({ ok: true, title: "Empty", entries: 0 });
  });

  it("refuses an address that is no http(s) address without asking a server", async () => {
    const { fetchFn, requests } = setup(() => res(200));
    for (const text of ["", "feed.xml", "file:///etc/passwd", "https://user:pw@example.org/f"]) {
      expect(await checkFeed(fetchFn, text, onFailure)).toEqual({ ok: false, reason: "invalid-url" });
    }
    expect(requests).toHaveLength(0);
  });

  it("names why an address is refused", async () => {
    const large = { headers: { "content-length": String(50 * 1024 * 1024) } };
    const cases: [() => FetchResponse | Error, string, string][] = [
      [() => new Error("offline"), "unreachable", "network Error"],
      [() => res(404), "http-error", "http 404"],
      [() => res(429), "http-error", "rate 429"],
      [() => res(200, FEED, large), "too-large", "too-large 200"],
      [() => res(200, "<html></html>"), "not-feed", "shape 200 not-feed"],
    ];
    for (const [handler, reason, report] of cases) {
      const { fetchFn } = setup(handler);
      expect(await checkFeed(fetchFn, URL_OK, onFailure)).toEqual({ ok: false, reason });
      expect(onFailure).toHaveBeenLastCalledWith(report);
    }
    expect(onFailure).toHaveBeenCalledTimes(cases.length);
  });

  it("does not hide a bug in the reader behind a bad feed in the log", async () => {
    const get = (name: string): string | null => {
      if (name.toLowerCase() === "content-type") throw new TypeError(`cannot read ${URL_OK}`);
      return null;
    };
    const { fetchFn } = setup(() => ({ ...res(200), headers: { get } }));
    expect((await checkFeed(fetchFn, URL_OK, onFailure)).ok).toBe(false);
    expect(onFailure.mock.calls).toEqual([["internal TypeError"]]);
  });
});

describe("RssApiError", () => {
  it("names the kind and the HTTP status in its message, and has a message for every kind", () => {
    const kinds: RssErrorKind[] = ["rate", "http", "network", "too-large", "shape"];
    const messages = kinds.map((kind) => new RssApiError(kind, 0).message);
    expect(new Set(messages).size).toBe(kinds.length);
    for (const [index, kind] of kinds.entries()) {
      expect(/\(([^)]*)\)/.exec(messages[index] ?? "")?.[1]).toBe(kind);
    }
    const withStatus = new RssApiError("http", 404).message;
    expect(/\(([^)]*)\)/.exec(withStatus)?.[1]).toBe("http 404");
  });
});

describe("fetchFeed: HTTP status limits", () => {
  it("accepts the success range 200 to 299 and refuses every status outside of it", async () => {
    for (const status of [200, 299]) {
      const { fetchFn } = setup(() => res(status));
      expect((await fetchFeed(fetchFn, URL_OK)).title).toBe("News");
    }
    for (const status of [199, 300]) {
      const { fetchFn } = setup(() => res(status));
      expect(await kindOf(fetchFeed(fetchFn, URL_OK))).toBe("http");
    }
  });
});

describe("what a feed request tells the server", () => {
  it("names the app and asks for feed formats", async () => {
    const { fetchFn, requests } = setup(() => res(200));
    await fetchFeed(fetchFn, URL_OK);
    expect(requests[0]?.init.headers?.["User-Agent"]).toBe("Glimmer");
    expect(requests[0]?.init.headers?.Accept).toContain("application/rss+xml");
    expect(requests[0]?.init.headers?.Accept).toContain("application/atom+xml");
  });
});
