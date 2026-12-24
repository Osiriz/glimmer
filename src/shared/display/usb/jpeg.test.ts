import { describe, expect, it } from "vitest";
import { decodeJpeg } from "../../../testContracts/jpegDecoder";
import { encodeJpeg } from "./jpeg";

type Colour = readonly [number, number, number];

function picture(width: number, height: number, colourAt: (x: number, y: number) => Colour): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) out.set([...colourAt(x, y), 255], (y * width + x) * 4);
  return out;
}

const brightness = ([r, g, b]: Colour) => 0.299 * r + 0.587 * g + 0.114 * b;

// The mean distance of the brightness of every pixel.
function meanError(rgba: Uint8Array, luma: Float64Array): number {
  let sum = 0;
  luma.forEach((value, i) => {
    sum += Math.abs(value - brightness([rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!]));
  });
  return sum / luma.length;
}

// Repeatable noise.
function noise(): () => number {
  let seed = 7;
  return () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >> 23;
}

describe("encodeJpeg", () => {
  it.each([
    ["whole units", 32, 48],
    ["a size that ends inside of a unit", 37, 21],
    ["a single pixel", 1, 1],
    ["a width that needs two bytes", 272, 16],
    ["a height that needs two bytes", 16, 272],
  ])("writes a picture a decoder reads back: %s", (_name, width, height) => {
    const rgba = picture(width, height, (x, y) => [(x * 5) % 256, (y * 4) % 256, ((x + y) * 2) % 256]);
    const decoded = decodeJpeg(encodeJpeg(rgba, width, height, 95));
    expect([decoded.width, decoded.height]).toEqual([width, height]);
    expect(meanError(rgba, decoded.luma)).toBeLessThan(2);
  });

  it.each([
    ["red", [255, 0, 0], [85, 255]],
    ["blue", [0, 0, 255], [255, 107]],
    ["grey", [90, 90, 90], [128, 128]],
  ] as const)("keeps the colour: %s", (_name, colour, [blue, red]) => {
    const decoded = decodeJpeg(
      encodeJpeg(
        picture(16, 16, () => colour),
        16,
        16,
        95,
      ),
    );
    expect(Math.abs(decoded.colours[0]![0] - blue)).toBeLessThan(3);
    expect(Math.abs(decoded.colours[0]![1] - red)).toBeLessThan(3);
    expect(Math.abs(decoded.luma[0]! - brightness(colour))).toBeLessThan(3);
  });

  it("survives noise, which fills every code length, and grows beyond its first memory", () => {
    const next = noise();
    const rgba = picture(80, 80, () => [next(), next(), next()]);
    const file = encodeJpeg(rgba, 80, 80, 100);
    expect(file.length).toBeGreaterThan(4096);
    expect(meanError(rgba, decodeJpeg(file).luma)).toBeLessThan(3);
  });

  it("gets smaller and worse with a lower quality", () => {
    const next = noise();
    const rgba = picture(64, 64, (x) => [x * 2 + (next() >> 2), x * 3, 40]);
    const [good, bad] = [encodeJpeg(rgba, 64, 64, 90), encodeJpeg(rgba, 64, 64, 15)];
    expect(bad.length).toBeLessThan(good.length / 2);
    expect(meanError(rgba, decodeJpeg(bad).luma)).toBeGreaterThan(meanError(rgba, decodeJpeg(good).luma));
  });

  it("writes long runs of zeros, up to the end of a block", () => {
    // Fine stripes put the only value of a block at its end; the zeros before it need the code for sixteen of them.
    const rgba = picture(16, 16, (x, y) => ((x + y) % 2 === 0 ? [255, 255, 255] : [0, 0, 0]));
    expect(meanError(rgba, decodeJpeg(encodeJpeg(rgba, 16, 16, 90)).luma)).toBeLessThan(8);
  });

  it("gives every unit its own colour", () => {
    const colours: Colour[] = [
      [255, 0, 0],
      [0, 0, 255],
      [90, 90, 90],
      [0, 255, 0],
    ];
    const rgba = picture(32, 32, (x, y) => colours[(y >> 4) * 2 + (x >> 4)]!);
    const decoded = decodeJpeg(encodeJpeg(rgba, 32, 32, 95));
    const expected = [
      [85, 255],
      [255, 107],
      [128, 128],
      [44, 21],
    ];
    decoded.colours.flat().forEach((value, i) => {
      expect(Math.abs(value - expected.flat()[i]!)).toBeLessThan(4);
    });
  });

  it("ends every picture with a whole byte, wherever its last bit falls", () => {
    const next = noise();
    for (let i = 0; i < 40; i++) {
      const rgba = picture(16, 16, () => [next(), next(), next()]);
      expect(() => decodeJpeg(encodeJpeg(rgba, 16, 16, 75))).not.toThrow();
    }
  });

  it.each([
    // The first number of the table in the standard is 16.
    [15, 53],
    [50, 16],
    [75, 8],
    [90, 3],
  ])("scales the table of the standard for quality %i", (quality, first) => {
    const file = encodeJpeg(new Uint8Array(4), 1, 1, quality);
    const table = file.findIndex((byte, i) => byte === 0xff && file[i + 1] === 0xdb);
    expect(file[table + 5]).toBe(first);
  });

  it("is a JFIF file", () => {
    const file = encodeJpeg(new Uint8Array(4), 1, 1, 75);
    expect(new TextDecoder().decode(file.subarray(6, 11))).toBe("JFIF\0");
  });
});
