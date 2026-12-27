/**
 * The saved settings of the Uptime Kuma source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { UPTIMEKUMA_DEFAULT_STYLE, UPTIMEKUMA_URL_MAX_LENGTH } from "./model";

export const uptimekumaSettings = {
  // The address of the status page as typed (parseStatusPageUrl takes the server and the page from it).
  uptimekumaUrl: z.string().max(UPTIMEKUMA_URL_MAX_LENGTH).default(""),
  uptimekumaHue: HueSchema.default(UPTIMEKUMA_DEFAULT_STYLE.hue),
  uptimekumaHue2: HueSchema.default(UPTIMEKUMA_DEFAULT_STYLE.hue2),
  uptimekumaTheme: CardThemeSchema.default(UPTIMEKUMA_DEFAULT_STYLE.theme),
  // Whether the card takes the colours of the app. The sliders keep its own colours while the box is ticked.
  uptimekumaUseAppColors: z.boolean().default(true),
};

export type UptimekumaSettings = z.infer<z.ZodObject<typeof uptimekumaSettings>>;

/** The settings of its colours, for the form. */
export const UPTIMEKUMA_COLORS = {
  follow: "uptimekumaUseAppColors",
  primary: "uptimekumaHue",
  secondary: "uptimekumaHue2",
} as const;
