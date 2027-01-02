/**
 * The colour of the LEDs on the back of a display (today only the XuanFang "flagship"): the primary colour of the app,
 * dimmed by a brightness of its own. An LED shows a colour far paler than a screen does, so the colour is fully
 * saturated at half lightness, without the lift the palette gives blue text.
 */

import { hueDegrees } from "./hue";

/** Red, green and blue, 0 to 255 each. */
export type Rgb = readonly [red: number, green: number, blue: number];

/**
 * One channel of a fully saturated colour.
 * @param degrees the hue
 * @param offset where the channel starts on the wheel: 5 for red, 3 for green, 1 for blue
 * @returns the share of the channel, 0 to 1
 */
function channel(degrees: number, offset: number): number {
  const position = (offset + degrees / 60) % 6;
  return 1 - Math.max(0, Math.min(position, 4 - position, 1));
}

/**
 * The colour to send to the LEDs.
 * @param primary the slider position of the primary colour, 0 to 255
 * @param brightness the brightness of the LEDs in percent, 0 (off) to 100
 * @returns red, green and blue
 */
export function ledColor(primary: number, brightness: number): Rgb {
  const degrees = hueDegrees(primary);
  const full = (255 * Math.min(100, Math.max(0, brightness))) / 100;
  const part = (offset: number): number => Math.round(channel(degrees, offset) * full);
  return [part(5), part(3), part(1)];
}
