/**
 * The saved settings of the Pi-hole source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";

export const piholeSettings = {
  // The address of the Pi-hole (the password is a secret, not a setting).
  piholeUrl: z.string().max(2048).default(""),
};

export type PiholeSettings = z.infer<z.ZodObject<typeof piholeSettings>>;
