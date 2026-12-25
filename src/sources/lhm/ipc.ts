/** The IPC channels of the LibreHardwareMonitor source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { BasicPasswordSchema, BasicUserSchema } from "../../sourcekit/basicLogin";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { LHM_ADDRESS_MAX_LENGTH, LhmLayoutSchema, LhmPortSchema } from "./model";

export const lhmIpc = {
  ...cardChannels("lhm"),
  // User name and password of the optional Basic Auth login (stored encrypted, never logged).
  ...secretChannels("lhm", z.tuple([BasicUserSchema, BasicPasswordSchema])),
  // Host, port, the two accent positions, theme and cards. Shape check only; main builds the origin (normalizeLhmEndpoint).
  "lhm:start": z.tuple([
    z.string().max(LHM_ADDRESS_MAX_LENGTH),
    LhmPortSchema,
    HueSchema,
    HueSchema,
    CardThemeSchema,
    LhmLayoutSchema,
    // Whether the history graphs are recorded and drawn.
    z.boolean(),
  ]),
  // Recolour the running card (the two accent positions and theme); needs no new request.
  "lhm:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
  // Change the cards of the running screen (which ones, in which order); needs no new request.
  "lhm:setLayout": z.tuple([LhmLayoutSchema]),
  // Turn the history graphs of the running screen on or off; needs no new request.
  "lhm:setHistory": z.tuple([z.boolean()]),
} as const;
