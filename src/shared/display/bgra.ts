/**
 * Channel order of a captured view bitmap: the main process hands over BGRA bytes (Windows,
 * electron#12625), an ImageData needs RGBA.
 */

/**
 * Copy a BGRA bitmap into an RGBA buffer (red and blue swapped, green and alpha kept).
 * Works on 32-bit words (one step per pixel instead of four byte copies) when the source is
 * aligned to 4 bytes, byte by byte otherwise. The destination is written in place, so the caller
 * can reuse one buffer for every frame.
 * @param source the BGRA bytes (a whole number of pixels)
 * @param target the RGBA bytes: a buffer of its own (offset 0) of the same length as the source
 */
export function bgraToRgba(source: Uint8Array, target: Uint8ClampedArray): void {
  if (source.byteOffset % 4 === 0) {
    const from = new Uint32Array(source.buffer, source.byteOffset, source.byteLength / 4);
    const to = new Uint32Array(target.buffer, 0, source.byteLength / 4);
    for (let i = 0; i < from.length; i++) {
      const word = from[i]!;
      // Little endian: a BGRA pixel reads 0xAARRGGBB, an RGBA pixel 0xAABBGGRR.
      to[i] = (word & 0xff00ff00) | ((word & 0xff) << 16) | ((word >>> 16) & 0xff);
    }
    return;
  }
  for (let o = 0; o + 3 < source.length; o += 4) {
    target[o] = source[o + 2]!;
    target[o + 1] = source[o + 1]!;
    target[o + 2] = source[o]!;
    target[o + 3] = source[o + 3]!;
  }
}
