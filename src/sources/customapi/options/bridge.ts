/** What the Custom API form asks of the main process. */

import type { IpcArgs } from "../../../shared/ipc";
import { cardBridge, invokeSource, sendToSource } from "../../../sourcekit/options/cardBridge";

export const customapi = {
  ...cardBridge("customapi"),
  // Which cards have a stored address. Unvalidated IPC data (CustomapiStatusSchema).
  status: () => invokeSource("customapi:status"),
  saveSecret: (...args: IpcArgs<"customapi:saveSecret">) => invokeSource("customapi:saveSecret", ...args),
  clearSecret: (...args: IpcArgs<"customapi:clearSecret">) => invokeSource("customapi:clearSecret", ...args),
  // Ask the API once for a card: at the given address, or at its stored one (null). Unvalidated IPC data (SampleAnswerSchema).
  sample: (...args: IpcArgs<"customapi:sample">) => invokeSource("customapi:sample", ...args),
  // Open the template and start asking the stored address of a card.
  start: (...args: IpcArgs<"customapi:start">) => invokeSource("customapi:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"customapi:setStyle">) => sendToSource("customapi:setStyle", ...args),
};
