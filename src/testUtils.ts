/**
 * Helpers for unit tests. Not part of the app bundle (no entry point imports
 * this file).
 *
 * Tests must not pin user-visible wording (labels, status texts, messages):
 * copy changes and gets translated. They assert on the data a text carries,
 * on stable codes (`kind`, `reason`, `badgeState`, ...) or on structure.
 */

import type { FetchResponse } from "./core/http";

/**
 * The digit groups of a text, in order: "2 h 18 min" gives ["2", "18"] and
 * "35,6 h" gives ["35", "6"]. Lets a test check the numbers a display text
 * carries without depending on its wording, unit labels or language.
 * @param text the display text
 * @returns every run of digits in the text (empty when there is none)
 */
export function digitGroups(text: string): string[] {
  return text.match(/\d+/g) ?? [];
}

/**
 * The message of the error a function throws.
 * @param fn the function expected to throw
 * @returns the error message
 * @throws Error when the function does not throw
 */
export function thrownMessage(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("Expected the function to throw.");
}

/**
 * A response with a body that nobody reads and that counts how often it is released.
 * @param response the response without a body
 * @returns the response and the count
 */
export function unreadBody(response: FetchResponse): { response: FetchResponse; released: () => number } {
  let released = 0;
  const reader = {
    read: () => Promise.resolve({ done: true, value: undefined }),
    cancel: () => {
      released++;
      return Promise.resolve();
    },
  };
  return { response: { ...response, body: { getReader: () => reader } }, released: () => released };
}
