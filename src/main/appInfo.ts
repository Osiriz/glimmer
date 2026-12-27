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

/** The directory with the bundles and the pages. */
export const APP_DIR = __dirname;

/** The scheme and host of the app's own pages (appProtocol.ts). */
export const APP_SCHEME = "glimmer";
export const APP_HOST = "app";

/** The in-memory session of the card pages. */
export const TEMPLATE_PARTITION = "turing-template";

/**
 * The address of one of the app's own pages.
 * @param folder its folder in the bundle directory
 * @returns the address of its index.html
 */
function pageUrl(folder: string): string {
  return `${APP_SCHEME}://${APP_HOST}/${folder}/index.html`;
}

/** The only page the main window ever shows; IPC senders are checked against it. */
export const RENDERER_URL = pageUrl("renderer");

/** Absolute path of the sandboxed preload script of the main window. */
export const PRELOAD_PATH = path.join(__dirname, "preload.js");

/** Absolute path of the sandboxed preload script of the template views. */
export const TEMPLATE_PRELOAD_PATH = path.join(__dirname, "templatePreload.js");

/** The frame page of the website's setup window (D55); its IPC sender is checked against it. */
export const SETUP_FRAME_URL = pageUrl("setupFrame");

/**
 * The same page as a file, only to reach what versions up to 0.20.0 stored under `file://` (settingsMove.ts). Chromium
 * cannot open it inside the app archive, so electron-builder keeps this folder outside (`asarUnpack`).
 */
export const LEGACY_ORIGIN_PAGE = path.join(
  APP_DIR.replace(/app\.asar(?=[\\/])/, "app.asar.unpacked"),
  "setupFrame",
  "index.html",
);

/** Absolute path of the sandboxed preload script of that frame page. */
export const SETUP_FRAME_PRELOAD_PATH = path.join(__dirname, "setupFramePreload.js");

/**
 * The address of a content source's template page.
 * @param directory the template directory name below `templates/`
 * @returns the address of its index.html
 */
export function templateUrl(directory: string): string {
  return pageUrl(`templates/${directory}`);
}
