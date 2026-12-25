/** The IPC channels of the Custom API source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { CONNECTION_PATTERN } from "./connection";
import { CustomapiSetupSchema, fitsSettings } from "./model";

// Shape only; the main process checks the address and the login in it (readConnection).
const ConnectionTextSchema = z.string().regex(CONNECTION_PATTERN);

export const customapiIpc = {
  ...cardChannels("customapi"),
  // The address and the login are saved together, as the text of connectionText.
  ...secretChannels("customapi", z.tuple([ConnectionTextSchema])),
  // Ask the API once and answer with a shortened copy (sample.ts); null asks with the stored connection.
  "customapi:sample": z.tuple([ConnectionTextSchema.nullable()]),
  // What is shown, the two accent positions and the theme.
  "customapi:start": z.tuple([
    CustomapiSetupSchema.refine(fitsSettings),
    HueSchema,
    HueSchema,
    CardThemeSchema,
  ]),
  // Recolour the running card; needs no new request.
  "customapi:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
} as const;
