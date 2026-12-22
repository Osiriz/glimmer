/**
 * The network function of the server's LHM source: `GET http://<loopback>:<any
 * port>/data.json` is answered from the host's sensors, every other request goes to the real network. So the exe's
 * LHM source, client, service and card run unchanged: "localhost" means this host, any other address an
 * LibreHardwareMonitor in the LAN.
 */

import type { FetchInit, FetchLike, FetchResponse } from "../../../src/core/http";
import { isLoopbackHost } from "../../../src/sourcekit/serverUrl";

/**
 * A complete answer with a JSON body.
 * @param text the JSON text
 * @returns the response
 */
function jsonResponse(text: string): FetchResponse {
  const bytes = new TextEncoder().encode(text);
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name) => {
        const key = name.toLowerCase();
        if (key === "content-type") return "application/json; charset=utf-8";
        return key === "content-length" ? String(bytes.byteLength) : null;
      },
    },
    json: async () => JSON.parse(text) as unknown,
    arrayBuffer: async () => bytes.slice().buffer,
    body: null,
  };
}

/**
 * Whether a request is one for the host's sensors.
 * @param url the request URL
 * @param init the request options
 * @returns true for a GET of `/data.json` on a loopback host over http
 */
export function isHostSensorRequest(url: string, init: FetchInit): boolean {
  if (!URL.canParse(url) || (init.method ?? "GET") !== "GET") return false;
  const parsed = new URL(url);
  return parsed.protocol === "http:" && isLoopbackHost(parsed.hostname) && parsed.pathname === "/data.json";
}

/**
 * Wrap the real network function.
 * @param real the real network function
 * @param tree builds the current sensor tree
 * @returns the network function for the LHM source
 */
export function hostFetch(real: FetchLike, tree: () => Promise<unknown>): FetchLike {
  return async (url, init) => {
    if (!isHostSensorRequest(url, init)) return real(url, init);
    init.signal.throwIfAborted();
    const text = JSON.stringify(await tree());
    // The service stopped or the client gave up while the sensors were read.
    init.signal.throwIfAborted();
    return jsonResponse(text);
  };
}
