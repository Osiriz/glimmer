import { describe, expect, it, vi } from "vitest";
import type { FetchLike, FetchResponse } from "../../core/http";
import { ImageCache } from "./imageCache";

const GOOD = "https://avatars.steamstatic.com/abc_medium.jpg";
const signal = new AbortController().signal;
const isAllowed = (url: string) => url.startsWith("https://avatars.steamstatic.com/");

function imageResponse(bytes: number, type: string | null = "image/jpeg", ok = true): FetchResponse {
  return {
    ok,
    status: ok ? 200 : 404,
    headers: { get: (name) => (name === "content-type" ? type : null) },
    json: () => Promise.resolve(null),
    arrayBuffer: () => Promise.resolve(new Uint8Array(bytes).fill(1).buffer),
  };
}

const imageUrl = (i: number) => `https://avatars.steamstatic.com/${i}.jpg`;

function cache(handler: (url: string) => FetchResponse | Error): { cache: ImageCache; calls: string[] } {
  const calls: string[] = [];
  const fetchFn: FetchLike = (url) => {
    calls.push(url);
    const result = handler(url);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { cache: new ImageCache(fetchFn, isAllowed), calls };
}

describe("ImageCache", () => {
  it("returns a data URL and serves repeats from the cache", async () => {
    const { cache: c, calls } = cache(() => imageResponse(3));
    const first = await c.get(GOOD, signal);
    expect(first).toBe(`data:image/jpeg;base64,${Buffer.from([1, 1, 1]).toString("base64")}`);
    expect(await c.get(GOOD, signal)).toBe(first);
    expect(calls).toHaveLength(1);
  });

  it("never follows a redirect away from the allowed host", async () => {
    const inits: Parameters<FetchLike>[1][] = [];
    const fetchFn: FetchLike = (_url, init) => {
      inits.push(init);
      return Promise.resolve(imageResponse(3));
    };
    await new ImageCache(fetchFn, isAllowed).get(GOOD, signal);
    expect(inits).toHaveLength(1);
    expect(inits[0]?.redirect).toBe("error");
  });

  it("accepts a content type with parameters", async () => {
    const { cache: c } = cache(() => imageResponse(2, "image/png; charset=binary"));
    expect(await c.get(GOOD, signal)).toMatch(/^data:image\/png;base64,/);
  });

  it("returns an empty string for empty or disallowed URLs without a request", async () => {
    const { cache: c, calls } = cache(() => imageResponse(3));
    expect(await c.get("", signal)).toBe("");
    expect(await c.get("https://evil.example/a.jpg", signal)).toBe("");
    expect(calls).toHaveLength(0);
  });

  it("returns an empty string for failed, non-image, empty and oversized downloads", async () => {
    expect(await cache(() => imageResponse(3, "image/jpeg", false)).cache.get(GOOD, signal)).toBe("");
    expect(await cache(() => imageResponse(3, "text/html")).cache.get(GOOD, signal)).toBe("");
    expect(await cache(() => imageResponse(3, null)).cache.get(GOOD, signal)).toBe("");
    expect(await cache(() => imageResponse(0)).cache.get(GOOD, signal)).toBe("");
    expect(await cache(() => imageResponse(2 * 1024 * 1024 + 1)).cache.get(GOOD, signal)).toBe("");
    expect(await cache(() => new Error("network")).cache.get(GOOD, signal)).toBe("");
  });

  it("releases the unread body of a refused answer", async () => {
    const cancel = vi.fn(() => Promise.resolve());
    const { cache: images } = cache(() => ({
      ...imageResponse(10, "text/html", false),
      body: { getReader: () => ({ read: () => Promise.resolve({ done: true }), cancel }) },
    }));
    expect(await images.get(GOOD, signal)).toBe("");
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("does not cache failures", async () => {
    let fail = true;
    const { cache: c, calls } = cache(() => (fail ? new Error("x") : imageResponse(1)));
    expect(await c.get(GOOD, signal)).toBe("");
    fail = false;
    expect(await c.get(GOOD, signal)).not.toBe("");
    expect(calls).toHaveLength(2);
  });

  it("evicts the least recently used entry, not the oldest inserted one", async () => {
    const { cache: c, calls } = cache(() => imageResponse(1));
    for (let i = 0; i < 32; i++) await c.get(imageUrl(i), signal);
    await c.get(imageUrl(0), signal); // hit: 0 becomes the most recent
    await c.get(imageUrl(32), signal); // evicts 1, not 0
    expect(calls).toHaveLength(33);
    await c.get(imageUrl(0), signal);
    expect(calls).toHaveLength(33); // still cached
    await c.get(imageUrl(1), signal);
    expect(calls).toHaveLength(34); // evicted
  });

  it("evicts the oldest entry beyond 32 images", async () => {
    const { cache: c, calls } = cache(() => imageResponse(1));
    for (let i = 0; i < 33; i++) await c.get(`https://avatars.steamstatic.com/${i}.jpg`, signal);
    expect(calls).toHaveLength(33);
    await c.get("https://avatars.steamstatic.com/32.jpg", signal); // newest: still cached
    expect(calls).toHaveLength(33);
    await c.get("https://avatars.steamstatic.com/0.jpg", signal); // oldest: evicted
    expect(calls).toHaveLength(34);
  });

  it("does not write a download that finishes after clear() or abort into the cache", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const fetchFn: FetchLike = async () => {
      calls += 1;
      await gate;
      return imageResponse(1);
    };
    const c = new ImageCache(fetchFn, isAllowed);
    const pendingGet = c.get(GOOD, signal);
    c.clear(); // service stop while the download is in flight
    release();
    expect(await pendingGet).not.toBe(""); // the caller still gets its data
    await c.get(GOOD, signal);
    expect(calls).toBe(2); // nothing was cached by the stale download

    const controller = new AbortController();
    const c2 = new ImageCache(() => Promise.resolve(imageResponse(1)), isAllowed);
    const aborting = c2.get(GOOD, controller.signal);
    controller.abort();
    await aborting;
    const second = vi.fn(() => Promise.resolve(imageResponse(1)));
    (c2 as unknown as { fetchFn: FetchLike }).fetchFn = second;
    await c2.get(GOOD, signal);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("clear() drops everything", async () => {
    const { cache: c, calls } = cache(() => imageResponse(1));
    await c.get(GOOD, signal);
    c.clear();
    await c.get(GOOD, signal);
    expect(calls).toHaveLength(2);
  });
});

describe("ImageCache details", () => {
  it("lets the caller's signal abort the download", async () => {
    const signals: AbortSignal[] = [];
    const fetchFn: FetchLike = (_url, init) => {
      signals.push(init.signal);
      return Promise.resolve(imageResponse(3));
    };
    const controller = new AbortController();
    await new ImageCache(fetchFn, isAllowed).get(GOOD, controller.signal);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);
    controller.abort();
    expect(signals[0]!.aborted).toBe(true);
  });

  it("ignores blanks around the type in the content type header", async () => {
    const { cache: c } = cache(() => imageResponse(2, " image/png ; charset=binary"));
    expect(await c.get(GOOD, signal)).toMatch(/^data:image\/png;base64,/);
    const { cache: d } = cache(() => imageResponse(2, "image/webp "));
    expect(await d.get(GOOD, signal)).toMatch(/^data:image\/webp;base64,/);
  });
});
