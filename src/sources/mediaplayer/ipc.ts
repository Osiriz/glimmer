/** The IPC channels of the Media Player source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels, NO_ARGS } from "../../sourcekit/ipcSchemas";

export const mediaplayerIpc = {
  ...cardChannels("mediaplayer"),
  "mediaplayer:start": NO_ARGS,
  // The priority option: listen to the media sessions while the card is not shown.
  "mediaplayer:watch": z.tuple([z.boolean()]),
} as const;
