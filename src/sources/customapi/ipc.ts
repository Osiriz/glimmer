/** The IPC channels of the Custom API source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { cardChannels, NO_ARGS } from "../../sourcekit/ipcSchemas";
import { ConnectionTextSchema, OwnCardChangeSchema, SetupToShowSchema } from "./cardChange";
import { OwnCardIdSchema } from "./ownCards";

export const customapiIpc = {
  ...cardChannels("customapi"),
  // Which cards have a stored address.
  "customapi:status": NO_ARGS,
  // Save, recolour or delete one card together with its address and login (the text of connectionText).
  "customapi:change": z.tuple([OwnCardChangeSchema]),
  // Ask the API once and answer with a shortened copy (sample.ts); null asks with the stored connection of the card.
  "customapi:sample": z.tuple([OwnCardIdSchema, ConnectionTextSchema.nullable()]),
  // The card, what is shown, the two accent positions and the theme.
  "customapi:start": z.tuple([OwnCardIdSchema, SetupToShowSchema, HueSchema, HueSchema, CardThemeSchema]),
  // Recolour the running card; needs no new request.
  "customapi:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
} as const;
