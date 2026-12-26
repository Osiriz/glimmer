/**
 * The saved settings of the Custom API source. Every field has a default, so settings saved by a version without it
 * stay complete. A field name is the key in the saved file and never changes.
 */

import * as z from "zod";
import { CardThemeSchema, HueSchema } from "../../shared/appearance/cardStyle";
import {
  CUSTOMAPI_DEFAULT_STYLE,
  CustomapiSetupSchema,
  CUSTOMAPI_STORED_MAX_BYTES,
  fitsSettings,
} from "./model";

export const customapiSettings = {
  // The cards and their fields (null: nothing is set up). The address and the login are a secret, not a setting.
  customapiSetup: CustomapiSetupSchema.refine((setup) => fitsSettings(setup, CUSTOMAPI_STORED_MAX_BYTES))
    .nullable()
    .default(null),
  customapiHue: HueSchema.default(CUSTOMAPI_DEFAULT_STYLE.hue),
  customapiHue2: HueSchema.default(CUSTOMAPI_DEFAULT_STYLE.hue2),
  customapiTheme: CardThemeSchema.default(CUSTOMAPI_DEFAULT_STYLE.theme),
  // Whether the card takes the colours of the app. The sliders keep its own colours while the box is ticked.
  customapiUseAppColors: z.boolean().default(true),
};

export type CustomapiSettings = z.infer<z.ZodObject<typeof customapiSettings>>;
