/**
 * The health probe that Docker's HEALTHCHECK runs inside the container (`node dist/healthcheck.mjs`):
 * one request to the server's own `/healthz`.
 */

import { errorCode } from "../../../src/core/security";

/** The part of `fetch` the probe needs. */
export type ProbeFetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number }>;

/**
 * Ask the server whether it is healthy.
 * @param fetchFn the fetch function
 * @param port the port of the server
 * @param address the address the server listens on (all addresses include the loopback one)
 * @param timeoutMs how long to wait for the answer
 * @returns null when `/healthz` answered with a 2xx status in time, else what is wrong
 */
export async function probeHealth(
  fetchFn: ProbeFetch,
  port: number,
  address = "0.0.0.0",
  timeoutMs = 3000,
): Promise<string | null> {
  const host = address === "0.0.0.0" ? "127.0.0.1" : address;
  try {
    const response = await fetchFn(`http://${host}:${port}/healthz`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok ? null : `The server answered with the HTTP status ${response.status}.`;
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return `The server did not answer within ${timeoutMs} ms.`;
    }
    // `fetch` only says "fetch failed"; the reason is in its cause.
    return `The server could not be reached (${errorCode(error instanceof Error ? error.cause : error)}).`;
  }
}
