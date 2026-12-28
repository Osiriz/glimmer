/**
 * Autostart (login item) handling: toggling it, recognising a launch at login
 * and the start-up flow that keeps an already configured app hidden in the tray.
 */

import { app, ipcMain } from "electron";
import type { IsMainRenderer } from "../core/ipcAuth";
import { portableExecutable } from "./portableData";
import type { StartupGate } from "./startupGate";
import { tryParseIpcArgs } from "../shared/ipc";

/** Extra argument of the login entry, so a launch at login can be told apart from a manual start. */
const START_MINIMIZED_ARG = "--start-minimized";

/** How long to wait for the page before showing the window. */
const PAGE_READY_TIMEOUT_MS = 10_000;

/**
 * The login item of this run: the executable and its arguments. Electron compares both when it is asked whether
 * the item exists, so registering and asking must use the same values.
 * @returns the executable path and the arguments of the login item
 */
function loginItem(): { path: string; args: string[] } {
  // In dev (unpackaged) we must pass the app path as arg; packaged apps just
  // need the exe. Always append START_MINIMIZED_ARG so a login-time launch can
  // be distinguished from a manual start.
  const args = app.isPackaged ? [START_MINIMIZED_ARG] : [app.getAppPath(), START_MINIMIZED_ARG];
  // The portable build runs from a temporary copy that is deleted on exit (D58): the login item must name the
  // executable the user started.
  return { path: portableExecutable(process.env) ?? process.execPath, args };
}

/**
 * Turn the login item on or off.
 * @param enable true to start the app at login
 */
export function setAutostart(enable: boolean): void {
  app.setLoginItemSettings({ openAtLogin: enable, ...loginItem() });
}

/** @returns true when the login item is registered */
export function isAutostartEnabled(): boolean {
  return app.getLoginItemSettings(loginItem()).openAtLogin;
}

/**
 * True when this run was started automatically at login. On all platforms the
 * login entry we register passes START_MINIMIZED_ARG; on macOS additionally
 * honor login items opened by the system (wasOpenedAtLogin).
 * @returns true when this launch came from the login/autostart entry
 */
export function isAutostartLaunch(): boolean {
  if (process.argv.includes(START_MINIMIZED_ARG)) return true;
  if (process.platform === "darwin") {
    return app.getLoginItemSettings().wasOpenedAtLogin === true;
  }
  return false;
}

/** What the autostart flow may do with the window. */
export interface AutostartFlowOptions {
  readonly gate: StartupGate;
  readonly isMainRenderer: IsMainRenderer;
  /** Whether somebody has set the app up before. */
  readonly settingsComplete: boolean;
  /** Send the window to the tray (settings complete). */
  readonly hideWindow: () => void;
  /** Reveal the window (first run, or the page never became ready). */
  readonly showWindow: () => void;
  readonly log: { warn(message: string): void };
}

/**
 * Keep the window hidden in the tray while the user has already configured the
 * app. Only if settings are missing (first run) is the window revealed for
 * setup. Call this only for a launch at login.
 * @param options the gate, what is known about the settings and the window actions
 */
export function runAutostartFlow(options: AutostartFlowOptions): void {
  const { gate } = options;
  gate.beginDeciding();

  // Safety net: if the renderer never reports (e.g. renderer error), reveal
  // the window after a timeout instead of leaving the app invisible.
  const timer = setTimeout(() => {
    options.log.warn(
      `The page did not get ready within ${PAGE_READY_TIMEOUT_MS / 1000} s — showing the window.`,
    );
    gate.giveUp();
    options.showWindow();
  }, PAGE_READY_TIMEOUT_MS);

  // Not ipcMain.once: an unauthorized or malformed message must not use up the
  // one-shot listener before the real renderer reports.
  function onSettingsReady(event: Electron.IpcMainEvent, ...args: unknown[]): void {
    if (!options.isMainRenderer(event)) return;
    if (!tryParseIpcArgs("app:settings-ready", args)) return;
    ipcMain.removeListener("app:settings-ready", onSettingsReady);
    clearTimeout(timer);
    const action = gate.settle(options.settingsComplete);
    if (action === "hide") options.hideWindow();
    else if (action === "show") options.showWindow();
    // "wait": ready-to-show reveals the window.
  }
  ipcMain.on("app:settings-ready", onSettingsReady);
}
