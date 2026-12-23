/**
 * The colours of Windows as app colours: the accent colour the user picked in the Windows settings
 * (read in the main process with `systemPreferences.getAccentColor()`) becomes the primary colour
 * of the app window, and a matching secondary colour is derived from it.
 *
 * The colour sliders of the app are positions on a colour wheel (256 steps), not free colours, so
 * only the hue of the accent colour is taken over: saturation and lightness stay those of the
 * palette. A grey accent colour (Windows offers some) has no hue; the default colours are used then.
 * Dependency-free except for zod and the app palette.
 */

import * as z from "zod";
import { APP_DEFAULT_STYLE } from "./appTheme";
import type { AppStyle } from "./appTheme";
import { HUE_STEPS } from "./hue";

/** An RGBA colour as Electron returns it: eight hexadecimal digits (`RRGGBBAA`, no `#`). */
export const AccentColorSchema = z.string().regex(/^[0-9a-fA-F]{8}$/);

/** The accent colour or null when Windows gave none (what crosses the IPC boundary). */
export const AccentColorResultSchema = AccentColorSchema.nullable();

/** Below this difference between the strongest and the weakest colour channel (0 to 255) an accent colour counts as grey. */
export const ACCENT_MIN_CHROMA = 16;

/** Distance of the secondary colour from the primary one: about the half of the colour wheel, so the two accents contrast. */
const SECONDARY_OFFSET = 129;

/**
 * The slider position (colour wheel step) of an accent colour.
 * @param color the colour as `RRGGBBAA` (the alpha part is ignored)
 * @returns the step 0 to 255, or null when the text is not a colour or the colour is grey
 */
export function accentHueStep(color: string): number | null {
  if (!AccentColorSchema.safeParse(color).success) return null;
  const red = Number.parseInt(color.slice(0, 2), 16);
  const green = Number.parseInt(color.slice(2, 4), 16);
  const blue = Number.parseInt(color.slice(4, 6), 16);
  const max = Math.max(red, green, blue);
  const chroma = max - Math.min(red, green, blue);
  if (chroma < ACCENT_MIN_CHROMA) return null;
  let sector: number;
  if (max === red) sector = ((green - blue) / chroma) % 6;
  else if (max === green) sector = (blue - red) / chroma + 2;
  else sector = (red - green) / chroma + 4;
  const degrees = (sector * 60 + 360) % 360;
  return Math.round((degrees * HUE_STEPS) / 360) % HUE_STEPS;
}

/**
 * The app colours that follow from the Windows accent colour.
 * @param accent the accent colour as `RRGGBBAA`, or null when Windows gave none
 * @returns the primary colour (the hue of the accent colour) and the secondary colour, or the default colours for no or a grey accent colour
 */
export function windowColorStyle(accent: string | null): AppStyle {
  const step = accent === null ? null : accentHueStep(accent);
  if (step === null) return APP_DEFAULT_STYLE;
  return { primary: step, secondary: (step + SECONDARY_OFFSET) % HUE_STEPS };
}
