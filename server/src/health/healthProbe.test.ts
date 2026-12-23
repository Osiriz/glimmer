import { describe, expect, it, vi } from "vitest";
import { probeHealth } from "./healthProbe";

/**
 * A fetch that never answers and gives up only when its signal aborts.
 * @param _url the address
 * @param init the request options with the signal
 * @returns a promise that rejects on abort
 */
function slow(_url: string, init: { signal: AbortSignal }): Promise<{ ok: boolean; status: number }> {
  return new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason));
  });
}

describe("probeHealth", () => {
  it("asks the server's own health check on loopback", async () => {
    const fetchFn = vi.fn(() => Promise.resolve({ ok: true, status: 200 }));
    expect(await probeHealth(fetchFn, 8080)).toBeNull();
    expect(fetchFn).toHaveBeenCalledWith("http://127.0.0.1:8080/healthz", {
      signal: expect.any(AbortSignal),
    });
  });

  it("asks the address the server is bound to", async () => {
    const fetchFn = vi.fn(() => Promise.resolve({ ok: true, status: 200 }));
    await probeHealth(fetchFn, 8080, "192.168.1.5");
    expect(fetchFn).toHaveBeenCalledWith("http://192.168.1.5:8080/healthz", expect.any(Object));
  });

  it("is unhealthy on an error status", async () => {
    expect(await probeHealth(() => Promise.resolve({ ok: false, status: 503 }), 8080)).toContain("503");
  });

  it("is unhealthy when the request fails or times out", async () => {
    const refused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" }),
    });
    expect(await probeHealth(() => Promise.reject(refused), 8080)).toContain("ECONNREFUSED");
    expect(await probeHealth(() => Promise.reject("odd"), 8080)).toContain("unknown");
    expect(await probeHealth(slow, 8080, "0.0.0.0", 10)).toContain("10 ms");
  });
});
