/**
 * PNG in and out of the pipeline: Chromium hands over its screenshots as PNG, the pipeline wants RGBA; the
 * simulated display and the preview of the status page write PNG again.
 * pngjs is pure JavaScript, so nothing native beyond serialport is needed (3 ms per frame).
 */

import { PNG } from "pngjs";
import type { RgbaImage } from "../../../src/shared/display/rgb565";

/**
 * Decode a PNG to RGBA.
 * @param png the file's bytes
 * @returns the pixels, four bytes each
 * @throws Error when the bytes are no valid PNG
 */
export function decodePng(png: Uint8Array): RgbaImage {
  const image = PNG.sync.read(Buffer.from(png.buffer, png.byteOffset, png.byteLength));
  return { data: image.data, width: image.width, height: image.height };
}

/**
 * Encode RGBA pixels as an opaque PNG (the panel has no transparency).
 * @param image the pixels, four bytes each
 * @returns the file's bytes
 */
export function encodePng(image: RgbaImage): Buffer {
  return PNG.sync.write({ width: image.width, height: image.height, data: image.data }, { colorType: 2 });
}

/**
 * Turn the panel's RGB565 (little-endian) back into RGBA, for the simulated display and the preview. Each channel
 * is widened the way a panel shows it: the high bits repeated into the low ones.
 * @param rgb565 two bytes per pixel
 * @param width the image width
 * @param height the image height
 * @returns the pixels, four bytes each
 */
export function rgb565ToRgba(rgb565: Uint8Array, width: number, height: number): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel++) {
    const value = rgb565[pixel * 2]! | (rgb565[pixel * 2 + 1]! << 8);
    const r = value >> 11;
    const g = (value >> 5) & 0x3f;
    const b = value & 0x1f;
    data[pixel * 4] = (r << 3) | (r >> 2);
    data[pixel * 4 + 1] = (g << 2) | (g >> 4);
    data[pixel * 4 + 2] = (b << 3) | (b >> 2);
    data[pixel * 4 + 3] = 255;
  }
  return { data, width, height };
}
