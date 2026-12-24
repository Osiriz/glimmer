/**
 * Turns the picture of the content into a frame in the pixel format of the panel. Both the app and the server convert
 * with it, so a new format only has to be added here.
 */

import type { PixelFormat } from "./panelDriver";
import { Rgb565Buffer, type RgbaImage } from "./rgb565";

/** A converter for frames of one size. */
export interface FrameConverter {
  readonly format: PixelFormat;
  /**
   * Convert a picture. The result may share its memory with the picture or with the next result.
   * @param image the picture
   * @returns the frame
   */
  convert(image: RgbaImage): Uint8Array;
}

/**
 * Build the converter of a panel.
 * @param format the pixel format of the panel
 * @param pixelCount the pixels of a frame
 * @returns the converter
 */
export function createFrameConverter(format: PixelFormat, pixelCount: number): FrameConverter {
  if (format === "rgba") {
    return {
      format,
      // The diff compares whole pixels, so the bytes have to start where a 32-bit number may start.
      convert: ({ data }) =>
        data.byteOffset % 4 === 0
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : Uint8Array.from(data),
    };
  }
  const buffer = new Rgb565Buffer(pixelCount);
  return { format, convert: (image) => buffer.convert(image) };
}
