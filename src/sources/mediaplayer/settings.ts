/**
 * The saved settings of the Media Player source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";

export const mediaplayerSettings = {
  // The priority option: while media plays, the display shows the Media Player card.
  mediaplayerPriority: z.boolean().default(false),
};

export type MediaplayerSettings = z.infer<z.ZodObject<typeof mediaplayerSettings>>;
