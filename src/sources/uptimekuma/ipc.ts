/** The IPC channels of the Uptime Kuma source: the arguments the main process accepts. */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { cardChannels } from "../../sourcekit/ipcSchemas";
import { UPTIMEKUMA_URL_MAX_LENGTH } from "./model";

export const uptimekumaIpc = {
  ...cardChannels("uptimekuma"),
  // The address of the status page (shape only; main takes the server and the page from it), the two accent positions
  // and the theme.
  "uptimekuma:start": z.tuple([
    z.string().max(UPTIMEKUMA_URL_MAX_LENGTH),
    HueSchema,
    HueSchema,
    CardThemeSchema,
  ]),
  // Recolour the running card; needs no new request.
  "uptimekuma:setStyle": z.tuple([HueSchema, HueSchema, CardThemeSchema]),
} as const;
