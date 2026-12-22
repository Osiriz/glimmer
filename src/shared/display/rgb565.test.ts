import { describe, expect, it } from "vitest";
import { Rgb565Buffer, imageToRgb565LE, type RgbaImage } from "./rgb565";

/** Pack one {r,g,b} pixel into an RGBA row (alpha = 0xff).
 *  @param pixels - list of {r,g,b} tuples to pack
 *  @returns a Uint8ClampedArray of RGBA data for the given pixels */
function rgba(...pixels: Array<[number, number, number]>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b], i) => {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 0xff;
  });
  return data;
}

describe("Rgb565Buffer", () => {
  it("converts a single pixel to little-endian RGB565", () => {
    const buffer = new Rgb565Buffer(1);
    const out = buffer.convert({ data: rgba([255, 0, 0]), width: 1, height: 1 });

    expect([...out]).toEqual([0x00, 0xf8]); // red   0xF800 LE
  });

  it("encodes known colors correctly", () => {
    const buffer = new Rgb565Buffer(3);
    const out = buffer.convert({
      data: rgba([255, 0, 0], [0, 255, 0], [0, 0, 255]),
      width: 3,
      height: 1,
    });

    expect([...out]).toEqual([
      0x00,
      0xf8, // red
      0xe0,
      0x07, // green
      0x1f,
      0x00, // blue
    ]);
  });

  it("rounds down channel precision (5-6-5 bit loss)", () => {
    const buffer = new Rgb565Buffer(1);
    const out = buffer.convert({ data: rgba([8, 4, 2]), width: 1, height: 1 });

    // green is 5-6-5 precision: red 8>>3=1, green 4>>2=1, blue 2>>3=0 -> 0x0820
    expect([...out]).toEqual([0x20, 0x08]);
  });

  it("handles multi-row images in row-major order", () => {
    const buffer = new Rgb565Buffer(4);
    const out = buffer.convert({
      data: rgba([255, 0, 0], [255, 0, 0], [0, 0, 255], [0, 0, 255]),
      width: 2,
      height: 2,
    });

    expect([...out]).toEqual([0x00, 0xf8, 0x00, 0xf8, 0x1f, 0x00, 0x1f, 0x00]);
  });

  it("writes into the reusable buffer without reallocating", () => {
    const buffer = new Rgb565Buffer(1);
    const first = buffer.convert({ data: rgba([255, 0, 0]), width: 1, height: 1 });
    const second = buffer.convert({ data: rgba([0, 255, 0]), width: 1, height: 1 });

    expect(first.buffer).toBe(second.buffer);
    expect([...second]).toEqual([0xe0, 0x07]);
  });

  it("exposes the byte length for width*height*2", () => {
    const buffer = new Rgb565Buffer(4);
    expect(buffer.byteLength).toBe(8);
  });

  it("reads correctly from a subarray with a non-zero byte offset", () => {
    const buffer = new Rgb565Buffer(1);
    const backing = new Uint8Array(8);
    backing[4] = 0; // (r)
    backing[5] = 255; // (g)
    backing[6] = 0; // (b)
    backing[7] = 0xff; // (a)
    const image: RgbaImage = { data: backing.subarray(4, 8), width: 1, height: 1 };

    const out = buffer.convert(image);

    expect([...out]).toEqual([0xe0, 0x07]);
  });
});

describe("imageToRgb565LE", () => {
  it("returns a freshly allocated RGB565 buffer", () => {
    const a = imageToRgb565LE({ data: rgba([255, 0, 0]), width: 1, height: 1 });
    const b = imageToRgb565LE({ data: rgba([255, 0, 0]), width: 1, height: 1 });

    expect([...a]).toEqual([0x00, 0xf8]);
    expect(a.buffer).not.toBe(b.buffer);
  });
});

describe("Rgb565Buffer with a smaller image than its size", () => {
  it("leaves the pixels after the image alone", () => {
    const buffer = new Rgb565Buffer(3);
    buffer.convert({ data: rgba([255, 255, 255], [255, 255, 255], [255, 255, 255]), width: 3, height: 1 });
    const out = buffer.convert({ data: rgba([0, 0, 0], [0, 0, 0]), width: 2, height: 1 });
    expect([...out]).toEqual([0, 0, 0, 0, 0xff, 0xff]);
  });
});
