/** Files another program holds for a moment: a virus scanner or a backup does that on Windows right after a write. */

import { errorCode } from "./security";

/** What a call fails with while another program holds the file (Windows reports all three). */
const LOCKED_CODES: ReadonlySet<string> = new Set(["EBUSY", "EPERM", "EACCES"]);

/** The waits between the tries, in milliseconds: less than a second in all, so that nobody waits long for a real refusal. */
export const LOCKED_RETRY_MS = [25, 50, 100, 200, 400] as const;

/**
 * Call the file system, again after a short wait while the file is locked.
 * @param run the call
 * @returns its result
 * @throws Error what the last try failed with, at once when the file is not locked
 */
export async function retryLocked<T>(run: () => Promise<T>): Promise<T> {
  for (const wait of LOCKED_RETRY_MS) {
    try {
      return await run();
    } catch (error) {
      if (!LOCKED_CODES.has(errorCode(error))) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return run();
}
