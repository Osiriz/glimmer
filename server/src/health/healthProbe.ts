/**
 * The health probe that Docker's HEALTHCHECK runs inside the container (`node dist/healthcheck.mjs`):
 * one request to the server's own `/healthz`.
 */

/** The part of `fetch` the probe needs. */
export type ProbeFetch = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean }>;

/**
 * Ask the server whether it is healthy.
 * @param fetchFn the fetch function
 * @param port the port of the server
 * @param address the address the server listens on (all addresses include the loopback one)
 * @param timeoutMs how long to wait for the answer
 * @returns true when `/healthz` answered with a 2xx status in time
 */
export async function probeHealth(
  fetchFn: ProbeFetch,
  port: number,
  address = "0.0.0.0",
  timeoutMs = 3000,
): Promise<boolean> {
  const host = address === "0.0.0.0" ? "127.0.0.1" : address;
  try {
    const response = await fetchFn(`http://${host}:${port}/healthz`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}
