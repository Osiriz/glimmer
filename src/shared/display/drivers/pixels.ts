/** Turning and repacking pictures for the panels that do not do it themselves. */

import { Orientation, type DisplaySize } from "../panelDriver";
import type { PictureRect } from "./panelBase";

/** Clockwise quarter turns. */
export type QuarterTurns = 0 | 1 | 2 | 3;

/** The clockwise quarter turns into the picture of a USB display that is built in landscape. */
export const TURNS_LANDSCAPE_PANEL: Readonly<Record<Orientation, QuarterTurns>> = {
  [Orientation.PORTRAIT]: 3,
  [Orientation.REVERSE_PORTRAIT]: 1,
  [Orientation.LANDSCAPE]: 0,
  [Orientation.REVERSE_LANDSCAPE]: 2,
};

/**
 * Turn a picture clockwise.
 * @param pixels the packed pixels; the memory must be aligned to the pixel size
 * @param size the size of the picture
 * @param bytesPerPixel 2 or 4
 * @param turns the clockwise quarter turns
 * @returns the turned picture; the same memory without a turn
 */
export function turnPixels(
  pixels: Uint8Array,
  size: DisplaySize,
  bytesPerPixel: number,
  turns: QuarterTurns,
): Uint8Array {
  if (turns === 0) return pixels;
  const { width, height } = size;
  const count = width * height;
  const [from, to] =
    bytesPerPixel === 2
      ? [new Uint16Array(pixels.buffer, pixels.byteOffset, count), new Uint16Array(count)]
      : [new Uint32Array(pixels.buffer, pixels.byteOffset, count), new Uint32Array(count)];
  // Where the first pixel goes, and how far a step to the right or down moves in the turned picture.
  const [start, right, down] = {
    1: [height - 1, height, -1],
    2: [count - 1, -1, -width],
    3: [(width - 1) * height, -height, 1],
  }[turns] as [number, number, number];
  let source = 0;
  for (let y = 0; y < height; y++) {
    let target = start + y * down;
    for (let x = 0; x < width; x++, target += right) to[target] = from[source++]!;
  }
  return new Uint8Array(to.buffer);
}

/**
 * Where a rectangle of a picture is after the picture was turned clockwise.
 * @param rect the rectangle
 * @param frame the size of the whole picture before the turn
 * @param turns the clockwise quarter turns
 * @returns the rectangle in the turned picture
 */
export function turnRect(rect: PictureRect, frame: DisplaySize, turns: QuarterTurns): PictureRect {
  const { x, y, width, height } = rect;
  const fromRight = frame.width - x - width;
  const fromBottom = frame.height - y - height;
  switch (turns) {
    case 0:
      return rect;
    case 1:
      return { x: fromBottom, y: x, width: height, height: width };
    case 2:
      return { x: fromRight, y: fromBottom, width, height };
    case 3:
      return { x: y, y: fromRight, width: height, height: width };
  }
}

/**
 * Swap the two bytes of every RGB565 pixel in place (little-endian to big-endian).
 * @param pixels the packed pixels
 * @returns the same memory
 */
export function toBigEndian565(pixels: Uint8Array): Uint8Array {
  for (let i = 0; i < pixels.length; i += 2) {
    const low = pixels[i]!;
    pixels[i] = pixels[i + 1]!;
    pixels[i + 1] = low;
  }
  return pixels;
}

/**
 * Darken a picture for a panel whose backlight cannot be dimmed. The values are gamma encoded, so the factor is too: the
 * light then falls like that of a dimmed backlight.
 * @param rgba the RGBA picture
 * @param level the brightness in percent; 0 is black, 100 changes nothing
 * @returns the darkened picture with the same alpha; the same memory at 100
 */
export function dimPixels(rgba: Uint8Array, level: number): Uint8Array {
  const share = Math.min(Math.max(level, 0), 100) / 100;
  if (share === 1) return rgba;
  const factor = share ** (1 / 2.2);
  const table = Uint8Array.from({ length: 256 }, (_, value) => Math.round(value * factor));
  const out = rgba.slice();
  for (let i = 0; i < out.length; i += 4) {
    out[i] = table[out[i]!]!;
    out[i + 1] = table[out[i + 1]!]!;
    out[i + 2] = table[out[i + 2]!]!;
  }
  return out;
}
