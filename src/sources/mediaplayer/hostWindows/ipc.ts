/**
 * IPC handlers of the Media player content source: start of the service together with the template
 * view. There are no credentials and no settings; what all template sources share (stop, view
 * position, capture, "painted" relay) is in templateSourceIpc.ts. Every handler authorizes its
 * sender and validates its arguments.
 */

import { ipcMain } from "electron";
import * as path from "node:path";
import { Worker } from "node:worker_threads";
import { MediaplayerService } from "./service";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/** The bundle of the worker thread (next to main.js, see scripts/build.mjs). */
const WORKER_PATH = path.join(__dirname, "mediaplayerWorker.js");

/**
 * Register the Media player IPC channels.
 * @param options the window access, template host and logger
 * @returns a handle for power-event integration
 */
export function registerMediaplayerIpc(options: TemplateSourceOptions): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, ipcMain, "mediaplayer");
  const service = new MediaplayerService({
    createWorker: () => new Worker(WORKER_PATH),
    platform: process.platform,
    // The badge in the main window shows whether a track is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "player"),
    // The priority option in the main window switches to the card while media plays.
    onPlaying: (playing) => shared.sendToWindow("mediaplayer:playing", playing),
    log: options.log,
  });

  shared.handle("mediaplayer:start", async () => {
    await shared.start(null, () => service.start());
  });

  // The priority option was turned on or off: listen to the media sessions also while the card is not shown.
  shared.on("mediaplayer:watch", (enabled) => service.watch(enabled));

  return shared.register(service);
}
