/**
 * The look the user picks for a card: positions of the colour sliders and the light or dark theme. Kept apart from
 * hue.ts, because the card pages use that file without zod.
 */

import * as z from "zod";
import { HUE_STEPS } from "./hue";

/** A position of a colour slider. */
export const HueSchema = z
  .number()
  .int()
  .min(0)
  .max(HUE_STEPS - 1);

/** The surfaces of a card. */
export const CardThemeSchema = z.enum(["dark", "light"]);
export type CardTheme = z.infer<typeof CardThemeSchema>;

/**
 * The look of the card: the two accent positions on the colour wheel (`hue` primary, `hue2` secondary:
 * the second one only tints the soft background gradient) and light/dark surfaces.
 */
export const CardStyleSchema = z.object({ hue: HueSchema, hue2: HueSchema, theme: CardThemeSchema });
export type CardStyle = z.infer<typeof CardStyleSchema>;
