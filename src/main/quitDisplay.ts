/**
 * Turning the display off when the app quits. The renderer owns the serial connection, so the main process asks it
 * to disconnect and waits for its answer before it lets the app quit.
 */

import type { IsMainRenderer } from "../core/ipcAuth";
import type { IpcRegistrar } from "../sourcekit/host/templateSourceIpc";
import { tryParseIpcArgs } from "../shared/ipc";

/** What the release of the display needs. */
export interface QuitDisplayOptions {
  readonly ipc: Pick<IpcRegistrar, "on">;
  readonly isMainRenderer: IsMainRenderer;
  /** Whether there is a main window whose page can answer. */
  readonly hasWindow: () => boolean;
  /** Send an event to the page of the main window. */
  readonly send: (channel: string) => void;
}

/**
 * Register `app:displayReleased`, the renderer's answer to `system:quit`.
 * @param options the IPC, the sender check and the way to the page
 * @returns a function that asks the renderer to disconnect; its promise resolves with the answer (at once without a
 *          window) and has no time limit of its own
 */
export function registerQuitDisplay(options: QuitDisplayOptions): () => Promise<void> {
  const released = new Promise<void>((resolve) => {
    options.ipc.on("app:displayReleased", (event, ...args: unknown[]) => {
      if (!options.isMainRenderer(event) || !tryParseIpcArgs("app:displayReleased", args)) return;
      resolve();
    });
  });
  return () => {
    if (!options.hasWindow()) return Promise.resolve();
    options.send("system:quit");
    return released;
  };
}
