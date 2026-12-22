// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2021 Matthieu Houdebine (mathoudebine) and contributors (turing-smart-screen-python, the original)
// Copyright (C) 2026 Leonard Flake (TypeScript port and changes)

/**
 * RGB565 serialization (little-endian), a 1:1 port of library/lcd/serialize.py
 *
 * Works on a plain RGBA buffer (Uint8ClampedArray as produced by canvas
 * getImageData) so it can run in a WebWorker / main thread / tests.
 *
 * Performance notes:
 * - Reads each pixel as one 32-bit word (little-endian) instead of 4 byte reads.
 * - Writes the packed 16-bit value directly into a reusable Uint16Array, so no
 *   per-frame allocation happens for the conversion buffer (avoids GC churn in
 *   long-running loops).
 */

export interface RgbaImage {
  /** RGBA interleaved, length = width * height * 4 */
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/**
 * Reusable RGB565 conversion buffer (avoids per-frame allocation).
 * The internal Uint16Array doubles as the byte view returned by convert().
 */
export class Rgb565Buffer {
  private readonly out: Uint16Array;

  constructor(pixelCount: number) {
    // RGB565 buffer is little-endian bytes; on all supported (little-endian)
    // platforms Uint16Array -> Uint8Array view yields the correct byte order.
    this.out = new Uint16Array(pixelCount);
  }

  /**
   * Convert an RGBA image to RGB565 (little-endian) bytes.
   * Writes into the reusable internal buffer and returns its byte view.
   * Mirrors image_to_RGB565(image, "little") from the Python library.
   * @param image the RGBA image (interleaved data + dimensions)
   * @returns a Uint8Array view of the internal RGB565 buffer
   */
  convert(image: RgbaImage): Uint8Array {
    const { data, width, height } = image;
    const pixelCount = width * height;
    const out = this.out;

    // View the RGBA data as 32-bit words (0xAABBGGRR on little-endian)
    const u32 = new Uint32Array(data.buffer, data.byteOffset, pixelCount);

    for (let i = 0; i < pixelCount; i++) {
      const w = u32[i]!;
      const r = w & 0xff;
      const g = (w >>> 8) & 0xff;
      const b = (w >>> 16) & 0xff;
      out[i] = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
    }

    return new Uint8Array(out.buffer);
  }

  /** Byte length of the RGB565 buffer (width*height*2).
   *  @returns the buffer size in bytes */
  get byteLength(): number {
    return this.out.length * 2;
  }
}

/**
 * Convenience one-shot conversion (allocates a fresh buffer each call).
 * For repeated use (e.g. per-frame rendering), instantiate an Rgb565Buffer.
 * @param image the RGBA image (interleaved data + dimensions)
 * @returns a freshly allocated RGB565 byte buffer
 */
export function imageToRgb565LE(image: RgbaImage): Uint8Array {
  return new Rgb565Buffer(image.width * image.height).convert(image);
}
