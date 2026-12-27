/**
 * The calls of a card source to the main process, over the one bridge of the preload script (`window.cardSources`).
 * A source puts its own together in its `options/bridge.ts`: the common ones from here plus its special ones, whose
 * arguments are typed by the schemas of its `ipc.ts`.
 */

import type { IpcArgs, IpcChannel, SourceChannel } from "../../shared/ipc";
import type { TemplateMode } from "../../sources/names";
import type { SecretCall } from "../form/check";

/** The sources with a stored key, token, password or login. */
type SecretSource = IpcChannel extends infer C ? (C extends `${infer S}:saveSecret` ? S : never) : never;

/**
 * Call a channel of a source.
 * @param channel the channel
 * @param args its arguments
 * @returns the answer; unvalidated IPC data (parse it)
 */
export function invokeSource<C extends SourceChannel>(channel: C, ...args: IpcArgs<C>): Promise<unknown> {
  return window.cardSources.invoke(channel, ...args);
}

/**
 * Store a secret the check of a form let pass.
 * @param call the channel and what was typed
 * @returns resolves once it is stored
 */
export function storeSecret(call: SecretCall): Promise<unknown> {
  return window.cardSources.invoke(call.channel, ...call.args);
}

/**
 * Ask a source something for its form.
 * @param channel the channel
 * @param args its arguments
 * @returns the answer; unvalidated IPC data (parse it)
 */
export function askSource(channel: IpcChannel, args: readonly unknown[]): Promise<unknown> {
  return window.cardSources.invoke(channel, ...args);
}

/**
 * Send a message on a channel of a source, without an answer.
 * @param channel the channel
 * @param args its arguments
 */
export function sendToSource<C extends SourceChannel>(channel: C, ...args: IpcArgs<C>): void {
  window.cardSources.send(channel, ...args);
}

/**
 * The calls every card source has.
 * @param source the source
 * @returns stop, capture and the two events
 */
export function cardBridge(source: TemplateMode) {
  return {
    /** Leave the mode: stop its service and close the template view. */
    stop: (): void => {
      window.cardSources.send(`${source}:stop`);
    },
    /**
     * Capture a frame.
     * @returns unvalidated IPC data (parse with WebsiteCaptureResultSchema)
     */
    capture: (): Promise<unknown> => window.cardSources.invoke(`${source}:capture`),
    /**
     * Listen to the template painting a new card.
     * @param callback called after every painted card
     */
    onRendered: (callback: () => void): void => {
      window.cardSources.on(`${source}:rendered`, () => callback());
    },
    /**
     * Listen to the card switching between fresh data (true) and a status, stale or error card (false).
     * @param callback called with the new state
     */
    onConnected: (callback: (connected: boolean) => void): void => {
      window.cardSources.on(`${source}:connected`, (connected) => callback(connected === true));
    },
  };
}

/**
 * The calls of a source that keeps a secret. The secret can be saved and deleted, never read.
 * @param source the source
 * @returns status, saveSecret and clearSecret
 */
export function secretBridge<S extends SecretSource>(source: S) {
  return {
    /**
     * Whether a secret is stored.
     * @returns unvalidated IPC data (parse with the status schema of the source)
     */
    status: (): Promise<unknown> => window.cardSources.invoke(`${source}:status`),
    /**
     * Encrypt and store the secret.
     * @param secret the secret; user name and password for a login
     * @returns resolves once it is stored
     */
    saveSecret: (...secret: IpcArgs<`${S}:saveSecret`>): Promise<unknown> =>
      window.cardSources.invoke(`${source}:saveSecret`, ...(secret as readonly unknown[])),
    /**
     * Delete the stored secret.
     * @returns resolves once it is deleted
     */
    clearSecret: (): Promise<unknown> => window.cardSources.invoke(`${source}:clearSecret`),
  };
}
