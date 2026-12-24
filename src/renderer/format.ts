/**
 * Pure display-text helpers for the renderer UI. Kept DOM-free so every string
 * the user sees for a control value is defined (and tested) in exactly one place.
 */

import type { DisplaySize } from "../shared/display/panelDriver";
import { t } from "../shared/i18n/translate";
import { BRIGHTNESS_MAX } from "../shared/settings";

/** Resolution and orientation label derived from an orientation `<select>` value. */
export interface OrientationLabel {
  readonly resolution: string;
  readonly label: string;
}

/**
 * Brightness readout next to the slider.
 * @param level the brightness in percent
 * @returns e.g. "15% (max. 60%)" (the spacing before the percent sign follows the language)
 */
export function formatBrightnessReadout(level: number | string): string {
  return t("settings.brightnessReadout", { level, max: BRIGHTNESS_MAX });
}

/**
 * Describe an orientation select value.
 * @param orientation the select value (e.g. "reverse_landscape")
 * @param size the size of the display in portrait
 * @returns the pixel resolution and the Portrait/Landscape label
 */
export function describeOrientation(orientation: string, size: DisplaySize): OrientationLabel {
  return orientation.includes("landscape")
    ? { resolution: `${size.height}×${size.width}`, label: t("orientation.landscape") }
    : { resolution: `${size.width}×${size.height}`, label: t("orientation.portrait") };
}

/**
 * Clamp a brightness value to the supported range.
 * @param value the raw slider value
 * @returns the value limited to 0..BRIGHTNESS_MAX
 */
export function clampBrightness(value: number): number {
  return Math.max(0, Math.min(value, BRIGHTNESS_MAX));
}
