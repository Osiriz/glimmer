/** The IPC channels of the Clock source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels } from "../../sourcekit/ipcSchemas";
import { ClockStyleSchema } from "./model";

/** The two accent positions of the card and whether it is the minimal variant. */
const StyleArgs = z.tuple([ClockStyleSchema.shape.primary, ClockStyleSchema.shape.secondary, z.boolean()]);

export const clockIpc = {
  ...cardChannels("clock"),
  "clock:start": StyleArgs,
  // Recolour the running card; needs no new start.
  "clock:setStyle": StyleArgs,
} as const;
