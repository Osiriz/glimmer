/**
 * The saved settings of the Weather source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import type * as z from "zod";
import { WeatherPlaceSchema } from "./model";

export const weatherSettings = {
  // The place the user picked in the search (null = none yet).
  weatherPlace: WeatherPlaceSchema.nullable().default(null),
};

export type WeatherSettings = z.infer<z.ZodObject<typeof weatherSettings>>;
