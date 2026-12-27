/**
 * Takes over the settings of a version whose main window was loaded from `file://` (up to 0.20.0, D115). The settings are in
 * localStorage, which belongs to the address of a page: under `glimmer://` the window starts with an empty one. A hidden
 * window opens a page at the old address, reads them and writes them at the new one. This happens once per data folder;
 * the old settings stay where they are, so an older version still finds its own.
 */

import { BrowserWindow } from "electron";
import { errorCode } from "../core/security";
import { readStartupConfig, updateStartupConfig } from "../core/startupConfig";
import { SETTINGS_KEY } from "../shared/settings";
import { LEGACY_ORIGIN_PAGE, SETUP_FRAME_URL } from "./appInfo";

/**
 * Stored next to the settings at the new address once the old ones were copied. The settings alone do not tell: after a
 * failed try the app has saved its defaults there, and the next try must replace them.
 */
export const SETTINGS_MOVED_KEY = "glimmer-settings-moved";

/** The app starts without the old settings when they take longer. */
export const SETTINGS_MOVE_MAX_MS = 5000;

/** What the move needs. */
export interface SettingsMoveOptions {
  /** The start-up config file, which remembers that it is done. */
  readonly file: string;
  /** Write what the pages stored to the disk. */
  readonly flush: () => void;
  readonly log: { notice(message: string): void; warn(message: string): void };
}

/**
 * Copy the settings from the old address to the new one, unless that was done before.
 * @param window the hidden window
 * @returns whether they were copied
 */
async function copySettings(window: BrowserWindow): Promise<boolean> {
  const key = JSON.stringify(SETTINGS_KEY);
  const mark = JSON.stringify(SETTINGS_MOVED_KEY);
  await window.loadFile(LEGACY_ORIGIN_PAGE);
  const saved: unknown = await window.webContents.executeJavaScript(`localStorage.getItem(${key})`);
  if (typeof saved !== "string") return false;
  // Any page of the app has the new address; this one has no script of its own.
  await window.loadURL(SETUP_FRAME_URL);
  const copied: unknown = await window.webContents.executeJavaScript(`(() => {
    if (localStorage.getItem(${mark}) !== null) return false;
    localStorage.setItem(${key}, ${JSON.stringify(saved)});
    localStorage.setItem(${mark}, "1");
    return true;
  })()`);
  return copied === true;
}

/**
 * Take over the old settings before the main window reads its own. Never throws: the app starts in any case.
 * @param options the config file, the write to the disk and the log
 */
export async function moveSettings(options: SettingsMoveOptions): Promise<void> {
  const { file, flush, log } = options;
  if (readStartupConfig(file).settingsMoved) return;
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Only here: a packaged app gives file:// pages no privileges (fuse), and Chromium then refuses them localStorage.
      // The window is never shown and only opens one page of the app, which has no script, before it is destroyed.
      webSecurity: false,
    },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error("too slow"), { code: "ETIMEDOUT" })),
      SETTINGS_MOVE_MAX_MS,
    );
  });
  try {
    if (await Promise.race([copySettings(window), deadline])) {
      flush();
      log.notice("The settings of the previous version were taken over.");
    }
    updateStartupConfig(file, { settingsMoved: true });
  } catch (error) {
    log.warn(`Taking over the settings of the previous version did not finish (${errorCode(error)}).`);
  } finally {
    clearTimeout(timer);
    window.destroy();
  }
}
