/**
 * Opens the web pages of the info texts in the user's default browser. The renderer only sends
 * an address; the main process opens it when it is one of the few allowed ones (shared/app/infoLinks.ts).
 */

import { ipcMain, shell } from "electron";
import { parseIpcArgs } from "../shared/ipc";
import type { IsMainRenderer } from "../core/ipcAuth";

/**
 * Register the `app:openExternal` channel.
 * @param isMainRenderer the sender check of the main window
 */
export function registerExternalLinksIpc(isMainRenderer: IsMainRenderer): void {
  ipcMain.handle("app:openExternal", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [url] = parseIpcArgs("app:openExternal", args);
    await shell.openExternal(url);
  });
}
