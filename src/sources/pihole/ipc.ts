/** The IPC channels of the Pi-hole source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { PIHOLE_PASSWORD_PATTERN, PIHOLE_URL_MAX_LENGTH } from "./model";

export const piholeIpc = {
  ...cardChannels("pihole"),
  ...secretChannels("pihole", z.tuple([z.string().regex(PIHOLE_PASSWORD_PATTERN)])),
  // Shape check only; the main process reduces the text to an origin (normalizePiholeUrl).
  "pihole:start": z.tuple([z.string().max(PIHOLE_URL_MAX_LENGTH)]),
} as const;
