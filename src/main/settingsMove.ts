/**
 * Takes over the settings of a version that kept them in the localStorage of the main window (up to 0.21.0, D118): they go
 * into `settings.json` once per data folder. localStorage belongs to the address of a page, which was `file://` up to 0.20.0 and is
 * `glimmer://` since (D115). A hidden window reads both. The old settings stay where they are, so an older version still finds its own.
 */

import { BrowserWindow } from "electron";
import * as z from "zod";
import { errorCode } from "../core/security";
import { writeSettingsFile } from "../core/settingsFile";
import type { SettingsFiles, SettingsWriteFs } from "../core/settingsFile";
import { readStartupConfig, updateStartupConfig } from "../core/startupConfig";
import { LEGACY_ORIGIN_PAGE, SETUP_FRAME_URL } from "./appInfo";

/** The localStorage key of the settings. It has the old name of the app, "ts-turing-screen". */
export const OLD_SETTINGS_KEY = "ts-turing-screen-settings";

/** What 0.21.0 stored next to the settings once it had copied them from `file://`. */
export const COPIED_KEY = "glimmer-settings-moved";

/**
 * Stored next to the old settings once they were looked at. The start-up file says the same, but an older version that
 * runs in between drops what it does not know from it, and the old settings would replace the newer ones.
 */
export const IN_FILE_KEY = "glimmer-settings-in-file";

/** The app starts without the old settings when they take longer. */
export const SETTINGS_MOVE_MAX_MS = 5000;

/** What the move needs. */
export interface SettingsMoveOptions {
  /** The start-up config file, which remembers that it is done. */
  readonly startupFile: string;
  /** Where the settings go. */
  readonly files: SettingsFiles;
  readonly fs: SettingsWriteFs;
  /** Write what the page stored to the disk. */
  readonly flush: () => void;
  readonly log: { notice(message: string): void; warn(message: string): void };
}

/** What a page of the app finds in its localStorage: the settings, and whether each of the two keys is there. */
const FoundSchema = z.tuple([z.string().nullable(), z.boolean(), z.boolean()]);

/**
 * The code that reads one item of the localStorage of a page.
 * @param key the item key
 * @returns the expression
 */
const item = (key: string): string => `localStorage.getItem(${JSON.stringify(key)})`;

/**
 * Read the old settings.
 * @param window the hidden window; it shows a page of today's address afterwards
 * @param copied whether 0.21.0 has looked at `file://` already
 * @returns their text, null when there are none or they were taken over before
 */
async function readOldSettings(window: BrowserWindow, copied: boolean): Promise<string | null> {
  const read = (code: string): Promise<unknown> => window.webContents.executeJavaScript(code);
  let first: unknown = null;
  if (!copied) {
    await window.loadFile(LEGACY_ORIGIN_PAGE);
    first = await read(item(OLD_SETTINGS_KEY));
  }
  // Any page of the app has this address; this one has no script of its own.
  await window.loadURL(SETUP_FRAME_URL);
  const [current, wasCopied, isDone] = FoundSchema.parse(
    await read(`[${item(OLD_SETTINGS_KEY)}, ${item(COPIED_KEY)} !== null, ${item(IN_FILE_KEY)} !== null]`),
  );
  if (isDone) return null;
  // When 0.21.0 could not copy them, it has saved its defaults at today's address: the ones before count.
  return typeof first === "string" && !wasCopied ? first : current;
}

/**
 * The saved settings as an object. Which of its fields are valid is checked when the file is read.
 * @param text the text from localStorage
 * @returns the object, null when the text is damaged
 */
function parseObject(text: string): object | null {
  try {
    const raw: unknown = JSON.parse(text);
    return typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Keep the settings that are replaced, as `settings.json.replaced`: after a failed try the user may have set the app up
 * anew, and the backup only holds them until the next change.
 * @param options the files and the file system
 * @throws Error when they are there and cannot be copied: the move is tried again at the next start then
 */
async function keepReplaced(options: SettingsMoveOptions): Promise<void> {
  const { settingsFile } = options.files;
  try {
    await options.fs.copyFile(settingsFile, `${settingsFile}.replaced`);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
}

/**
 * Take over the old settings before the settings are read. Never throws: the app starts in any case.
 * @param options the files, the write to the disk and the log
 */
export async function moveSettings(options: SettingsMoveOptions): Promise<void> {
  const { startupFile, log } = options;
  const { settingsInFile, settingsMoved } = readStartupConfig(startupFile);
  if (settingsInFile) return;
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
    const text = await Promise.race([readOldSettings(window, settingsMoved), deadline]);
    const old = text === null ? null : parseObject(text);
    if (old !== null) {
      await keepReplaced(options);
      await writeSettingsFile(options.files, options.fs, old);
      log.notice("The settings of the previous version were taken over.");
    } else if (text !== null) {
      log.warn("The settings of the previous version are damaged, all defaults are used.");
    }
    // Each of the two marks is enough. Without any, the next start would put the old settings over the newer ones.
    const mark = `localStorage.setItem(${JSON.stringify(IN_FILE_KEY)}, "1")`;
    await Promise.race([window.webContents.executeJavaScript(mark), deadline]).then(
      options.flush,
      () => undefined,
    );
    updateStartupConfig(startupFile, { settingsInFile: true });
  } catch (error) {
    log.warn(`Taking over the settings of the previous version did not finish (${errorCode(error)}).`);
  } finally {
    clearTimeout(timer);
    window.destroy();
  }
}
