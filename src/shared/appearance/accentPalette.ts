/**
 * The accent colours of the Clock card and the app window: the two accent colours picked with the colour sliders (one of 256
 * positions on the colour wheel each) give every CSS colour of the template that depends on them,
 * including the soft background glows and the gradient of the seconds bar.
 *
 * Dependency-free so the template page and the settings form (slider swatches) use it without
 * bundling zod. At the default positions the colours reproduce the design (orange and turquoise).
 */

import { hsl, hueDegrees } from "./hue";

/** The two slider positions the palette is built from (the shape of ClockStyle, without its schema). */
export interface AccentPaletteInput {
  /** Slider position of the primary accent, 0 to 255. */
  readonly primary: number;
  /** Slider position of the secondary accent, 0 to 255. */
  readonly secondary: number;
}

/** The CSS custom properties the template uses. */
export type AccentPaletteVariable =
  | "--primary"
  | "--primary-2"
  | "--primary-glow"
  | "--primary-ambient"
  | "--secondary"
  | "--secondary-ambient";

/** CSS custom property name → colour value. */
export type AccentPalette = Readonly<Record<AccentPaletteVariable, string>>;

/** Hue offset of the end of the seconds bar gradient (the design: orange → amber). */
const GRADIENT_SHIFT = 16;

/**
 * Lightness of an accent at a hue: pure blue and violet look dim on a near-black background, so
 * they are lifted around 240° to keep the seconds, the bars and the numbers readable.
 * @param hue the hue in degrees
 * @param base the lightness in percent at hues far from blue
 * @returns the lightness in percent
 */
function lift(hue: number, base: number): number {
  // A narrow bump (power 12): the turquoise of the design, 40° away from the peak, stays untouched.
  return base + 10 * Math.max(0, Math.cos(((hue - 240) * Math.PI) / 180)) ** 12;
}

/**
 * Every colour of the card that depends on the two accents.
 * @param input the two slider positions
 * @returns the CSS custom properties of the template
 */
export function accentPalette(input: AccentPaletteInput): AccentPalette {
  const primary = hueDegrees(input.primary);
  const secondary = hueDegrees(input.secondary);
  const primaryLightness = lift(primary, 59);
  const secondaryLightness = lift(secondary, 60);
  return {
    "--primary": hsl(primary, 100, primaryLightness),
    "--primary-2": hsl(primary + GRADIENT_SHIFT, 100, primaryLightness + 5),
    "--primary-glow": hsl(primary, 100, primaryLightness, 0.6),
    "--primary-ambient": hsl(primary, 100, primaryLightness, 0.12),
    "--secondary": hsl(secondary, 93, secondaryLightness),
    "--secondary-ambient": hsl(secondary, 93, secondaryLightness, 0.08),
  };
}
