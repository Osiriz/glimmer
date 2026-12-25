/** What the Custom API form asks of the main process. */

import type { IpcArgs } from "../../../shared/ipc";
import { cardBridge, invokeSource, secretBridge, sendToSource } from "../../../sourcekit/options/cardBridge";

export const customapi = {
  ...cardBridge("customapi"),
  ...secretBridge("customapi"),
  // Ask the API once: at the given address, or at the stored one (null). Unvalidated IPC data (SampleAnswerSchema).
  sample: (...args: IpcArgs<"customapi:sample">) => invokeSource("customapi:sample", ...args),
  // Open the template and start asking the stored address.
  start: (...args: IpcArgs<"customapi:start">) => invokeSource("customapi:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"customapi:setStyle">) => sendToSource("customapi:setStyle", ...args),
};
