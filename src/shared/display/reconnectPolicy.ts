/**
 * Reconnect policy for the USB serial link.
 *
 * Pure, testable helpers behind the auto-reconnect behaviour of the renderer
 * (see ConnectionManager-like logic in renderer.ts). Exponential backoff with
 * jitter, capped: 1 s -> 2 s -> 4 s ... -> max, ±20 % random jitter to avoid
 * lockstep reconnects of multiple devices.
 */

export const RECONNECT_BASE_DELAY_MS = 1000;
export const RECONNECT_MAX_DELAY_MS = 15000;

/**
 * Next reconnect delay in ms for the given attempt count (0-based).
 * After attempts >= 5 the exponential term is capped at RECONNECT_MAX_DELAY_MS.
 * @param attempt zero-based attempt counter (negative values clamp to 0)
 * @returns the base exponential delay in ms, capped at RECONNECT_MAX_DELAY_MS
 */
export function backoffDelayMs(attempt: number): number {
  if (attempt < 0) attempt = 0;
  const exponential = RECONNECT_BASE_DELAY_MS * 2 ** attempt;
  return Math.min(exponential, RECONNECT_MAX_DELAY_MS);
}

/**
 * Apply the ±(2*jitterRatio) random jitter to a base delay. With the default
 * 0.2 this yields 80 %..120 % of the base. Injectable RNG for tests.
 * @param base the base delay in ms before jitter
 * @param random injectable RNG for deterministic tests (default Math.random)
 * @returns the jittered delay in ms (80 %..120 % of base)
 */
export function jitterDelayMs(base: number, random: () => number = Math.random): number {
  return Math.round(base * (0.8 + random() * 0.4));
}

/** Next *actual* (jittered, capped) delay for the given attempt count. The
 *  cap is a hard ceiling: the jittered value never exceeds RECONNECT_MAX.
 *  @param attempt zero-based attempt counter
 *  @param random injectable RNG for deterministic tests (default Math.random)
 *  @returns the jittered delay in ms, capped at RECONNECT_MAX_DELAY_MS */
export function nextReconnectDelayMs(attempt: number, random: () => number = Math.random): number {
  return Math.min(jitterDelayMs(backoffDelayMs(attempt), random), RECONNECT_MAX_DELAY_MS);
}
