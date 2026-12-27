/**
 * The saved settings of the Custom API source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes; `withOwnCards` reads the fields of 0.19.0.
 */

import type * as z from "zod";
import { OwnCardsSchema } from "./ownCards";

export const customapiSettings = {
  // The own cards, each a content source of its own.
  customapiCards: OwnCardsSchema.default([]),
};

export type CustomapiSettings = z.infer<z.ZodObject<typeof customapiSettings>>;
