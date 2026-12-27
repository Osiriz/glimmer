/**
 * The saved settings of the Clock source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { HueSchema } from "../../shared/appearance/cardStyle";
import { CLOCK_DEFAULT_MINIMAL, CLOCK_DEFAULT_STYLE } from "./model";

export const clockSettings = {
  // The slider positions of its two accent colours.
  clockHuePrimary: HueSchema.default(CLOCK_DEFAULT_STYLE.primary),
  clockHueSecondary: HueSchema.default(CLOCK_DEFAULT_STYLE.secondary),
  // The minimal variant of the clock.
  clockMinimal: z.boolean().default(CLOCK_DEFAULT_MINIMAL),
  // Whether the card takes the colours of the app. The sliders keep its own colours while the box is ticked.
  clockUseAppColors: z.boolean().default(true),
};

export type ClockSettings = z.infer<z.ZodObject<typeof clockSettings>>;

/** The settings of its colours, for the form. */
export const CLOCK_COLORS = {
  follow: "clockUseAppColors",
  primary: "clockHuePrimary",
  secondary: "clockHueSecondary",
} as const;
