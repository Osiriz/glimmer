/** The IPC channels of the AdGuard Home source: the arguments the main process accepts. */

import * as z from "zod";
import { BasicPasswordSchema, BasicUserSchema } from "../../sourcekit/basicLogin";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { ADGUARDHOME_URL_MAX_LENGTH } from "./model";

export const adguardhomeIpc = {
  ...cardChannels("adguardhome"),
  // User name and password of the optional login (stored encrypted, never logged).
  ...secretChannels("adguardhome", z.tuple([BasicUserSchema, BasicPasswordSchema])),
  // Shape check only; the main process reduces the text to an origin (normalizeAdguardhomeUrl).
  "adguardhome:start": z.tuple([z.string().max(ADGUARDHOME_URL_MAX_LENGTH)]),
} as const;
