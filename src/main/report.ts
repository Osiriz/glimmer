/**
 * The problem report: collects the facts of the app (version, system, end of the log file) and puts the text on
 * the clipboard. Nothing leaves the PC; the person pastes the text where they want to send it.
 */

import { app, clipboard, ipcMain } from "electron";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { LOG_FILE_NAME } from "./appInfo";
import type { IsMainRenderer } from "../core/ipcAuth";
import { parseIpcArgs } from "../shared/ipc";
import { buildReport } from "../shared/diagnostics/report";

/**
 * Read the log file; a missing or unreadable file is not an error (the report just has no log lines).
 * @param file absolute path of the log file
 * @returns the text, or null
 */
async function readLog(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * Register the `app:copyReport` channel.
 * @param isMainRenderer the sender check of the main window
 */
export function registerReportIpc(isMainRenderer: IsMainRenderer): void {
  ipcMain.handle("app:copyReport", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [context] = parseIpcArgs("app:copyReport", args);
    const log = await readLog(path.join(app.getPath("logs"), LOG_FILE_NAME));
    clipboard.writeText(
      buildReport({
        version: app.getVersion(),
        packaged: app.isPackaged,
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        system: `${process.platform} ${os.release()} ${process.arch}`,
        context,
        log,
        createdAt: new Date(),
      }),
    );
  });
}
