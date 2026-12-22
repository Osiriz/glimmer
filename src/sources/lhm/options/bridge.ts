/** What the LibreHardwareMonitor form asks of the main process. */

import { cardBridge, invokeSource, secretBridge, sendToSource } from "../../../sourcekit/options/cardBridge";
import type { IpcArgs } from "../../../shared/ipc";
import type { LhmCardId } from "../model";

export const lhm = {
  ...cardBridge("lhm"),
  ...secretBridge("lhm"),
  // Open the template and start polling the server (host and port are re-validated in main).
  start: (...args: IpcArgs<"lhm:start">) => invokeSource("lhm:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"lhm:setStyle">) => sendToSource("lhm:setStyle", ...args),
  // Change the cards on the screen (card ids in display order).
  setLayout: (layout: LhmCardId[]) => sendToSource("lhm:setLayout", layout),
  // Turn the history graphs on or off (off: nothing is recorded or drawn, the recorded points are dropped).
  setHistory: (history: boolean) => sendToSource("lhm:setHistory", history),
};
