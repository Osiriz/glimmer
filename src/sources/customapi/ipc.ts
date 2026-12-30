/** The IPC channels of the Custom API source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { cardChannels, NO_ARGS } from "../../sourcekit/ipcSchemas";
import { ConnectionTextSchema, OwnCardChangeSchema, SetupToShowSchema } from "./cardChange";
import { CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_MAX_PATTERNS } from "./constants";
import { RoundSectionSchema } from "./model";
import { OwnCardIdSchema } from "./ownCards";

export const customapiIpc = {
  ...cardChannels("customapi"),
  // Which cards have a stored address.
  "customapi:status": NO_ARGS,
  // Save, recolour or delete one card together with its address and login (the text of connectionText).
  "customapi:change": z.tuple([OwnCardChangeSchema]),
  // Ask the API once and answer with a shortened copy (sample.ts); null asks with the stored connection of the card. The
  // expressions of the card are tried on the copy with a time limit.
  "customapi:sample": z.tuple([
    OwnCardIdSchema,
    ConnectionTextSchema.nullable(),
    z.array(z.string().max(CUSTOMAPI_KEY_MAX_LENGTH)).max(CUSTOMAPI_MAX_PATTERNS),
  ]),
  // The card, what is shown, the two accent positions, the theme and the section for the round display.
  "customapi:start": z.tuple([
    OwnCardIdSchema,
    SetupToShowSchema,
    HueSchema,
    HueSchema,
    CardThemeSchema,
    RoundSectionSchema,
  ]),
  // Recolour the running card and pick its section; needs no new request.
  "customapi:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema, RoundSectionSchema]),
} as const;
