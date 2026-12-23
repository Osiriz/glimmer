/** The IPC channels of the Steam source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { STEAM_ID_PATTERN, STEAM_KEY_PATTERN } from "./model";

export const steamIpc = {
  ...cardChannels("steam"),
  ...secretChannels("steam", z.tuple([z.string().regex(STEAM_KEY_PATTERN)])),
  // The SteamID64.
  "steam:start": z.tuple([z.string().regex(STEAM_ID_PATTERN)]),
} as const;
