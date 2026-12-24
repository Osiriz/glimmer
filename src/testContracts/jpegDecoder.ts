/** A small baseline JPEG decoder for the tests of the encoder: it reads only what is in the file, tables included. */

/** The decoded picture: brightness only, which is enough to tell pictures apart, and the mean colour differences. */
export interface DecodedJpeg {
  readonly width: number;
  readonly height: number;
  /** One value from 0 to 255 per pixel. */
  readonly luma: Float64Array;
  /** Cb and Cr of every unit of 16x16 pixels, averaged (128 is grey). */
  readonly colours: readonly (readonly [number, number])[];
}

interface Segment {
  readonly marker: number;
  readonly data: Uint8Array;
}

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7,
  14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

function split(file: Uint8Array): { segments: Segment[]; scan: Uint8Array } {
  if (file[0] !== 0xff || file[1] !== 0xd8) throw new Error("No JPEG.");
  const segments: Segment[] = [];
  let at = 2;
  for (;;) {
    if (file[at] !== 0xff) throw new Error(`No marker at ${at}.`);
    const marker = file[at + 1]!;
    const length = (file[at + 2]! << 8) | file[at + 3]!;
    segments.push({ marker, data: file.subarray(at + 4, at + 2 + length) });
    at += 2 + length;
    if (marker === 0xda) break;
  }
  if (file.at(-2) !== 0xff || file.at(-1) !== 0xd9) throw new Error("The end marker is missing.");
  const scan: number[] = [];
  for (; at < file.length - 2; at++) {
    scan.push(file[at]!);
    if (file[at] !== 0xff) continue;
    if (file[at + 1] !== 0) throw new Error("A marker inside of the picture.");
    at++;
  }
  return { segments, scan: Uint8Array.from(scan) };
}

function huffman(data: Uint8Array): Map<number, Map<string, number>> {
  const tables = new Map<number, Map<string, number>>();
  for (let at = 0; at < data.length;) {
    const id = data[at]!;
    const counts = data.subarray(at + 1, at + 17);
    let symbol = at + 17;
    let code = 0;
    const table = new Map<string, number>();
    counts.forEach((count, i) => {
      for (let n = 0; n < count; n++) table.set((code++).toString(2).padStart(i + 1, "0"), data[symbol++]!);
      code <<= 1;
    });
    tables.set(id, table);
    at = symbol;
  }
  return tables;
}

const mean = (values: Float64Array) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Decode a baseline JPEG with 4:2:0 colours.
 * @param file the file
 * @returns the picture
 */
export function decodeJpeg(file: Uint8Array): DecodedJpeg {
  const { segments, scan } = split(file);
  const find = (marker: number) => {
    const found = segments.find((segment) => segment.marker === marker);
    if (!found) throw new Error(`Segment ${marker.toString(16)} is missing.`);
    return found.data;
  };
  const quant = find(0xdb);
  const frame = find(0xc0);
  const height = (frame[1]! << 8) | frame[2]!;
  const width = (frame[3]! << 8) | frame[4]!;
  if (frame[7] !== 0x22 || frame[10] !== 0x11 || frame[13] !== 0x11) throw new Error("Not 4:2:0.");
  const tables = huffman(find(0xc4));
  // Three components, the brightness with the first tables and both colours with the second ones, all coefficients.
  if (find(0xda).join() !== "3,1,0,2,17,3,17,0,63,0") throw new Error("Not one baseline scan.");
  let bit = 0;
  const nextBit = () => {
    if (bit >> 3 >= scan.length) throw new Error("The picture ends too early.");
    const value = (scan[bit >> 3]! >> (7 - (bit & 7))) & 1;
    bit++;
    return value;
  };
  const symbolOf = (id: number) => {
    const table = tables.get(id)!;
    let code = "";
    while (code.length <= 16) {
      code += nextBit();
      const symbol = table.get(code);
      if (symbol !== undefined) return symbol;
    }
    throw new Error("Unknown code.");
  };
  const bitsOf = (count: number) => {
    let value = 0;
    for (let i = 0; i < count; i++) value = (value << 1) | nextBit();
    return count > 0 && value < 1 << (count - 1) ? value - (1 << count) + 1 : value;
  };
  const last = [0, 0, 0];
  const block = (channel: number): Float64Array => {
    const id = channel === 0 ? 0 : 1;
    const values = new Float64Array(64);
    last[channel]! += bitsOf(symbolOf(id));
    values[0] = last[channel]! * quant[id * 65 + 1]!;
    for (let i = 1; i < 64; i++) {
      const symbol = symbolOf(0x10 | id);
      if (symbol === 0) break;
      i += symbol >> 4;
      values[ZIGZAG[i]!] = bitsOf(symbol & 15) * quant[id * 65 + 1 + i]!;
    }
    const out = new Float64Array(64);
    for (let p = 0; p < 64; p++) {
      let sum = 0;
      for (let f = 0; f < 64; f++) {
        if (values[f] === 0) continue;
        const [u, v] = [f & 7, f >> 3];
        const scale = (u ? 1 : Math.SQRT1_2) * (v ? 1 : Math.SQRT1_2) * 0.25;
        const x = Math.cos(((2 * (p & 7) + 1) * u * Math.PI) / 16);
        sum += scale * values[f]! * x * Math.cos(((2 * (p >> 3) + 1) * v * Math.PI) / 16);
      }
      out[p] = Math.min(255, Math.max(0, sum + 128));
    }
    return out;
  };
  const luma = new Float64Array(width * height);
  const colours: [number, number][] = [];
  for (let top = 0; top < height; top += 16) {
    for (let left = 0; left < width; left += 16) {
      for (const [dx, dy] of [
        [0, 0],
        [8, 0],
        [0, 8],
        [8, 8],
      ] as const) {
        block(0).forEach((value, p) => {
          const [x, y] = [left + dx + (p & 7), top + dy + (p >> 3)];
          if (x < width && y < height) luma[y * width + x] = value;
        });
      }
      colours.push([mean(block(1)), mean(block(2))]);
    }
  }
  // The last byte is filled up with ones.
  const rest = scan.length * 8 - bit;
  if (rest >= 8) throw new Error("There is something behind the picture.");
  while (bit < scan.length * 8)
    if (nextBit() !== 1) throw new Error("The last byte is not filled with ones.");
  return { width, height, luma, colours };
}
