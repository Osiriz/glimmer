/**
 * The settings for the main window: it gets them once when it opens and sends what it changes (D118). The store in this process owns
 * them; the own cards are not among the changes, they are saved with their address (`customapi:change`).
 */

import type { IsMainRenderer } from "../core/ipcAuth";
import type { SettingsStore } from "../core/settingsStore";
import type { IpcRegistrar } from "../sourcekit/host/templateSourceIpc";
import { parseIpcArgs } from "../shared/ipc";
import type { AppSettings } from "../shared/settings";

/** What the channels need. */
export interface SettingsIpcOptions {
  readonly ipc: Pick<IpcRegistrar, "handle">;
  readonly isMainRenderer: IsMainRenderer;
  readonly store: Pick<SettingsStore, "get" | "update" | "idle">;
  readonly log: { warn(message: string): void };
}

/**
 * Register `settings:load` and `settings:save`.
 * @param options the IPC, the sender check, the store and the log
 */
export function registerSettingsIpc(options: SettingsIpcOptions): void {
  const { ipc, isMainRenderer, store, log } = options;

  ipc.handle("settings:load", async (event, ...args): Promise<AppSettings> => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("settings:load", args);
    // A page that is loaded again (a changed language) gets what the one before it still sent.
    await store.idle();
    return store.get();
  });

  ipc.handle("settings:save", async (event, ...args): Promise<boolean> => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [patch] = parseIpcArgs("settings:save", args);
    const result = await store.update(patch);
    if (result.ok || result.reason !== "invalid") return result.ok;
    // A text that is too long, for example: it must not keep the other fields from being saved.
    const { invalid } = result;
    log.warn(`Settings that are not valid were not saved: ${invalid.join(", ")}.`);
    const valid = Object.entries(patch).filter(([key]) => !invalid.includes(key));
    return (await store.update(Object.fromEntries(valid))).ok;
  });
}
