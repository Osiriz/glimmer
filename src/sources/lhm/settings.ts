/**
 * The saved settings of the LibreHardwareMonitor source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import {
  LHM_ADDRESS_MAX_LENGTH,
  LHM_DEFAULT_HOST,
  LHM_DEFAULT_LAYOUT,
  LHM_DEFAULT_PORT,
  LHM_DEFAULT_STYLE,
  LhmLayoutSchema,
  LhmPortSchema,
} from "./model";

export const lhmSettings = {
  lhmHost: z.string().max(LHM_ADDRESS_MAX_LENGTH).default(LHM_DEFAULT_HOST),
  lhmPort: LhmPortSchema.default(LHM_DEFAULT_PORT),
  lhmHue: HueSchema.default(LHM_DEFAULT_STYLE.hue),
  lhmHue2: HueSchema.default(LHM_DEFAULT_STYLE.hue2),
  lhmTheme: CardThemeSchema.default(LHM_DEFAULT_STYLE.theme),
  // Whether it was loaded once: only then it is offered in the tray menu and the switcher (the defaults alone do not
  // mean it is installed).
  lhmConfigured: z.boolean().default(false),
  // The cards of the screen, in order.
  lhmLayout: LhmLayoutSchema.default(LHM_DEFAULT_LAYOUT),
  // Whether the cards record and draw their history graphs.
  lhmHistory: z.boolean().default(false),
  // Whether the card takes the colours of the app. The sliders keep its own colours while the box is ticked.
  lhmUseAppColors: z.boolean().default(true),
};

/** The settings of the colours. */
export const LHM_COLORS = {
  follow: "lhmUseAppColors",
  primary: "lhmHue",
  secondary: "lhmHue2",
} as const;

export type LhmSettings = z.infer<z.ZodObject<typeof lhmSettings>>;
