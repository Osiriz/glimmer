/**
 * Reactions to operating-system events: sleep/resume and display changes.
 */

import { powerMonitor, screen } from "electron";
import type { BrowserWindow } from "electron";

/** Debounce of the display-change handler: the display needs a moment to settle. */
const DISPLAY_KICK_DELAY_MS = 1500;

/** What the system-event handlers act on. */
export interface SystemEventsOptions {
  readonly getMainWindow: () => BrowserWindow | null;
  /** Called on resume, before the renderer is told (refresh the polling sources). */
  readonly onResume: () => void;
  /** Wake the compositor surfaces of the views owned by main. */
  readonly invalidateViews: () => void;
  readonly log: { notice(message: string): void };
}

/**
 * Windows sleep/wake: on suspend, tell the renderer to drop the serial session
 * cleanly (the USB link may be torn down by the OS); on resume, ask it to
 * re-connect. If the renderer is gone, the reload path covers it.
 * @param options the window accessor, resume hook and logger
 */
export function registerPowerEvents(options: SystemEventsOptions): void {
  powerMonitor.on("suspend", () => {
    options.log.notice("System suspend — releasing the serial connection.");
    options.getMainWindow()?.webContents.send("system:suspend");
  });
  powerMonitor.on("resume", () => {
    options.log.notice("System resume — restoring the connection.");
    try {
      options.onResume();
    } finally {
      // A source that throws on its refresh must not keep the display from reconnecting.
      options.getMainWindow()?.webContents.send("system:resume");
    }
  });
}

/**
 * Exclusive fullscreen (e.g. a game) switches the display mode and fully
 * occludes this window, so Chromium pauses its compositor. When the game exits
 * and the mode switches back, that compositor can stay frozen: the preview and
 * the view captures stall until the window is clicked or focused. Detect the
 * mode change and kick the compositor, so the rendering resumes without any
 * user action.
 * @param options the window accessor and the views to wake
 */
export function registerDisplayChangeKick(options: SystemEventsOptions): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const kick = (): void => {
    if (timer) clearTimeout(timer);
    // Debounce: exclusive fullscreen fires enter + exit mode changes.
    timer = setTimeout(() => {
      timer = null;
      const window = options.getMainWindow();
      if (!window || window.isDestroyed()) return;
      // Force a repaint to wake a frozen compositor, then tell the renderer
      // to re-capture the views and re-submit the scene to the device.
      window.webContents.invalidate();
      options.invalidateViews();
      window.webContents.send("display:changed");
    }, DISPLAY_KICK_DELAY_MS);
  };
  screen.on("display-metrics-changed", kick);
  screen.on("display-added", kick);
  screen.on("display-removed", kick);
}
