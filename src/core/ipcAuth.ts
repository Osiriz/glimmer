/**
 * The sender check every IPC handler runs first. The type lives here so each
 * IPC module can depend on it without importing main.ts.
 */

import type { SenderFrameLike } from "./security";

/** The parts of an IPC event the sender check looks at (Electron's events have them). */
export interface IpcSenderEvent {
  /** Who sent the message (Electron's `WebContents`); only ever compared, never used. */
  readonly sender: unknown;
  readonly senderFrame: SenderFrameLike | null;
}

/** True when the IPC message comes from the main window's own renderer page. */
export type IsMainRenderer = (event: IpcSenderEvent) => boolean;
