/**
 * The saved settings of the OpenRouter source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { OPENROUTER_BUDGET_INPUT_MAX_LENGTH } from "./model";

export const openrouterSettings = {
  // The monthly budget in US dollars as typed ("" = none; the key is a secret, not a setting).
  openrouterBudget: z.string().max(OPENROUTER_BUDGET_INPUT_MAX_LENGTH).default(""),
};

export type OpenrouterSettings = z.infer<z.ZodObject<typeof openrouterSettings>>;
