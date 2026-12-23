/**
 * The saved settings of the Steam source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";

export const steamSettings = {
  steamId: z.string().max(32).default(""),
};

export type SteamSettings = z.infer<z.ZodObject<typeof steamSettings>>;
