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
import type { SettingsStore } from "../core/settingsStore";
import { errorCode } from "../core/security";
import { parseIpcArgs } from "../shared/ipc";
import { buildReport, reportSettingsOf } from "../shared/diagnostics/report";

/**
 * Read a log file. A missing file is normal; one that cannot be read is named in the report, or it would look like a
 * log without problems.
 * @param file absolute path of the log file
 * @returns the text (null without one) and the error code (null when there was none)
 */
async function readLog(file: string): Promise<{ text: string | null; error: string | null }> {
  try {
    return { text: await fs.readFile(file, "utf8"), error: null };
  } catch (error) {
    const code = errorCode(error);
    return { text: null, error: code === "ENOENT" ? null : code };
  }
}

/**
 * Register the `app:copyReport` channel.
 * @param isMainRenderer the sender check of the main window
 * @param store the settings, a part of which the report names
 */
export function registerReportIpc(isMainRenderer: IsMainRenderer, store: Pick<SettingsStore, "get">): void {
  ipcMain.handle("app:copyReport", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [context] = parseIpcArgs("app:copyReport", args);
    const file = path.join(app.getPath("logs"), LOG_FILE_NAME);
    // The older file fills the report up right after a rotation, when the current one has only a few lines.
    const [older, current] = await Promise.all([readLog(`${file}.1`), readLog(file)]);
    const texts = [older.text, current.text].filter((text) => text !== null);
    clipboard.writeText(
      buildReport({
        version: app.getVersion(),
        variant: app.isPackaged ? "installed" : "development build",
        runtime: `Electron ${process.versions.electron}, Chromium ${process.versions.chrome}, Node ${process.versions.node}`,
        system: `${process.platform} ${os.release()} ${process.arch}`,
        context,
        settings: reportSettingsOf(store.get()),
        log: texts.length === 0 ? null : texts.join("\n"),
        logError: current.error,
        createdAt: new Date(),
      }),
    );
  });
}
