/**
 * The saved settings of the Unraid source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";

export const unraidSettings = {
  // The address of the server (the API key is a secret, not a setting).
  unraidUrl: z.string().max(2048).default(""),
};

export type UnraidSettings = z.infer<z.ZodObject<typeof unraidSettings>>;
