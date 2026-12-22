/**
 * The server's `IpcRegistrar`: the source modules register their channels here
 * exactly as they do on `ipcMain` in the exe, and the server calls them in its own process. The HTTP API
 * calls the same channels for the web page.
 *
 * The modules check the caller with `isMainRenderer(event)`. In the server every call comes from the server itself,
 * so it passes one fixed event ({@link SERVER_CALL}) and `isServerCall` accepts only that one.
 */

import type { IpcSenderEvent } from "../../../src/core/ipcAuth";
import type { IpcRegistrar } from "../../../src/sourcekit/host/templateSourceIpc";

type Handler = (event: IpcSenderEvent, ...args: unknown[]) => unknown;
type Listener = (event: IpcSenderEvent, ...args: unknown[]) => void;

/**
 * The event of every call the server makes, the calls of the HTTP API included (they are the server's own, after the
 * request checks). The modules read nothing from it but its identity (`isMainRenderer`); the cast stands in for
 * Electron's sender types.
 */
export const SERVER_CALL: IpcSenderEvent = Object.freeze({ sender: null, senderFrame: null });

/**
 * `isMainRenderer` of the server: only its own calls are trusted.
 * @param event the event of the call
 * @returns true for {@link SERVER_CALL}
 */
export function isServerCall(event: IpcSenderEvent): boolean {
  return event === SERVER_CALL;
}

/** Channels registered and called in one process. */
export class InProcessIpc implements IpcRegistrar {
  private readonly handlers = new Map<string, Handler>();
  private readonly listeners = new Map<string, Listener[]>();

  /**
   * Register the handler of an invoke channel (one per channel, like `ipcMain.handle`).
   * @param channel the channel
   * @param listener the handler
   * @throws Error when the channel has a handler already
   */
  handle(channel: string, listener: Handler): void {
    if (this.handlers.has(channel)) throw new Error(`A handler for "${channel}" is registered already.`);
    this.handlers.set(channel, listener);
  }

  /**
   * Register a listener of a send channel.
   * @param channel the channel
   * @param listener the listener
   */
  on(channel: string, listener: Listener): void {
    this.listeners.set(channel, [...(this.listeners.get(channel) ?? []), listener]);
  }

  /**
   * Call an invoke channel as the server.
   * @param channel the channel
   * @param args its arguments
   * @returns what the handler returns
   * @throws Error when no handler is registered, or what the handler throws
   */
  async invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    const handler = this.handlers.get(channel);
    if (!handler) throw new Error(`No handler for "${channel}".`);
    return handler(SERVER_CALL, ...args);
  }

  /**
   * Send on a channel as the server; every listener gets it.
   * @param channel the channel
   * @param args its arguments
   */
  send(channel: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(channel) ?? []) listener(SERVER_CALL, ...args);
  }
}
