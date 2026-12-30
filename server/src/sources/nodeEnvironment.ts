/**
 * The `SourceEnvironment` of the server: what the source modules get instead of
 * Electron. Node's own `fetch` and `WebSocket` take the place of `net.fetch` and `net.WebSocket`; there is
 * no file dialog (`pickPath` is left out).
 *
 * The secrets are encrypted by the file-based store of `secrets/fileSafeStorage.ts` (D67).
 */

import type { SafeStorageLike } from "../../../src/core/keyStore";
import type { SourceEnvironment, SourceSettings } from "../../../src/sourcekit/host/sourceEnvironment";
import type { InProcessIpc } from "./inProcessIpc";

/** What the environment is built from. */
export interface NodeEnvironmentOptions {
  readonly ipc: InProcessIpc;
  /** The data folder (`DATA_DIR`). */
  readonly dataDir: string;
  /** The encryption of the stored secrets (the file-based one, D67). */
  readonly safeStorage: SafeStorageLike;
  readonly settings: SourceSettings;
  /** The display, for the sources that fetch more for a round one. */
  readonly display?: { readonly capabilities?: { readonly round?: true } };
}

/**
 * Build the environment of the source modules.
 * @param options the registrar, the data folder and the settings
 * @returns the environment
 */
export function nodeSourceEnvironment(options: NodeEnvironmentOptions): SourceEnvironment {
  return {
    ipc: options.ipc,
    fetchFn: (url, init) => fetch(url, init),
    openWebSocket: (url) => new WebSocket(url),
    safeStorage: options.safeStorage,
    dataDir: options.dataDir,
    settings: options.settings,
    allowLoopback: false,
    isRound: () => options.display?.capabilities?.round === true,
  };
}
