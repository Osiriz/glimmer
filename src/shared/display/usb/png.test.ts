import { crc32, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { encodePng } from "./png";

// Read an 8-bit RGBA PNG back; its checksums must fit.
function decode(file: Uint8Array): { width: number; height: number; format: number[]; pixels: Uint8Array } {
  const bytes = Buffer.from(file);
  expect(bytes.subarray(0, 8).toString("latin1")).toBe("\x89PNG\r\n\x1a\n");
  const chunks = new Map<string, Buffer>();
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    expect(bytes.readUInt32BE(at + 8 + length)).toBe(crc32(bytes.subarray(at + 4, at + 8 + length)));
    chunks.set(type, bytes.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  expect([...chunks.keys()]).toEqual(["IHDR", "IDAT", "IEND"]);
  const header = chunks.get("IHDR")!;
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const rows = inflateSync(chunks.get("IDAT")!);
  const stride = width * 4;
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    expect(rows[y * (stride + 1)]).toBe(2);
    for (let x = 0; x < stride; x++) {
      const above = y === 0 ? 0 : pixels[(y - 1) * stride + x]!;
      pixels[y * stride + x] = rows[y * (stride + 1) + 1 + x]! + above;
    }
  }
  return { width, height, format: [...header.subarray(8)], pixels };
}

const rgba = Uint8Array.from({ length: 5 * 3 * 4 }, (_unused, i) => (i * 37) & 0xff);

describe("encodePng", () => {
  it("writes an 8-bit RGBA file with the same colours, every pixel opaque", async () => {
    const { width, height, format, pixels } = decode(await encodePng(rgba, 5, 3));
    expect([width, height]).toEqual([5, 3]);
    expect(format).toEqual([8, 6, 0, 0, 0]);
    expect(pixels).toEqual(rgba.map((value, i) => (i % 4 === 3 ? 255 : value)));
  });

  it("keeps the alpha channel when asked to", async () => {
    expect(decode(await encodePng(rgba, 5, 3, false)).pixels).toEqual(rgba);
  });
});
