/**
 * The text of a thrown value (anything can be thrown). It can quote a path: `redactPaths` masks it where a user name
 * must not get out.
 * @param error the thrown value
 * @returns its message
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
