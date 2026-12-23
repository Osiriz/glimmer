/**
 * Clock content source: the card the template shows and the two accent colours that tint it.
 *
 * There is no data source, no secret and no polling: the page reads the time of this PC itself. The
 * card only carries the look. Everything here is free of Electron/DOM/network access so it is
 * unit-tested in Node and shared by the main process (validates and publishes the card), the
 * renderer (reads and saves the colours) and the template page (type-only).
 */

import * as z from "zod";
import { HueSchema } from "../../shared/appearance/cardStyle";

/**
 * Slider positions (0 to 255, see appearance/hue.ts) of the two accent colours of the design: orange
 * (16.9°, the design has 17.5°) and turquoise (198.0°, the design has 198.7°).
 */
export const CLOCK_DEFAULT_PRIMARY_HUE = 12;
export const CLOCK_DEFAULT_SECONDARY_HUE = 141;

/** The two accent colours: the primary one tints the seconds and the year, the secondary one the day. */
export const ClockStyleSchema = z.object({ primary: HueSchema, secondary: HueSchema });
export type ClockStyle = z.infer<typeof ClockStyleSchema>;
export const CLOCK_DEFAULT_STYLE: ClockStyle = {
  primary: CLOCK_DEFAULT_PRIMARY_HUE,
  secondary: CLOCK_DEFAULT_SECONDARY_HUE,
};

/** The minimal clock (only the date, the time and the seconds bar) is off by default: the full clock is shown. */
export const CLOCK_DEFAULT_MINIMAL = false;

/**
 * What the template can be asked to show: the look (the time comes from the page's own clock). The
 * minimal variant leaves out the calendar week and the lower tiles (day and year progress, UTC, Unix).
 */
export const ClockCardSchema = z.object({ style: ClockStyleSchema, minimal: z.boolean() });
export type ClockCard = z.infer<typeof ClockCardSchema>;
