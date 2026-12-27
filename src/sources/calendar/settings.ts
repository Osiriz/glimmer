/**
 * The saved settings of the calendar source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import { CALENDAR_DEFAULT_STYLE, CalendarListSchema } from "./model";

export const calendarSettings = {
  // Id, kind and name of every calendar; the addresses and files are in the encrypted store of the host.
  calendarList: CalendarListSchema.default([]),
  calendarHue: HueSchema.default(CALENDAR_DEFAULT_STYLE.hue),
  calendarHue2: HueSchema.default(CALENDAR_DEFAULT_STYLE.hue2),
  calendarTheme: CardThemeSchema.default(CALENDAR_DEFAULT_STYLE.theme),
  // Whether the card takes the colours of the app. The sliders keep its own colours while the box is ticked.
  calendarUseAppColors: z.boolean().default(true),
};

/** The settings of the colours. */
export const CALENDAR_COLORS = {
  follow: "calendarUseAppColors",
  primary: "calendarHue",
  secondary: "calendarHue2",
} as const;

export type CalendarSettings = z.infer<z.ZodObject<typeof calendarSettings>>;
