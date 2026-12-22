/**
 * The colour wheel of the colour sliders. Dependency-free, so the card pages use it without bundling zod.
 */

/** Slider steps of the accent colour (one full turn of the colour wheel). */
export const HUE_STEPS = 256;

/**
 * Slider position to degrees on the colour wheel.
 * @param step the slider position (wraps around, fractions are rounded)
 * @returns the hue in degrees, 0 ≤ hue < 360
 */
export function hueDegrees(step: number): number {
  const whole = Number.isFinite(step) ? Math.round(step) : 0;
  const wrapped = ((whole % HUE_STEPS) + HUE_STEPS) % HUE_STEPS;
  return (wrapped * 360) / HUE_STEPS;
}

/**
 * A colour in CSS hsl() notation.
 * @param hue the hue in degrees (wrapped into 0–360)
 * @param saturation in percent
 * @param lightness in percent
 * @param alpha optional opacity 0–1
 * @returns for example "hsl(186 100% 50%)" or "hsl(186 100% 50% / 0.55)"
 */
export function hsl(hue: number, saturation: number, lightness: number, alpha?: number): string {
  const h = Math.round((((hue % 360) + 360) % 360) * 10) / 10;
  const base = `hsl(${h} ${Math.round(saturation)}% ${Math.round(lightness)}%`;
  return alpha === undefined ? `${base})` : `${base} / ${alpha})`;
}
