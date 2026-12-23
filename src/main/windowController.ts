/**
 * The main window: creation and hardening, hiding to the tray, showing it
 * again and crash recovery of its renderer.
 */

import { BrowserWindow } from "electron";
import { APP_ICON_PATH, APP_NAME, PRELOAD_PATH, RENDERER_INDEX } from "./appInfo";
import { networkCause } from "../core/http";
import { redactPaths, urlScheme } from "../core/security";
import type { StartupGate } from "./startupGate";
import { hideWindow, revealWindow } from "./trayWindow";
import { MAIN_WINDOW_MIN_HEIGHT } from "./windowFit";

/** Delay before the first reload of a crashed page. */
const RELOAD_DELAY_MS = 500;
/** Longest delay between reloads while the page keeps crashing. */
const RELOAD_DELAY_MAX_MS = 30_000;
/** A crash within this time of the previous one counts as a crash loop. */
const CRASH_LOOP_WINDOW_MS = 60_000;

/** Dependencies of the window controller. */
export interface WindowControllerOptions {
  readonly gate: StartupGate;
  readonly log: {
    notice(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
}

/** Owns the single main window and its visibility state. */
export class WindowController {
  private current: BrowserWindow | null = null;
  private quitting = false;
  // The user sent the window to the tray (close button / hidden autostart).
  private hiddenToTray = false;
  // What the renderer was last told about whether the user can see the window (null = nothing yet).
  private lastVisible: boolean | null = null;
  private readonly options: WindowControllerOptions;

  /** @param options the start-up gate, logger and hooks */
  constructor(options: WindowControllerOptions) {
    this.options = options;
  }

  /** @returns the main window, or null when it was closed */
  get window(): BrowserWindow | null {
    return this.current;
  }

  /** The app is quitting: closing the window must really close it from now on. */
  markQuitting(): void {
    this.quitting = true;
  }

  /** Create the main window (hidden; shown on ready-to-show unless the start-up gate says otherwise). */
  create(): void {
    const { gate, log } = this.options;
    const window = new BrowserWindow({
      // useContentSize: width/height refer to the renderer content, so the
      // two-column layout (config, preview) fits without scrolling at the
      // default window size. The height is that of the preview column (the part
      // that is always there: 907 px measured in the running app at this width).
      // It is only the first guess: windowFit.ts measures the page once the
      // settings are applied and corrects it (a source with a tall form).
      useContentSize: true,
      width: 1180,
      height: 907,
      minWidth: 900,
      minHeight: MAIN_WINDOW_MIN_HEIGHT,
      title: APP_NAME,
      autoHideMenuBar: true,
      show: false,
      icon: APP_ICON_PATH,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        // Defense in depth: state the safe defaults explicitly so future changes
        // to a preference cannot silently lower the renderer's sandboxing.
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
        preload: PRELOAD_PATH,
      },
    });
    this.current = window;
    this.lastVisible = null;

    window.loadFile(RENDERER_INDEX).catch((error: unknown) => {
      // Electron names the file URL in the error, and with it the Windows user name.
      log.error(`Renderer could not be loaded: ${redactPaths(String(error))}`);
    });

    window.once("ready-to-show", () => {
      if (gate.onReadyToShow()) window.show();
    });

    // Keep the render loop running at full rate while the window is in the
    // background (hidden to tray / minimized). Chromium would otherwise throttle
    // setTimeout/rAF, which slows the repeat rate down.
    window.webContents.setBackgroundThrottling(false);

    // Hide instead of close to keep the Web Serial connection alive
    window.on("close", (event) => {
      if (!this.quitting) {
        event.preventDefault();
        this.moveToTray();
      }
    });

    window.on("closed", () => {
      this.current = null;
    });

    // The renderer saves work while nobody can see the window (the transfer chart
    // is not drawn then): tell it whenever the window is shown, hidden to the
    // tray, minimized or restored, and once for every (re)loaded page.
    window.on("show", () => this.emitVisibility());
    window.on("hide", () => this.emitVisibility());
    window.on("minimize", () => this.emitVisibility());
    window.on("restore", () => this.emitVisibility());
    window.webContents.on("did-finish-load", () => {
      this.lastVisible = null;
      this.emitVisibility();
    });

    // If the renderer crashes or is killed (memory pressure, GPU driver reset),
    // reload it instead of leaving a dead window in the tray. On reload the
    // renderer's module state resets, so the auto-connect (granted ports) and
    // the preview come back automatically.
    // A page that crashes again right after each reload waits twice as long
    // every time (up to 30 s), so a crash loop cannot flood the log or keep a
    // core busy; a minute without a crash starts again at the short delay.
    let reloadDelay = 0;
    let lastLossAt = Number.NEGATIVE_INFINITY;
    window.webContents.on("render-process-gone", (_event, details) => {
      if (details.reason === "clean-exit") return; // expected exit, e.g. app quit
      // A monotonic clock: a wall clock set back must not make an old crash look like a crash loop.
      const now = performance.now();
      reloadDelay =
        now - lastLossAt < CRASH_LOOP_WINDOW_MS
          ? Math.min(reloadDelay * 2, RELOAD_DELAY_MAX_MS)
          : RELOAD_DELAY_MS;
      lastLossAt = now;
      log.error(
        `Renderer lost (${details.reason}${details.exitCode ? `, exit ${details.exitCode}` : ""}) — reloading in ${reloadDelay} ms.`,
      );
      // The delay also lets Chromium finish its teardown before the reload.
      setTimeout(() => {
        if (!window.isDestroyed() && window.webContents.isCrashed()) window.webContents.reload();
      }, reloadDelay);
    });

    // The page owns the connection to the display: while it hangs, the display stands still.
    let hanging = false;
    window.on("unresponsive", () => {
      if (hanging) return;
      hanging = true;
      log.error("The main window does not respond.");
    });
    window.on("responsive", () => {
      if (!hanging) return;
      hanging = false;
      log.notice("The main window responds again.");
    });

    // Without its preload script the page cannot even reach the log.
    window.webContents.on("preload-error", (_event, _path, error) => {
      log.error(`The preload script of the main window failed (${networkCause(error) ?? "unknown"}).`);
    });

    // Never open new windows from the renderer; links are handled inside the
    // page or the website page, never as popups.
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

    // The main window only ever shows index.html. Block every navigation away
    // from it (dropped files/links, a compromised renderer): a foreign page in
    // this webContents would inherit the preload bridges. reload() after a
    // renderer crash is not a navigation and stays unaffected.
    window.webContents.on("will-navigate", (event, url) => {
      event.preventDefault();
      log.warn(`Main window navigation blocked (${urlScheme(url)}).`);
    });
  }

  /** Send the window to the tray: it is hidden for real (see trayWindow.ts). */
  moveToTray(): void {
    this.hiddenToTray = true;
    const window = this.current;
    if (!window || window.isDestroyed()) return;
    hideWindow(window);
    this.emitVisibility();
  }

  /** Bring the window back to the user (focused, fully visible); recreate it if it was closed. */
  show(): void {
    if (!this.current) this.create();
    this.hiddenToTray = false;
    if (this.current && !this.current.isDestroyed()) revealWindow(this.current);
    this.emitVisibility();
  }

  /**
   * Tell the renderer whether the user can see the window: it is shown (not hidden to the tray) and not
   * minimized. Only a change is sent.
   */
  private emitVisibility(): void {
    const window = this.current;
    if (!window || window.isDestroyed()) return;
    const visible = !this.hiddenToTray && window.isVisible() && !window.isMinimized();
    if (visible === this.lastVisible) return;
    this.lastVisible = visible;
    this.send("system:visibility", visible);
  }

  /**
   * Send a message to the renderer of the main window (dropped when there is none).
   * @param channel the IPC channel
   * @param args the message arguments
   */
  send(channel: string, ...args: unknown[]): void {
    this.current?.webContents.send(channel, ...args);
  }
}
