/** What the Beszel form asks of the main process. */

import type { IpcArgs } from "../../../shared/ipc";
import { cardBridge, invokeSource, secretBridge, sendToSource } from "../../../sourcekit/options/cardBridge";
import type { BeszelCardId } from "../model";

export const beszel = {
  ...cardBridge("beszel"),
  ...secretBridge("beszel"),
  // Open the template and start polling the hub (the address is re-validated in main).
  start: (...args: IpcArgs<"beszel:start">) => invokeSource("beszel:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"beszel:setStyle">) => sendToSource("beszel:setStyle", ...args),
  // Change the cards on the screen (card ids in display order).
  setLayout: (layout: BeszelCardId[]) => sendToSource("beszel:setLayout", layout),
  // Turn the history graphs on or off.
  setHistory: (history: boolean) => sendToSource("beszel:setHistory", history),
};
