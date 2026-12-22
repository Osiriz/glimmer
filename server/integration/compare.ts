/** How much two pictures of the display may differ. */

import type { RgbaImage } from "../../src/shared/display/rgb565";

/** A channel may be off by one step of the display's red and blue. */
const MAX_CHANNEL_STEP = 8;
/** At most this share of the pixels may be off by more. */
export const MAX_DIFFERENT_SHARE = 0.001;

/**
 * The share of the pixels that differ visibly.
 * @param a one picture
 * @param b the other
 * @returns 0 to 1; 1 when the sizes differ
 */
export function differentShare(a: RgbaImage, b: RgbaImage): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  const pixels = a.width * a.height;
  let different = 0;
  for (let pixel = 0; pixel < pixels; pixel++) {
    const at = pixel * 4;
    const off = [0, 1, 2].some((c) => Math.abs(a.data[at + c]! - b.data[at + c]!) > MAX_CHANNEL_STEP);
    if (off) different++;
  }
  return different / pixels;
}
