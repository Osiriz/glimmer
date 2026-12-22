/** Helpers for the server's unit tests. Not part of the server (no entry point imports this file). */

import { vi } from "vitest";

/**
 * Wait until an assertion holds. For the tests that run the server on real sockets, where nothing can be advanced by
 * hand: the limit is long, so a busy machine does not fail them, and costs nothing when the assertion holds at once.
 * @param assertion the assertion, tried again until it passes
 * @returns resolves with what the assertion returned
 */
export function eventually<T>(assertion: () => T | Promise<T>): Promise<T> {
  return vi.waitFor(assertion, { timeout: 10_000, interval: 10 });
}
