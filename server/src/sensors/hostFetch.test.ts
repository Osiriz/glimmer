import { describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchResponse } from "../../../src/core/http";
import { hostFetch, isHostSensorRequest } from "./hostFetch";

/**
 * Request options.
 * @param changes what differs from a plain GET
 * @returns the options
 */
function init(changes: Partial<FetchInit> = {}): FetchInit {
  return { signal: new AbortController().signal, ...changes };
}

describe("isHostSensorRequest", () => {
  it.each([
    "http://localhost:8085/data.json",
    "http://127.0.0.1:8085/data.json",
    "http://127.1.2.3/data.json",
    "http://[::1]:9000/data.json",
    "http://LOCALHOST/data.json",
  ])("answers %s from the host", (url) => {
    expect(isHostSensorRequest(url, init())).toBe(true);
  });

  it.each([
    "http://192.168.1.20:8085/data.json",
    "http://nas.local:8085/data.json",
    "https://localhost:8085/data.json",
    "http://localhost:8085/other.json",
    "http://localhost:8085/data.json/x",
    "http://localhost.example.org/data.json",
    "not a url",
  ])("leaves %s to the network", (url) => {
    expect(isHostSensorRequest(url, init())).toBe(false);
  });

  it("answers only GET", () => {
    expect(isHostSensorRequest("http://localhost/data.json", init({ method: "GET" }))).toBe(true);
    expect(isHostSensorRequest("http://localhost/data.json", init({ method: "POST" }))).toBe(false);
  });
});

describe("hostFetch", () => {
  it("answers a loopback data.json request with the tree as a complete JSON response", async () => {
    const real = vi.fn();
    const fetchFn = hostFetch(real, async () => ({ Text: "Sensor", Children: [] }));
    const response = await fetchFn("http://localhost:8085/data.json", init());
    expect(real).not.toHaveBeenCalled();
    expect(response.ok).toBe(true);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/^application\/json/);
    expect(response.headers.get("unknown")).toBeNull();
    expect(await response.json()).toEqual({ Text: "Sensor", Children: [] });
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Number(response.headers.get("content-length"))).toBe(bytes.byteLength);
    expect(JSON.parse(new TextDecoder().decode(bytes))).toEqual({ Text: "Sensor", Children: [] });
  });

  it("hands out a fresh copy of the body on every arrayBuffer call", async () => {
    const response = await hostFetch(vi.fn(), async () => ({ a: 1 }))("http://localhost/data.json", init());
    const first = new Uint8Array(await response.arrayBuffer());
    const expected = Array.from(first);
    first.fill(0);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(expected);
  });

  it("sends every other request to the real network function, unchanged", async () => {
    const answer = { ok: true, status: 200 } as FetchResponse;
    const real = vi.fn(async () => answer);
    const tree = vi.fn();
    const options = init({ headers: { Authorization: "Basic x" } });
    const response = await hostFetch(real, tree)("http://192.168.1.20:8085/data.json", options);
    expect(response).toBe(answer);
    expect(real).toHaveBeenCalledWith("http://192.168.1.20:8085/data.json", options);
    expect(tree).not.toHaveBeenCalled();
  });

  it("does not read the sensors for a request that is already aborted, and drops the answer when it is aborted meanwhile", async () => {
    const tree = vi.fn(async () => ({}));
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      hostFetch(vi.fn(), tree)("http://localhost/data.json", init({ signal: aborted.signal })),
    ).rejects.toThrow();
    expect(tree).not.toHaveBeenCalled();

    const later = new AbortController();
    const slow = hostFetch(vi.fn(), async () => {
      later.abort();
      return {};
    });
    await expect(slow("http://localhost/data.json", init({ signal: later.signal }))).rejects.toThrow();
  });

  it("fails the request when the sensors fail", async () => {
    const fetchFn = hostFetch(vi.fn(), () => Promise.reject(new Error("EIO")));
    await expect(fetchFn("http://localhost/data.json", init())).rejects.toThrow("EIO");
  });
});
