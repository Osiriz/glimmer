/** The IPC channels of the update check (D84): its state, the on/off choice, "Check now" and the release page. */

import type { IsMainRenderer } from "../core/ipcAuth";
import type { UpdateCheck } from "../core/updateCheck";
import { releasePageUrl } from "../shared/app/update";
import type { UpdateCheckResult, UpdateStatus } from "../shared/app/update";
import { parseIpcArgs } from "../shared/ipc";
import type { IpcRegistrar } from "../sourcekit/host/templateSourceIpc";

/** What the channels need. */
export interface UpdateIpcOptions {
  readonly ipc: Pick<IpcRegistrar, "handle">;
  readonly isMainRenderer: IsMainRenderer;
  readonly updates: Pick<UpdateCheck, "status" | "setAutomatic" | "check">;
  /** Opens an address in the user's browser. */
  readonly openExternal: (url: string) => Promise<void>;
}

/**
 * Register `update:status`, `update:setAutomatic`, `update:check` and `update:openRelease`.
 * @param options the sender check, the update check and how a page is opened
 */
export function registerUpdateIpc(options: UpdateIpcOptions): void {
  const { ipc, isMainRenderer, updates, openExternal } = options;

  ipc.handle("update:status", (event, ...args): UpdateStatus => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("update:status", args);
    return updates.status;
  });

  ipc.handle("update:setAutomatic", (event, ...args): void => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [automatic] = parseIpcArgs("update:setAutomatic", args);
    updates.setAutomatic(automatic);
  });

  ipc.handle("update:check", (event, ...args): Promise<UpdateCheckResult> => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("update:check", args);
    return updates.check();
  });

  // The page names no address: the main process opens the page of the version it found itself.
  ipc.handle("update:openRelease", async (event, ...args): Promise<void> => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("update:openRelease", args);
    const { available } = updates.status;
    if (available !== null) await openExternal(releasePageUrl(available));
  });
}
