/**
 * Fixed names and paths of the app. The main process is bundled into one file
 * (`dist/main.js`), so `__dirname` is the `dist` directory for every module.
 */

import * as path from "node:path";

/** Product name: window title, tray tooltip, log file name. */
export const APP_NAME = "Glimmer";

/** File name of the log file (in the logs directory of Electron). */
export const LOG_FILE_NAME = `${APP_NAME}.log`;

/** Directory of the app's static assets. */
const ASSETS_DIR = path.join(__dirname, "..", "assets");

/** The one app icon: window title bar/taskbar and tray (multi-size ICO generated from app-icon.svg by `npm run build:icons`, in the default app colors). */
export const APP_ICON_PATH = path.join(ASSETS_DIR, "app-icon.ico");

/** The only page the main window ever shows; IPC senders are checked against it. */
export const RENDERER_INDEX = path.join(__dirname, "renderer", "index.html");

/** Absolute path of the sandboxed preload script of the main window. */
export const PRELOAD_PATH = path.join(__dirname, "preload.js");

/** Absolute path of the sandboxed preload script of the template views. */
export const TEMPLATE_PRELOAD_PATH = path.join(__dirname, "templatePreload.js");

/** The frame page of the website's setup window (D55); its IPC sender is checked against it. */
export const SETUP_FRAME_INDEX = path.join(__dirname, "setupFrame", "index.html");

/** Absolute path of the sandboxed preload script of that frame page. */
export const SETUP_FRAME_PRELOAD_PATH = path.join(__dirname, "setupFramePreload.js");

/**
 * Absolute path of a content source's template page.
 * @param directory the template directory name below `templates/`
 * @returns the path of its index.html
 */
export function templateIndexPath(directory: string): string {
  return path.join(__dirname, "templates", directory, "index.html");
}
