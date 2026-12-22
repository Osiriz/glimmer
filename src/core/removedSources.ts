/**
 * Files of content sources that no longer exist. The Claude usage card (removed, D76) kept an encrypted copy of a login
 * token and the path of the file it came from: neither may stay behind once nothing reads or replaces it.
 */

import * as path from "node:path";

/** What the removed sources stored in the data folder, with the temp files of an interrupted save. */
export const REMOVED_SOURCE_FILES: readonly string[] = [
  "claude-token.bin",
  "claude-token.bin.tmp",
  "claude-credentials-path.bin",
  "claude-credentials-path.bin.tmp",
];

/** The part of fs/promises the clean-up needs. */
export interface RemovedSourceFs {
  rm(file: string, options: { readonly force: boolean }): Promise<void>;
}

/**
 * Delete what removed sources left in the data folder. Never rejects: a file that cannot be deleted is reported and
 * tried again at the next start.
 * @param dataDir the data folder (`userData` in the exe, `DATA_DIR` in the server)
 * @param fs the file system
 * @param log where a failure goes
 * @param log.warn takes the message
 */
export async function deleteRemovedSourceFiles(
  dataDir: string,
  fs: RemovedSourceFs,
  log: { warn(message: string): void },
): Promise<void> {
  for (const name of REMOVED_SOURCE_FILES) {
    try {
      await fs.rm(path.join(dataDir, name), { force: true });
    } catch {
      log.warn(`The leftover file ${name} of a removed content source could not be deleted.`);
    }
  }
}
