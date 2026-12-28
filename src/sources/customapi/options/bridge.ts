/** What the Custom API form asks of the main process. */

import type { IpcArgs } from "../../../shared/ipc";
import { cardBridge, invokeSource, sendToSource } from "../../../sourcekit/options/cardBridge";

export const customapi = {
  ...cardBridge("customapi"),
  // Which cards have a stored address. Unvalidated IPC data (CustomapiStatusSchema).
  status: () => invokeSource("customapi:status"),
  // Save, recolour or delete one card. Unvalidated IPC data (OwnCardOutcomeSchema).
  change: (...args: IpcArgs<"customapi:change">) => invokeSource("customapi:change", ...args),
  // Ask the API once for a card, and try its expressions on the answer: at the given address, or at its stored one (null). Unvalidated IPC data (SampleAnswerSchema).
  sample: (...args: IpcArgs<"customapi:sample">) => invokeSource("customapi:sample", ...args),
  // Open the template and start asking the stored address of a card.
  start: (...args: IpcArgs<"customapi:start">) => invokeSource("customapi:start", ...args),
  // Recolour the card (the two accent positions and the theme).
  setStyle: (...args: IpcArgs<"customapi:setStyle">) => sendToSource("customapi:setStyle", ...args),
};
