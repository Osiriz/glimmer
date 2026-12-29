/**
 * The problem report: collects the facts of the app (version, system, end of the log file) and puts the text on
 * the clipboard. The report is not sent anywhere; the person pastes it where they want. On request the browser opens
 * the issue form, filled with the variant and the display name.
 */

import { app, clipboard, ipcMain, shell } from "electron";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { LOG_FILE_NAME } from "./appInfo";
import type { IsMainRenderer } from "../core/ipcAuth";
import type { SettingsStore } from "../core/settingsStore";
import { errorCode } from "../core/security";
import { parseIpcArgs } from "../shared/ipc";
import { displayName } from "../shared/diagnostics/displayFacts";
import { issueUrl } from "../shared/diagnostics/issueUrl";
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
 * Register the `app:copyReport` and `app:openIssue` channels.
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
  ipcMain.handle("app:openIssue", async (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [context] = parseIpcArgs("app:openIssue", args);
    await shell.openExternal(
      issueUrl({ variant: "Windows app", display: displayName(context.facts.display) }),
    );
  });
}
