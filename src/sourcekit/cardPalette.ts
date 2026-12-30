/**
 * Colours of the cards with one look (LibreHardwareMonitor, RSS, Calendar, Uptime Kuma, Custom API): the accent picked with the colour
 * slider (one of 256 positions on the colour wheel) and the light or dark theme
 * picked in the dropdown give every CSS colour of the template.
 *
 * Dependency-free so the template page and the settings form (slider swatch) use
 * it without bundling zod. The dark palette reproduces the design at the default
 * (cyan) position; the surfaces carry a faint tint of the accent. Every card draws its icon,
 * numbers and bars with the one accent colour. The second accent colour tints the soft gradient of
 * the page background (like the glows of the Clock card) and, in two toned-down variants with the
 * lightness of the text and icons they replace, the vector icons and temperatures (`--icon-2`) and
 * the sublines (`--subline-2`). The bars run from the accent to `--accent-end`, a slightly lighter
 * accent 16° further round the wheel (the gradient of the seconds bar of the Clock).
 */

import { hsl, hueDegrees } from "../shared/appearance/hue";

/** The look the palette is built from (the shape of CardStyle, without its schema). */
export interface CardPaletteInput {
  /** Slider position of the accent, 0 to HUE_STEPS - 1. */
  readonly hue: number;
  /** Slider position of the secondary accent (the background gradient), 0 to HUE_STEPS - 1. */
  readonly hue2: number;
  readonly theme: "dark" | "light";
}

/** The CSS custom properties the template uses. */
export type CardPaletteVariable =
  | "--accent"
  | "--accent-end"
  | "--accent-2"
  | "--accent-3"
  | "--icon-2"
  | "--subline-2"
  | "--ambient"
  | "--ambient-2"
  | "--glow"
  | "--glow-soft"
  | "--surface"
  | "--surface-low"
  | "--surface-high"
  | "--icon-box"
  | "--outline"
  | "--on-surface"
  | "--on-surface-variant"
  | "--badge-bg"
  | "--badge-text";

/** CSS custom property name → colour value. */
export type CardPalette = Readonly<Record<CardPaletteVariable, string>>;

/** Hue offset of the surfaces relative to the accent (the design: cyan accent on blue-grey). */
const SURFACE_SHIFT = 34;

/** Hue offset and lightness lift of the far end of the bar gradients (the same as the seconds bar of the Clock). */
const GRADIENT_SHIFT = 16;
const GRADIENT_LIFT = 5;

/**
 * How close a hue is to a centre, as a smooth bump (1 at the centre, 0 from 90° away).
 * @param hue the hue in degrees
 * @param centre the centre in degrees
 * @param power how narrow the bump is
 * @returns 0–1
 */
function bump(hue: number, centre: number, power: number): number {
  return Math.max(0, Math.cos(((hue - centre) * Math.PI) / 180)) ** power;
}

/**
 * The hue of a third colour where two are not enough (no setting): the middle of the larger arc between the two chosen
 * ones, so it is as far from both as it can be. Equal hues give the opposite one.
 * @param first the first hue in degrees, 0 to 360
 * @param second the second hue in degrees, 0 to 360
 * @returns the third hue in degrees, 0 ≤ hue < 360
 */
export function thirdHue(first: number, second: number): number {
  const clockwise = (second - first + 360) % 360;
  // Up to half a turn from the first to the second: the larger arc leads from the second back to the first.
  return clockwise <= 180 ? (second + (360 - clockwise) / 2) % 360 : (first + clockwise / 2) % 360;
}

/**
 * Every colour of the card for a slider position and theme.
 *
 * Pure blue and violet look dim on a dark background and yellow-green looks pale on a
 * light one, so the accent lightness is lifted or lowered around those hues to keep the
 * numbers and bars readable at every slider position.
 * @param input the slider position and the theme
 * @returns the CSS custom properties of the template
 */
export function cardPalette(input: CardPaletteInput): CardPalette {
  const h = hueDegrees(input.hue);
  const h2 = hueDegrees(input.hue2);
  const h3 = thirdHue(h, h2);
  const s = h + SURFACE_SHIFT;
  if (input.theme === "light") {
    const lightness = 40 - 8 * bump(h, 80, 2);
    const lightness2 = 40 - 8 * bump(h2, 80, 2);
    const lightness3 = 40 - 8 * bump(h3, 80, 2);
    return {
      "--accent": hsl(h, 100, lightness),
      "--accent-end": hsl(h + GRADIENT_SHIFT, 100, lightness + GRADIENT_LIFT),
      "--accent-2": hsl(h2, 100, lightness2),
      "--accent-3": hsl(h3, 100, lightness3),
      "--icon-2": hsl(h2, 90, lightness2),
      "--subline-2": hsl(h2, 35, 36),
      "--ambient": hsl(h, 100, lightness, 0.12),
      "--ambient-2": hsl(h2, 100, lightness2, 0.1),
      "--glow": "transparent",
      "--glow-soft": "transparent",
      "--surface": hsl(s, 40, 96),
      "--surface-low": hsl(s, 60, 99),
      "--surface-high": hsl(s, 30, 88),
      "--icon-box": hsl(s, 45, 92),
      "--outline": hsl(s, 30, 84),
      "--on-surface": hsl(s, 50, 10),
      "--on-surface-variant": hsl(s, 20, 36),
      "--badge-bg": hsl(s, 55, 90),
      "--badge-text": hsl(s, 60, 22),
    };
  }
  const lightness = 50 + 14 * bump(h, 235, 4);
  const lightness2 = 50 + 14 * bump(h2, 235, 4);
  const lightness3 = 50 + 14 * bump(h3, 235, 4);
  return {
    "--accent": hsl(h, 100, lightness),
    "--accent-end": hsl(h + GRADIENT_SHIFT, 100, lightness + GRADIENT_LIFT),
    "--accent-2": hsl(h2, 100, lightness2),
    "--accent-3": hsl(h3, 100, lightness3),
    "--icon-2": hsl(h2, 85, lightness2),
    "--subline-2": hsl(h2, 55, 71),
    "--ambient": hsl(h, 100, lightness, 0.12),
    "--ambient-2": hsl(h2, 100, lightness2, 0.08),
    "--glow": hsl(h, 100, lightness, 0.55),
    "--glow-soft": hsl(h, 100, lightness, 0.08),
    "--surface": hsl(s, 60, 5),
    "--surface-low": hsl(s - 2, 55, 9),
    "--surface-high": hsl(s - 6, 52, 18),
    "--icon-box": hsl(s - 4, 52, 13),
    "--outline": hsl(s - 10, 56, 21),
    "--on-surface": hsl(s - 14, 100, 95),
    "--on-surface-variant": hsl(s - 12, 45, 71),
    "--badge-bg": hsl(s - 7, 61, 18),
    "--badge-text": hsl(s - 19, 94, 86),
  };
}
