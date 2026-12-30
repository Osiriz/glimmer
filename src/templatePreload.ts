/**
 * Preload of the template view (sandboxed). Exposes a minimal bridge to the
 * template page: it can receive cards and report that it painted. It cannot
 * send anything else to the main process.
 */

import { contextBridge, ipcRenderer } from "electron";

/** The bridge the template page sees as `window.templateBridge`. */
interface TemplateBridge {
  /** Register the card handler; the latest card is replayed once on registration. */
  onCard(callback: (card: unknown) => void): void;
  /** Tell the main process that the page finished painting a card. */
  rendered(): void;
  /** Register who is told whether the display is round; the latest answer is replayed once. */
  onRound(callback: (round: boolean) => void): void;
}

let latest: unknown = null;
let handler: ((card: unknown) => void) | null = null;
let round = false;
let roundHandler: ((round: boolean) => void) | null = null;

// The card is produced and validated by the main process; the page only ever
// renders it as text/data-URL images, and each template knows its own card type.
ipcRenderer.on("template:card", (_event, card: unknown) => {
  latest = card;
  handler?.(card);
});

ipcRenderer.on("template:round", (_event, value: unknown) => {
  round = value === true;
  roundHandler?.(round);
});

const bridge: TemplateBridge = {
  onCard: (callback) => {
    handler = callback;
    if (latest) callback(latest);
  },
  // A page without a card (resized before the first one arrived) has nothing worth a capture.
  rendered: () => {
    if (latest) ipcRenderer.send("template:rendered");
  },
  onRound: (callback) => {
    roundHandler = callback;
    callback(round);
  },
};

contextBridge.exposeInMainWorld("templateBridge", bridge);
