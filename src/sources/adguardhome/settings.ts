/**
 * The saved settings of the AdGuard Home source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";

export const adguardhomeSettings = {
  // The address of the AdGuard Home (the login is a secret, not a setting).
  adguardhomeUrl: z.string().max(2048).default(""),
};

export type AdguardhomeSettings = z.infer<z.ZodObject<typeof adguardhomeSettings>>;
