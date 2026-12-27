/**
 * Writes the saved settings to the disk soon after they changed. The renderer keeps them in localStorage, and Chromium
 * writes that seconds later, after many saves in a row (a dragged slider) not even within half a minute: when the app is
 * ended hard meanwhile (Ctrl+C, a crash, a power cut), the settings would be the old ones at the next start.
 */

import type { IsMainRenderer } from "../core/ipcAuth";
import type { IpcRegistrar } from "../sourcekit/host/templateSourceIpc";
import { tryParseIpcArgs } from "../shared/ipc";

/** How long changes are collected before they are written, so that a dragged slider does not write all the time. */
export const SETTINGS_FLUSH_DELAY_MS = 1000;

/** What the writing needs. */
export interface SettingsFlushOptions {
  readonly ipc: Pick<IpcRegistrar, "on">;
  readonly isMainRenderer: IsMainRenderer;
  /** Write what the page stored to the disk. */
  readonly flush: () => void;
}

/**
 * Register `app:settingsSaved`, which the renderer sends after every save.
 * @param options the IPC, the sender check and the write
 */
export function registerSettingsFlush(options: SettingsFlushOptions): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  options.ipc.on("app:settingsSaved", (event, ...args: unknown[]) => {
    if (!options.isMainRenderer(event) || !tryParseIpcArgs("app:settingsSaved", args)) return;
    timer ??= setTimeout(() => {
      timer = null;
      options.flush();
    }, SETTINGS_FLUSH_DELAY_MS);
  });
}
