/** The IPC channels of the Beszel source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { BasicPasswordSchema, BasicUserSchema } from "../../sourcekit/basicLogin";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { BESZEL_ID_PATTERN, BESZEL_URL_MAX_LENGTH, BeszelLayoutSchema } from "./model";

// Shape check only; the main process reduces the text to an origin (normalizeBeszelUrl).
const UrlSchema = z.string().max(BESZEL_URL_MAX_LENGTH);

export const beszelIpc = {
  ...cardChannels("beszel"),
  // E-mail address and password of a user of the hub (stored encrypted, never logged).
  ...secretChannels("beszel", z.tuple([BasicUserSchema, BasicPasswordSchema])),
  // The servers the user may see, for the form.
  "beszel:systems": z.tuple([UrlSchema]),
  // Address, server, the two accent positions, theme, cards and whether the history graphs are drawn.
  "beszel:start": z.tuple([
    UrlSchema,
    // Empty while none is picked: the main process then says so.
    z.string().regex(BESZEL_ID_PATTERN).or(z.literal("")),
    HueSchema,
    HueSchema,
    CardThemeSchema,
    BeszelLayoutSchema,
    z.boolean(),
  ]),
  // Recolour the running card (the two accent positions and theme); needs no new request.
  "beszel:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
  // Change the cards of the running screen (which ones, in which order).
  "beszel:setLayout": z.tuple([BeszelLayoutSchema]),
  // Turn the history graphs of the running screen on or off.
  "beszel:setHistory": z.tuple([z.boolean()]),
} as const;
