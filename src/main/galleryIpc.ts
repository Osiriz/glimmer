/**
 * IPC wiring of the image gallery. The access rules live in gallery.ts; this
 * module only authorizes the sender, validates the arguments and shows the
 * folder dialog.
 *
 * Platform-neutral: the IPC, data folder and folder picker come in the
 * environment (sourceEnvironment.ts), so the Docker variant registers the same
 * module.
 */

import { t } from "../shared/i18n/translate";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { GalleryAccess } from "../core/gallery";
import type { IsMainRenderer } from "../core/ipcAuth";
import { redactPaths } from "../core/security";
import type { SourceEnvironment } from "../sourcekit/host/sourceEnvironment";
import { parseIpcArgs } from "../shared/ipc";
import { errorMessage } from "../shared/diagnostics/errorMessage";

/**
 * Run a gallery operation and take the file paths out of its error. File system errors quote the full path, and
 * with it the Windows user name; the renderer logs the message into the persisted log that "Copy report" hands
 * on.
 * @param operation the file system work of one channel
 * @returns the operation's result
 * @throws Error with the paths masked when the operation fails
 */
async function withoutPaths<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new Error(redactPaths(errorMessage(error)), { cause: error });
  }
}

/**
 * Register the gallery IPC channels.
 * @param isMainRenderer the sender check of the main window
 * @param env the IPC, data folder and folder picker of the platform
 * @param log the log sink for the best-effort persistence
 */
export function registerGalleryIpc(
  isMainRenderer: IsMainRenderer,
  env: SourceEnvironment,
  log: { warn(message: string): void },
): void {
  const { ipc } = env;
  const gallery = new GalleryAccess({
    fs,
    stateFile: path.join(env.dataDir, "gallery.json"),
    log,
  });

  // Let the user pick a folder; return its path and the list of image files.
  // The dialog is the user's explicit consent, so this folder becomes the
  // trusted gallery folder.
  ipc.handle("gallery:pickFolder", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("gallery:pickFolder", args);
    // Null when cancelled, without a window, or on a platform without a folder dialog.
    const folder = (await env.pickPath?.({ kind: "folder", title: t("dialog.folderTitle") })) ?? null;
    return folder === null ? null : withoutPaths(() => gallery.adoptPickedFolder(folder));
  });

  ipc.handle("gallery:useFolder", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [value] = parseIpcArgs("gallery:useFolder", args);
    return withoutPaths(() => gallery.useSavedFolder(value));
  });

  ipc.handle("gallery:readImage", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [value] = parseIpcArgs("gallery:readImage", args);
    return withoutPaths(() => gallery.readImage(value));
  });
}
