/** What the Uptime Kuma form asks of the main process. */

import { cardBridge, invokeSource, sendToSource } from "../../../sourcekit/options/cardBridge";
import type { IpcArgs } from "../../../shared/ipc";

export const uptimekuma = {
  ...cardBridge("uptimekuma"),
  // Open the template and start polling the status page at the given address (re-validated in main).
  start: (...args: IpcArgs<"uptimekuma:start">) => invokeSource("uptimekuma:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"uptimekuma:setStyle">) => sendToSource("uptimekuma:setStyle", ...args),
};
