/**
 * The environment of the platform-neutral source modules (`host/ipc.ts`, D64): where the
 * channels are registered, how requests go out, how secrets are encrypted and where they are stored. The exe passes
 * Electron's (electronSourceEnvironment.ts), the Docker variant its own, so a source module imports nothing from
 * `electron` and its validation exists once.
 *
 * Electron-free on purpose: only types.
 */

import type { GatewaySocket } from "./gatewaySocket";
import type { FetchLike } from "../../core/http";
import type { SafeStorageLike } from "../../core/keyStore";
import type { SettingsStore } from "../../core/settingsStore";
import type { IpcRegistrar } from "./templateSourceIpc";

/** A file type filter of a pick request. */
export interface PathPickFilter {
  readonly name: string;
  /** Extensions without the dot; `*` for all files. */
  readonly extensions: readonly string[];
}

/** A request to let the user pick a file or a folder (their explicit choice). */
export interface PathPickRequest {
  readonly kind: "file" | "folder";
  /** Title of the dialog. */
  readonly title: string;
  /** Where the dialog opens; a file there is preselected. */
  readonly defaultPath?: string;
  /** File type filters; the first one is active. */
  readonly filters?: readonly PathPickFilter[];
}

/** What a source module may do with the settings: read them, and change the own cards. */
export type SourceSettings = Pick<SettingsStore, "get" | "update" | "kept" | "dropKept">;

/** What a source module needs from its platform. */
export interface SourceEnvironment {
  /** Where the channels are registered (`ipcMain` in the exe). */
  readonly ipc: IpcRegistrar;
  /** Outgoing requests of the services (`net.fetch` in the exe, so system proxy settings apply). */
  readonly fetchFn: FetchLike;
  /** Opens a WebSocket for the Discord gateway (`net.WebSocket` in the exe, so system proxy settings apply). */
  readonly openWebSocket: (url: string) => GatewaySocket;
  /** Encryption of the stored secrets (Electron's `safeStorage` in the exe). */
  readonly safeStorage: SafeStorageLike;
  /** Absolute path of the folder the secrets are stored in (`userData` in the exe). */
  readonly dataDir: string;
  /** The settings, for the own cards: they are saved together with their address. */
  readonly settings: SourceSettings;
  /**
   * Whether a source may ask this machine itself at an address the user typed: yes in the exe, where the user sits at
   * it, no on a server whose page others can open.
   */
  readonly allowLoopback: boolean;
  /** Whether the connected display is round now: a round view may show more than the chosen cards. */
  readonly isRound?: (() => boolean) | undefined;
  /**
   * Lets the user pick a file or a folder (a dialog on the main window in the exe); resolves to its path, or null
   * when the user cancelled or there is no window. Left out where no such dialog exists (the Docker variant).
   */
  readonly pickPath?: (request: PathPickRequest) => Promise<string | null>;
}
