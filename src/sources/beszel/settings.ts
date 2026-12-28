/**
 * The saved settings of the Beszel source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import {
  BESZEL_DEFAULT_LAYOUT,
  BESZEL_DEFAULT_STYLE,
  BESZEL_ID_PATTERN,
  BESZEL_URL_MAX_LENGTH,
  BeszelLayoutSchema,
} from "./model";

export const beszelSettings = {
  // The address of the hub (the login is a secret, not a setting).
  beszelUrl: z.string().max(BESZEL_URL_MAX_LENGTH).default(""),
  // The id of the server the card shows, "" while none is picked.
  beszelSystem: z.union([z.literal(""), z.string().regex(BESZEL_ID_PATTERN)]).default(""),
  beszelHue: HueSchema.default(BESZEL_DEFAULT_STYLE.hue),
  beszelHue2: HueSchema.default(BESZEL_DEFAULT_STYLE.hue2),
  beszelTheme: CardThemeSchema.default(BESZEL_DEFAULT_STYLE.theme),
  // The cards of the screen, in order.
  beszelLayout: BeszelLayoutSchema.default(BESZEL_DEFAULT_LAYOUT),
  // Whether the cards draw their history graphs.
  beszelHistory: z.boolean().default(true),
  // Whether the card takes the colours of the app. The sliders keep its own colours while the box is ticked.
  beszelUseAppColors: z.boolean().default(true),
};

/** The settings of the colours. */
export const BESZEL_COLORS = {
  follow: "beszelUseAppColors",
  primary: "beszelHue",
  secondary: "beszelHue2",
} as const;

export type BeszelSettings = z.infer<z.ZodObject<typeof beszelSettings>>;
