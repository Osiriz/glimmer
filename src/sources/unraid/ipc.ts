/** The IPC channels of the Unraid source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { SERVER_URL_MAX_LENGTH } from "../../sourcekit/serverUrl";
import { UNRAID_KEY_PATTERN } from "./model";

export const unraidIpc = {
  ...cardChannels("unraid"),
  ...secretChannels("unraid", z.tuple([z.string().regex(UNRAID_KEY_PATTERN)])),
  // Shape check only; the main process reduces the text to an origin (normalizeServerUrl).
  "unraid:start": z.tuple([z.string().max(SERVER_URL_MAX_LENGTH)]),
} as const;
