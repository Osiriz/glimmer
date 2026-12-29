/**
 * Entry point of the main process: the composition root. It only wires the
 * modules in `src/main/` together; each concern (window, tray, website view,
 * gallery, content sources, autostart, system events) lives in its own module.
 */

import { app, dialog, ipcMain, session, shell } from "electron";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { isAutostartLaunch, runAutostartFlow } from "./main/autostart";
import { registerContentSources } from "./main/contentSources";
import { electronSourceEnvironment } from "./main/electronSourceEnvironment";
import { registerExternalLinksIpc } from "./main/externalLinks";
import { portableExecutable, usePortableData } from "./main/portableData";
import { registerProcessHealth } from "./main/processHealth";
import { registerReportIpc } from "./main/report";
import { registerGalleryIpc } from "./main/galleryIpc";
import { LanguageService, registerLanguageIpc } from "./main/language";
import { registerQuitDisplay } from "./main/quitDisplay";
import { registerRenderingIpc } from "./main/renderingIpc";
import { loadSettings, settingsFiles } from "./core/settingsFile";
import { SettingsStore } from "./core/settingsStore";
import { readStartupConfig } from "./core/startupConfig";
import { UpdateCheck } from "./core/updateCheck";
import { setupLogging } from "./main/logging";
import { deleteRemovedSourceFiles } from "./core/removedSources";
import { isMainRenderer as isMainRendererFor } from "./main/rendererAuth";
import { isTrustedRendererFrame, redactPaths } from "./core/security";
import type { IpcSenderEvent } from "./core/ipcAuth";
import { RENDERER_URL } from "./main/appInfo";
import { registerAppScheme, serveAppPages } from "./main/appProtocol";
import {
  applyMainSessionPolicy,
  applyWebsiteSessionPolicy,
  refuseClientCertificates,
} from "./main/sessionPolicy";
import { registerSettingsIpc } from "./main/settingsIpc";
import { moveSettings } from "./main/settingsMove";
import { StartupGate } from "./main/startupGate";
import { registerSystemColors } from "./main/systemColors";
import { registerDisplayChangeKick, registerPowerEvents } from "./main/systemEvents";
import { TrayController } from "./main/trayController";
import { registerUpdateIpc } from "./main/updateIpc";
import { registerViewLayoutIpc } from "./main/viewLayout";
import { registerWebsiteIpc, WebsiteViewHost } from "./main/websiteView";
import { WindowController } from "./main/windowController";
import { registerWindowFit } from "./main/windowFit";
import { Logger } from "./shared/diagnostics/logger";
import { t } from "./shared/i18n/translate";
import { STARTUP_CONFIG_FILE } from "./shared/app/startupConfig";
import { releasePageUrl } from "./shared/app/update";

// The app's own pages are loaded from glimmer:// instead of file:// (D115). Must be called before app.ready().
registerAppScheme();

// Portable build: keep all data in a folder next to the executable instead of %APPDATA% (D58).
//
// Why first: every path the app reads or writes (the start-up file below, the secrets, the log, what the pages
// store) is asked from `app` later and follows what is set here; the web storage folder must be set before app.ready().
// Outside a portable run (installer, development) nothing changes.
const portableDataDir = usePortableData(app);

// Disable the Chromium HTTP disk cache and the GPU shader disk cache.
//
// Why: the app only reads local files and an offscreen website page; a persisted
// on-disk cache provides no functional benefit here. On Windows the disk
// cache files live under %APPDATA%\Glimmer and can briefly be
// locked by a second instance (which Chromium still initializes before the
// single-instance lock takes effect), an antivirus, or a file indexer. Those
// locks surface as harmless-but-noisy
//   "Unable to move the cache: Zugriff verweigert (0x5)"
//   "Gpu Cache Creation failed: -2"
// at startup. Turning the disk caches off removes that failure class
// entirely; Chromium keeps an in-memory cache for the session.
// Must be set before app.ready(), hence at the top of the module.
app.commandLine.appendSwitch("disk-cache-size", "0");
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");

// Keep rendering while the window is covered, in the background or unfocused.
//
// Why: until D54 the display content was captured from the main window (native
// website/card views). Chromium on Windows marks a window as occluded when other
// windows cover it (the tray "ghost" window of that time; a window shown at login
// is not focused and ends up behind other windows). An occluded window is treated
// as hidden: no frames, so a screen switched from the tray stayed black until the
// user focused the window. The cards and the website now render offscreen; the
// switches stay because the canvas modes and the send loop run in the main window
// and nobody re-checked them without the switches.
// setBackgroundThrottling(false) does NOT cover this, it only affects timers.
// Do not remove these switches (see D33). Must be set before app.ready().
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");

// Software rendering (settings dialog): no hardware acceleration, so Chromium runs without its GPU
// process, which saves memory at the price of some processor load. Chromium fixes this when the app
// starts, so the choice is read here from a small file of its own (the settings of the renderer are
// not reachable yet). Without a readable, valid file the app starts with hardware acceleration, as
// it always did. Must be called before app.ready().
const startupConfigFile = path.join(app.getPath("userData"), STARTUP_CONFIG_FILE);
let startupConfigProblem: string | null = null;
const { softwareRendering } = readStartupConfig(
  startupConfigFile,
  undefined,
  (code) => (startupConfigProblem = code),
);
if (softwareRendering) app.disableHardwareAcceleration();

// Level-based logger: the renderer forwards its records over IPC, the main
// process persists warn/error entries to a log file and mirrors everything to
// the console during development.
const logger = new Logger();

/**
 * A thrown value for the log, with its stack and without file paths.
 * @param error the thrown value
 * @returns the text
 */
function stackOf(error: unknown): string {
  return redactPaths(error instanceof Error ? (error.stack ?? error.message) : String(error));
}

// Last-resort logging for promise rejections nobody awaited. Without this they
// only reach a (possibly detached) console and are lost in packaged builds.
process.on("unhandledRejection", (reason) => {
  logger.error(`Unhandled promise rejection (main): ${stackOf(reason)}`);
});

// A synchronous exception nobody caught (an event callback of the main process). Without this handler Electron
// shows a modal error dialog, also while the app runs hidden in the tray, and nothing reaches the log. The tray
// app keeps running instead. The stack is logged without its file paths: they
// contain the Windows user name, and the log is handed on by "Copy report".
process.on("uncaughtException", (error) => {
  logger.error(`Uncaught exception (main): ${stackOf(error)}`);
});

/** Longest wait before the app quits: for the sources' clean-up (the Pi-hole logout has 3 s of its own) and for the
 *  display, which first finishes the running frame and one that waits (about 2.3 s each when they are full). */
const QUIT_CLEANUP_MAX_MS = 8000;

// Set by start(); a second instance launched before that has nothing to focus yet.
let mainWindows: WindowController | null = null;

// Waits until the log file is written; set once logging is set up.
let flushLog: () => Promise<void> = () => Promise.resolve();

/** The one line every start leaves in the log: which version wrote the lines after it, and on what. */
function logStart(): void {
  let build = app.isPackaged ? "installed" : "development";
  if (portableExecutable(process.env) !== null) {
    build = portableDataDir === null ? "portable, its folder cannot be written to" : "portable";
  }
  logger.notice(
    `Glimmer ${app.getVersion()} started (${build}), Electron ${process.versions.electron}, ` +
      `${process.platform} ${os.release()} ${process.arch}, ${softwareRendering ? "software" : "hardware"} rendering.`,
  );
  if (startupConfigProblem !== null) {
    logger.warn(
      `The start-up choices could not be read (${startupConfigProblem}); this run uses the defaults.`,
    );
  }
}

/**
 * The app could not start: log why, tell the user and exit. Kept running, it would have no window or tray icon and
 * hold the single-instance lock, so that no later start could work either.
 * @param error what went wrong
 */
async function failStart(error: unknown): Promise<void> {
  logger.error(`App start failed: ${stackOf(error)}`);
  // Before the dialog: it blocks this process until it is closed.
  await flushLog();
  dialog.showErrorBox(t("error.startTitle"), t("error.startText", { folder: app.getPath("logs") }));
  app.exit(1);
}

/**
 * Read the settings, after those of a version that kept them in the window were taken over.
 * @returns the store that owns them from now on, and whether somebody has set the app up before
 */
async function openSettings(): Promise<{ store: SettingsStore; complete: boolean }> {
  const files = settingsFiles(app.getPath("userData"));
  await moveSettings({
    startupFile: startupConfigFile,
    files,
    fs,
    flush: () => session.defaultSession.flushStorageData(),
    log: logger,
  });
  const initial = await loadSettings({ files, fs, log: logger });
  const store = new SettingsStore({ initial, files, fs, log: logger, now: Date.now });
  return { store, complete: initial.complete };
}

/** Wire the app together once Electron is ready. */
async function start(): Promise<void> {
  // Every IPC channel must pass this check so no other webContents (website
  // view, future windows) and no foreign page loaded into the main window can
  // drive privileged handlers.
  const isMainRenderer = (event: IpcSenderEvent): boolean =>
    isMainRendererFor(windows.window, event.sender) &&
    isTrustedRendererFrame(event.senderFrame, RENDERER_URL);

  // First of all: what goes wrong below must reach the log file.
  flushLog = setupLogging(logger, isMainRenderer);
  logStart();
  registerProcessHealth(app, logger);
  serveAppPages();

  const gate = new StartupGate();
  const website = new WebsiteViewHost({ getMainWindow: () => windows.window, log: logger });

  const windows: WindowController = new WindowController({ gate, log: logger });
  const tray = new TrayController(windows, isMainRenderer);

  // The language is known before any window or menu exists: the texts of the main process (tray menu, dialogs,
  // messages) and the page both start in it. A changed choice rebuilds the tray menu and reloads the window.
  registerLanguageIpc({
    ipc: ipcMain,
    isMainRenderer,
    service: new LanguageService({
      file: startupConfigFile,
      systemLanguages: () => app.getPreferredSystemLanguages(),
    }),
    onChanged: () => {
      tray.refresh();
      windows.window?.webContents.reload();
    },
  });

  applyMainSessionPolicy(() => windows.window?.webContents ?? null);
  applyWebsiteSessionPolicy();
  refuseClientCertificates();

  // The settings come before everything that reads them: the sources and the window.
  const { store, complete: settingsComplete } = await openSettings();
  registerSettingsIpc({ ipc: ipcMain, isMainRenderer, store, log: logger });

  void deleteRemovedSourceFiles(app.getPath("userData"), fs, logger);
  registerExternalLinksIpc(isMainRenderer);
  registerReportIpc(isMainRenderer, store);
  registerSystemColors({
    isMainRenderer,
    send: (channel, ...args) => windows.send(channel, ...args),
    log: logger,
  });
  registerWebsiteIpc(website, isMainRenderer);
  registerViewLayoutIpc(isMainRenderer);
  // One platform environment for every source module: Electron's IPC, network, safeStorage, data folder, dialog.
  const sourceEnvironment = electronSourceEnvironment(() => windows.window, store);
  registerGalleryIpc(isMainRenderer, sourceEnvironment, logger);
  const sources = registerContentSources({
    isMainRenderer,
    getMainWindow: () => windows.window,
    log: logger,
    env: sourceEnvironment,
  });
  const turnDisplayOff = registerQuitDisplay({
    ipc: ipcMain,
    isMainRenderer,
    hasWindow: () => windows.window !== null,
    send: (channel) => windows.send(channel),
  });
  // Before the app quits, the display is turned off and the sources clean up: the Pi-hole logout frees its session seat (Pi-hole has only a
  // few). The quit waits for that once, and never longer than QUIT_CLEANUP_MAX_MS: a clean-up that hangs must
  // not keep the app from quitting.
  let sourcesStopped = false;
  app.on("before-quit", (event) => {
    if (sourcesStopped) return;
    sourcesStopped = true;
    event.preventDefault();
    const pending = new Set(["the content sources", "the display", "the settings"]);
    const cleanUp = Promise.all([
      sources.stopAll().then(() => pending.delete("the content sources")),
      turnDisplayOff()
        .then(() => pending.delete("the display"))
        // The window answers after it has sent its last changes.
        .then(() => store.idle())
        .then(() => pending.delete("the settings")),
    ]);
    const deadline = new Promise<void>((resolve) => setTimeout(resolve, QUIT_CLEANUP_MAX_MS));
    void Promise.race([cleanUp, deadline])
      .then(() => {
        if (pending.size === 0) return undefined;
        logger.warn(
          `Quitting after ${QUIT_CLEANUP_MAX_MS / 1000} s without waiting any longer for ${[...pending].join(" and ")}.`,
        );
        return flushLog();
      })
      .finally(() => app.quit());
  });

  registerWindowFit({ isMainRenderer, getWindow: () => windows.window, log: logger });
  registerRenderingIpc({
    ipc: ipcMain,
    isMainRenderer,
    file: startupConfigFile,
    running: softwareRendering,
    restart: () => {
      windows.markQuitting();
      // The restart is the user's own action: the window comes up, even if this run was an autostart.
      app.relaunch({ args: process.argv.slice(1).filter((argument) => argument !== "--start-minimized") });
      app.quit();
    },
  });
  // A newer version is offered in the tray menu and in the window; nothing is downloaded (D84).
  const updates = new UpdateCheck({
    file: startupConfigFile,
    currentVersion: app.getVersion(),
    fetchFn: sourceEnvironment.fetchFn,
    onAvailable: (version) => {
      tray.showUpdate(version, () => void shell.openExternal(releasePageUrl(version)));
      windows.send("update:available");
    },
    log: logger,
  });
  registerUpdateIpc({
    ipc: ipcMain,
    isMainRenderer,
    updates,
    openExternal: (url) => shell.openExternal(url),
  });
  windows.create();
  // Only now: a second start of the app shows the window, and would create one of its own before.
  mainWindows = windows;
  tray.setup();
  // A development build only checks on request.
  if (app.isPackaged) updates.start();

  const systemEvents = {
    getMainWindow: () => windows.window,
    onResume: () => sources.refreshSoon(),
    invalidateViews: () => {
      website.invalidate();
      sources.invalidate();
    },
    log: logger,
  };
  registerPowerEvents(systemEvents);
  registerDisplayChangeKick(systemEvents);

  // When started at login, keep the window hidden in the tray as long as the
  // user has already configured the app. A manual start shows the window at once.
  if (isAutostartLaunch()) {
    runAutostartFlow({
      gate,
      isMainRenderer,
      settingsComplete,
      hideWindow: () => windows.moveToTray(),
      showWindow: () => windows.show(),
      log: logger,
    });
  }
}

// Single instance: a second launch only focuses the existing window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    mainWindows?.show();
  });

  app.whenReady().then(start).catch(failStart);

  app.on("window-all-closed", () => {
    // Keep running in the tray on Windows/Linux (do not quit).
    if (process.platform === "darwin") app.quit();
  });
}
