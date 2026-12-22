/**
 * The colours of Windows for the app: the accent colour of the user, read with
 * `systemPreferences.getAccentColor()`. The renderer asks once at startup and is told when the user
 * picks another accent colour in the Windows settings. Only the colour crosses the IPC boundary; the
 * renderer validates it again and turns it into slider positions (shared/appearance/windowColors.ts).
 */

import { ipcMain, systemPreferences } from "electron";
import { parseIpcArgs } from "../shared/ipc";
import { AccentColorSchema } from "../shared/appearance/windowColors";
import type { IsMainRenderer } from "../core/ipcAuth";

/** What the Windows colours need from main. */
export interface SystemColorsOptions {
  readonly isMainRenderer: IsMainRenderer;
  /** Send a message to the renderer of the main window (dropped when there is none). */
  readonly send: (channel: string, ...args: unknown[]) => void;
  readonly log: { warn(message: string): void };
}

/**
 * The accent colour Windows reports right now.
 * @param log where an unreadable accent colour is reported
 * @returns the colour as `RRGGBBAA`, or null when Windows gives none (or none that can be read)
 */
export function readAccentColor(log: SystemColorsOptions["log"]): string | null {
  try {
    const color: unknown = systemPreferences.getAccentColor();
    const parsed = AccentColorSchema.safeParse(color);
    return parsed.success ? parsed.data : null;
  } catch (error) {
    log.warn(`The Windows accent color could not be read: ${String(error)}`);
    return null;
  }
}

/**
 * Register the accent colour channel and the relay of its changes.
 * @param options the sender check, the way to the renderer and the logger
 */
export function registerSystemColors(options: SystemColorsOptions): void {
  ipcMain.handle("app:getAccentColor", (event, ...args: unknown[]) => {
    if (!options.isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("app:getAccentColor", args);
    return readAccentColor(options.log);
  });
  // The event carries the new colour too, but reading it again keeps one way to get and check it.
  systemPreferences.on("accent-color-changed", () => {
    options.send("system:accentColor", readAccentColor(options.log));
  });
}
