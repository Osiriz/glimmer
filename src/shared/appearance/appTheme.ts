/**
 * Colours of the app window: the two accents picked with the colour sliders in the settings dialog
 * (one of 256 positions on the colour wheel each) give the accent colours of the window. The look
 * follows the Clock card: the same near-black background with two soft glows; the default accents
 * are a green and a light blue (they are not those of the Clock card).
 *
 * Only the three colours that cannot be fixed in the style sheet are computed here, and they are
 * the very colours of the Clock card (`accentPalette`), so the window and the card stay in step. The
 * rest (the glows, the soft badge colours, the dark text on a button) is derived in the style sheet
 * from these three with `color-mix`. Dependency-free except for the Clock palette.
 */

import { accentPalette } from "./accentPalette";
import type { AccentPaletteInput } from "./accentPalette";

/** The two slider positions the window colours are built from. */
export type AppStyle = AccentPaletteInput;

/** The default accents: a green (110°) and a light blue (197°), the colours of the logo. */
export const APP_DEFAULT_STYLE: AppStyle = { primary: 78, secondary: 140 };

/** The CSS custom properties the style sheet takes from the sliders. */
export type AppPaletteVariable = "--primary" | "--primary-container" | "--secondary";

/** CSS custom property name → colour value. */
export type AppPalette = Readonly<Record<AppPaletteVariable, string>>;

/**
 * The colours the one-accent cards (LibreHardwareMonitor and RSS) take over from the app colours: the
 * primary accent and the secondary one (which only tints their soft background gradient).
 * @param style the app colours
 * @returns the two slider positions of the card (`hue` primary, `hue2` secondary)
 */
export function cardColorsFromApp(style: AppStyle): { readonly hue: number; readonly hue2: number } {
  return { hue: style.primary, hue2: style.secondary };
}

/**
 * The accent colours of the window for two slider positions.
 * @param input the two slider positions
 * @returns the primary accent, its hover colour and the secondary accent
 */
export function appPalette(input: AppStyle): AppPalette {
  const clock = accentPalette(input);
  return {
    "--primary": clock["--primary"],
    "--primary-container": clock["--primary-2"],
    "--secondary": clock["--secondary"],
  };
}
