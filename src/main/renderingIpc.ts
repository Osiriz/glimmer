/**
 * The choice between hardware and software rendering (settings dialog): which one is saved, which
 * one this run uses, saving a new choice and the restart that applies it. Chromium fixes the choice
 * when the app starts, so a change can only take effect after a restart.
 */

import type { IpcRegistrar } from "../sourcekit/host/templateSourceIpc";
import type { IsMainRenderer } from "../core/ipcAuth";
import { readStartupConfig, writeStartupConfig } from "./startupConfig";
import type { StartupFs } from "./startupConfig";
import { parseIpcArgs } from "../shared/ipc";
import type { RenderingStatus } from "../shared/app/rendering";

/** What the channels need. */
export interface RenderingIpcOptions {
  readonly ipc: Pick<IpcRegistrar, "handle">;
  readonly isMainRenderer: IsMainRenderer;
  /** Absolute path of the start-up config file. */
  readonly file: string;
  /** Whether this run started in software rendering. */
  readonly running: boolean;
  /** Quit and start the app again. */
  readonly restart: () => void;
  /** The file system (default: the real one). */
  readonly fs?: StartupFs;
}

/**
 * Register `app:getRendering`, `app:setSoftwareRendering` and `app:restart`.
 * @param options the sender check, the config file and the restart action
 */
export function registerRenderingIpc(options: RenderingIpcOptions): void {
  const { ipc, isMainRenderer, file, running, restart } = options;
  const fsApi = options.fs;

  ipc.handle("app:getRendering", (event, ...args): RenderingStatus => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("app:getRendering", args);
    return { saved: readStartupConfig(file, fsApi).softwareRendering, running };
  });

  ipc.handle("app:setSoftwareRendering", (event, ...args): void => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [softwareRendering] = parseIpcArgs("app:setSoftwareRendering", args);
    try {
      writeStartupConfig(file, { ...readStartupConfig(file, fsApi), softwareRendering }, fsApi);
    } catch {
      // The system's message names the path (and with it the user name): it must not reach the log.
      throw new Error("The choice could not be saved.");
    }
  });

  ipc.handle("app:restart", (event, ...args): void => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("app:restart", args);
    restart();
  });
}
