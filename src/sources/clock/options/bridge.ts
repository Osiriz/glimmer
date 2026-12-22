/** What the Clock form asks of the main process. */

import { cardBridge, invokeSource, sendToSource } from "../../../sourcekit/options/cardBridge";
import type { IpcArgs } from "../../../shared/ipc";

export const clock = {
  ...cardBridge("clock"),
  // Open the template and show the clock in the two accent colours, minimal or full.
  start: (...args: IpcArgs<"clock:start">) => invokeSource("clock:start", ...args),
  // Recolour the running card or switch it between minimal and full; needs no new start.
  setStyle: (...args: IpcArgs<"clock:setStyle">) => sendToSource("clock:setStyle", ...args),
};
