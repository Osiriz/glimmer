/** The IPC channels of the Custom API source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { cardChannels, NO_ARGS } from "../../sourcekit/ipcSchemas";
import { CONNECTION_PATTERN } from "./connection";
import { CustomapiSetupSchema, fitsSettings } from "./model";
import { OwnCardIdSchema } from "./ownCards";

// Shape only; the main process checks the address and the login in it (readConnection).
export const ConnectionTextSchema = z.string().regex(CONNECTION_PATTERN);

// Small enough to be saved with the request of the configuration page.
export const SetupToShowSchema = CustomapiSetupSchema.refine((setup) => fitsSettings(setup));

export const customapiIpc = {
  ...cardChannels("customapi"),
  // Which cards have a stored address.
  "customapi:status": NO_ARGS,
  // The address and the login of a card are saved together, as the text of connectionText.
  "customapi:saveSecret": z.tuple([OwnCardIdSchema, ConnectionTextSchema]),
  "customapi:clearSecret": z.tuple([OwnCardIdSchema]),
  // Ask the API once and answer with a shortened copy (sample.ts); null asks with the stored connection of the card.
  "customapi:sample": z.tuple([OwnCardIdSchema, ConnectionTextSchema.nullable()]),
  // The card, what is shown, the two accent positions and the theme.
  "customapi:start": z.tuple([OwnCardIdSchema, SetupToShowSchema, HueSchema, HueSchema, CardThemeSchema]),
  // Recolour the running card; needs no new request.
  "customapi:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
} as const;
