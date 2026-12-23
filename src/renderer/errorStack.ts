/** The stack of an error for the persisted log. */

import { redactPaths } from "../shared/diagnostics/redactPaths";

/**
 * The stack (or the text) of a thrown value without file paths: a packaged build runs from a folder that holds the
 * Windows user name. The name, line and column of a script stay; without them a minified stack says nothing.
 * @param error the thrown value
 * @returns the text for the log
 */
export function maskedStack(error: unknown): string {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  return redactPaths(text.replace(/file:\/\/\S*\/([^/\s]+)/g, "$1"));
}
