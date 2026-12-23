/** The IPC channels of the OpenRouter source: the arguments the main process accepts. */

import * as z from "zod";
import { cardChannels, secretChannels } from "../../sourcekit/ipcSchemas";
import { OPENROUTER_KEY_PATTERN, OpenrouterBudgetSchema } from "./model";

export const openrouterIpc = {
  ...cardChannels("openrouter"),
  ...secretChannels("openrouter", z.tuple([z.string().regex(OPENROUTER_KEY_PATTERN)])),
  // The monthly budget in US dollars, null for none.
  "openrouter:start": z.tuple([OpenrouterBudgetSchema]),
} as const;
