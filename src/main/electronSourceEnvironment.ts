/**
 * The exe's environment of the source modules (sourceEnvironment.ts): Electron's IPC, network stack (requests
 * and WebSockets), `safeStorage`, data folder and open dialog.
 */

import { app, dialog, ipcMain, net, safeStorage } from "electron";
import type { BrowserWindow, OpenDialogOptions } from "electron";
import type { FetchInit, FetchResponse } from "../core/http";
import { getLayoutRound } from "./viewLayout";
import type { PathPickRequest, SourceEnvironment, SourceSettings } from "../sourcekit/host/sourceEnvironment";

/**
 * Translate a pick request into the options of Electron's open dialog.
 * @param request what the source asks for
 * @returns the dialog options
 */
function dialogOptions(request: PathPickRequest): OpenDialogOptions {
  const options: OpenDialogOptions = {
    title: request.title,
    properties: [request.kind === "file" ? "openFile" : "openDirectory"],
  };
  if (request.defaultPath !== undefined) options.defaultPath = request.defaultPath;
  if (request.filters !== undefined) {
    options.filters = request.filters.map((filter) => ({
      name: filter.name,
      extensions: [...filter.extensions],
    }));
  }
  return options;
}

/**
 * Request through Chromium's network stack, so the system's proxy settings apply. Cancelling the body of a `net.fetch`
 * response leaves its connection open (Electron 45, found by `npm run test:electron`), only an abort closes it: a
 * body that is dropped ends its request here, as it does with Node's `fetch`. Like there, nothing comes from a cache (an
 * old answer would look like a fresh one) and no cookies are kept or sent (a login is only what the source sends).
 * @param url the address
 * @param init the request options
 * @returns the response
 */
async function fetchThroughChromium(url: string, init: FetchInit): Promise<FetchResponse> {
  const dropped = new AbortController();
  const response = await net.fetch(url, {
    ...init,
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.any([init.signal, dropped.signal]),
  });
  const { body } = response;
  return {
    ok: response.ok,
    status: response.status,
    headers: response.headers,
    json: () => response.json(),
    arrayBuffer: () => response.arrayBuffer(),
    body: body && {
      getReader: () => {
        const reader = body.getReader();
        return {
          read: () => reader.read(),
          cancel: async () => {
            await reader.cancel();
            dropped.abort();
          },
        };
      },
    },
  };
}

/**
 * Build the environment from Electron. Call it once the app's data folder is final (after the userData migration).
 * @param getMainWindow the current main window (the parent of the open dialog)
 * @param settings the settings of the app
 * @returns the environment of the source modules
 */
export function electronSourceEnvironment(
  getMainWindow: () => BrowserWindow | null,
  settings: SourceSettings,
): SourceEnvironment {
  return {
    ipc: ipcMain,
    fetchFn: fetchThroughChromium,
    // Chromium's network stack as well.
    openWebSocket: (url) => new net.WebSocket(url),
    safeStorage,
    dataDir: app.getPath("userData"),
    settings,
    allowLoopback: true,
    isRound: getLayoutRound,
    pickPath: async (request) => {
      const window = getMainWindow();
      if (!window || window.isDestroyed()) return null;
      const result = await dialog.showOpenDialog(window, dialogOptions(request));
      const picked = result.filePaths[0];
      return result.canceled || picked === undefined ? null : picked;
    },
  };
}
