import { describe, expect, it } from "vitest";
import { imageToRgb565LE } from "../../../src/shared/display/rgb565";
import { decodePng, encodePng, rgb565ToRgba } from "./pngFrame";

/**
 * A small RGBA image: red, green, blue, white.
 * @returns the image
 */
function fourPixels(): { data: Uint8Array; width: number; height: number } {
  return {
    width: 2,
    height: 2,
    data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]),
  };
}

describe("encodePng and decodePng", () => {
  it("round-trip the pixels of an opaque image", () => {
    const png = encodePng(fourPixels());
    expect([...png.subarray(1, 4)].map((byte) => String.fromCodePoint(byte)).join("")).toBe("PNG");
    const decoded = decodePng(new Uint8Array(png));
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect([...decoded.data]).toEqual([...fourPixels().data]);
  });

  it("writes RGB without an alpha channel: the panel has no transparency", () => {
    // Byte 25 of a PNG is the colour type of its header; 2 is RGB.
    expect(encodePng(fourPixels())[25]).toBe(2);
  });

  it("decodes from a view into a larger buffer", () => {
    const png = encodePng(fourPixels());
    const padded = new Uint8Array(png.length + 8);
    padded.set(png, 4);
    expect(decodePng(padded.subarray(4, 4 + png.length)).width).toBe(2);
  });

  it("refuses bytes that are no PNG", () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow();
  });
});

describe("rgb565ToRgba", () => {
  it("restores pure colours exactly and widens each channel to the full range", () => {
    const image = fourPixels();
    const back = rgb565ToRgba(imageToRgb565LE(image), 2, 2);
    expect([...back.data]).toEqual([...image.data]);
  });

  it("keeps a mid grey within one RGB565 step", () => {
    const grey = { width: 1, height: 1, data: new Uint8Array([128, 128, 128, 255]) };
    const back = rgb565ToRgba(imageToRgb565LE(grey), 1, 1);
    for (const channel of back.data.subarray(0, 3)) expect(Math.abs(channel - 128)).toBeLessThanOrEqual(8);
    expect(back.data[3]).toBe(255);
  });
});
