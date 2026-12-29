/**
 * A baseline JPEG encoder (ITU-T T.81) for the frames of the Turing USB displays: 4:2:0, the usual Huffman tables and JFIF.
 * The app could let its canvas do this, but the server has nothing for it, and the displays should get the same from both.
 */

import type { DisplaySize } from "../panelDriver";
import { TransientWriteError } from "../serialErrors";

/** The qualities a JPEG is tried with until it is small enough. */
const JPEG_QUALITIES = [90, 75, 55, 35, 15] as const;

/** The order in which the 64 values of a block are stored. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7,
  14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

/** The example quantisation tables of the standard, row by row. */
const LUMA_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22,
  29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103,
  121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA_QUANT = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

/** A Huffman table as the file stores it: how many codes have 1 to 16 bits, and their symbols. */
interface HuffmanSpec {
  readonly counts: readonly number[];
  readonly symbols: readonly number[];
}

/** The example Huffman tables of the standard. */
const LUMA_DC: HuffmanSpec = {
  counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
  symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
const CHROMA_DC: HuffmanSpec = {
  counts: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
  symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
const LUMA_AC: HuffmanSpec = {
  counts: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
  symbols: [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22,
    0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33,
    0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34,
    0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55,
    0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76,
    0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
    0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5,
    0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
    0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1,
    0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
  ],
};
const CHROMA_AC: HuffmanSpec = {
  counts: [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77],
  symbols: [
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13,
    0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62,
    0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29,
    0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54,
    0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75,
    0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94,
    0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3,
    0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
    0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
    0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
  ],
};

/** The symbol for sixteen zeros in a row, and the one for "the rest of the block is zero". */
const SIXTEEN_ZEROS = 0xf0;
const END_OF_BLOCK = 0x00;

/** The code and its length for every symbol. */
interface HuffmanTable {
  readonly codes: Uint16Array;
  readonly lengths: Uint8Array;
}

/**
 * Work out the codes of a Huffman table.
 * @param spec the table as the file stores it
 * @returns the codes by symbol
 */
function huffmanTable(spec: HuffmanSpec): HuffmanTable {
  const codes = new Uint16Array(256);
  const lengths = new Uint8Array(256);
  let code = 0;
  let next = 0;
  spec.counts.forEach((count, i) => {
    for (const symbol of spec.symbols.slice(next, next + count)) {
      codes[symbol] = code++;
      lengths[symbol] = i + 1;
    }
    next += count;
    code <<= 1;
  });
  return { codes, lengths };
}

const TABLES = {
  luma: { dc: huffmanTable(LUMA_DC), ac: huffmanTable(LUMA_AC) },
  chroma: { dc: huffmanTable(CHROMA_DC), ac: huffmanTable(CHROMA_AC) },
};

/** The cosines of the transform: row = frequency, column = position, with the scale of the standard. */
const COSINES = Float32Array.from({ length: 64 }, (_unused, i) => {
  const frequency = i >> 3;
  const scale = frequency === 0 ? Math.SQRT1_2 / 2 : 0.5;
  return scale * Math.cos(((2 * (i & 7) + 1) * frequency * Math.PI) / 16);
});

/**
 * Scale a quantisation table to a quality, like the reference encoder does.
 * @param table the table of the standard
 * @param quality 1 to 100
 * @returns the scaled table, row by row
 */
function scaleQuant(table: readonly number[], quality: number): Uint8Array {
  const scale = quality < 50 ? 5000 / quality : 200 - quality * 2;
  return Uint8Array.from(table, (value) =>
    Math.min(255, Math.max(1, Math.floor((value * scale + 50) / 100))),
  );
}

/** Collects the bits of the picture and the segments around it. */
class JpegWriter {
  private out: Uint8Array;
  private length = 0;
  private bits = 0;
  private bitCount = 0;

  /** @param capacity the expected size; the memory grows when it is not enough */
  constructor(capacity: number) {
    this.out = new Uint8Array(capacity);
  }

  /** @param value the next byte of the file */
  byte(value: number): void {
    if (this.length === this.out.length) {
      const bigger = new Uint8Array(this.out.length * 2);
      bigger.set(this.out);
      this.out = bigger;
    }
    this.out[this.length++] = value;
  }

  /**
   * Write a segment.
   * @param marker the second byte of its marker
   * @param content the content without the length
   */
  segment(marker: number, content: ArrayLike<number>): void {
    const length = content.length + 2;
    for (const value of [0xff, marker, length >> 8, length & 0xff]) this.byte(value);
    for (let i = 0; i < content.length; i++) this.byte(content[i]!);
  }

  /**
   * Add bits to the picture; a byte 0xFF gets a zero after it, so that nobody takes it for a marker.
   * @param value the bits
   * @param count how many (at most 16)
   */
  put(value: number, count: number): void {
    this.bits = (this.bits << count) | (value & ((1 << count) - 1));
    this.bitCount += count;
    while (this.bitCount >= 8) {
      this.bitCount -= 8;
      const byte = (this.bits >> this.bitCount) & 0xff;
      this.byte(byte);
      if (byte === 0xff) this.byte(0);
    }
    // Keep only what is still to be written, so that the shift above never runs over 32 bits.
    this.bits &= (1 << this.bitCount) - 1;
  }

  /** @returns the file, with the last bits filled up and the end marker */
  finish(): Uint8Array {
    if (this.bitCount > 0) this.put(0x7f, 8 - this.bitCount);
    this.byte(0xff);
    this.byte(0xd9);
    return this.out.slice(0, this.length);
  }
}

/** One of the three channels while it is encoded. */
class Channel {
  private readonly quant: Uint8Array;
  private readonly tables: { readonly dc: HuffmanTable; readonly ac: HuffmanTable };
  private readonly writer: JpegWriter;
  private lastDc = 0;
  private readonly rows = new Float32Array(64);
  private readonly values = new Int32Array(64);

  constructor(writer: JpegWriter, quant: Uint8Array, tables: { dc: HuffmanTable; ac: HuffmanTable }) {
    this.writer = writer;
    this.quant = quant;
    this.tables = tables;
  }

  /**
   * Transform, quantise and write a block of 8 by 8 values.
   * @param plane the values, centred around zero
   * @param start where the block starts
   * @param stride the values of one row of the plane
   */
  block(plane: Float32Array, start: number, stride: number): void {
    const { rows, values, quant } = this;
    for (let y = 0; y < 8; y++) {
      const from = start + y * stride;
      for (let u = 0; u < 8; u++) {
        let sum = 0;
        for (let x = 0; x < 8; x++) sum += plane[from + x]! * COSINES[u * 8 + x]!;
        rows[y * 8 + u] = sum;
      }
    }
    for (let u = 0; u < 8; u++) {
      for (let v = 0; v < 8; v++) {
        let sum = 0;
        for (let y = 0; y < 8; y++) sum += rows[y * 8 + u]! * COSINES[v * 8 + y]!;
        const at = v * 8 + u;
        values[at] = Math.round(sum / quant[at]!);
      }
    }
    this.write(values);
  }

  /**
   * Write the quantised values: the first as the difference to the block before, the others with the zeros before them.
   * @param values the values, row by row
   */
  private write(values: Int32Array): void {
    const { dc, ac } = this.tables;
    const difference = values[0]! - this.lastDc;
    this.lastDc = values[0]!;
    this.coefficient(dc, 0, difference);
    let zeros = 0;
    for (let i = 1; i < 64; i++) {
      const value = values[ZIGZAG[i]!]!;
      if (value === 0) {
        zeros++;
        continue;
      }
      for (; zeros >= 16; zeros -= 16) this.symbol(ac, SIXTEEN_ZEROS);
      this.coefficient(ac, zeros, value);
      zeros = 0;
    }
    if (zeros > 0) this.symbol(ac, END_OF_BLOCK);
  }

  /**
   * Write one value: a symbol with the zeros before it and its length in bits, then its bits.
   * @param table the Huffman table
   * @param zeros the zeros before it
   * @param value the value
   */
  private coefficient(table: HuffmanTable, zeros: number, value: number): void {
    const size = 32 - Math.clz32(Math.abs(value));
    this.symbol(table, (zeros << 4) | size);
    this.writer.put(value < 0 ? value - 1 : value, size);
  }

  /**
   * Write the code of a symbol.
   * @param table the Huffman table
   * @param symbol the symbol
   */
  private symbol(table: HuffmanTable, symbol: number): void {
    this.writer.put(table.codes[symbol]!, table.lengths[symbol]!);
  }
}

/**
 * Write a code table as the file holds it.
 * @param id the class and the number of the table
 * @param spec the table
 * @returns its bytes
 */
function huffman(id: number, spec: HuffmanSpec): number[] {
  return [id, ...spec.counts, ...spec.symbols];
}

/**
 * Write everything in front of the picture.
 * @param writer the file
 * @param width the width of the picture
 * @param height the height of the picture
 * @param luma the quantisation table of the brightness
 * @param chroma the quantisation table of the colours
 */
function writeHeader(
  writer: JpegWriter,
  width: number,
  height: number,
  luma: Uint8Array,
  chroma: Uint8Array,
): void {
  writer.byte(0xff);
  writer.byte(0xd8);
  // JFIF 1.1, no unit, 1:1 pixels, no thumbnail.
  writer.segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  writer.segment(0xdb, [0, ...ZIGZAG.map((i) => luma[i]!), 1, ...ZIGZAG.map((i) => chroma[i]!)]);
  // 8 bits, three channels: Y with 2x2 blocks and table 0, Cb and Cr with one block and table 1.
  const size = [height >> 8, height & 0xff, width >> 8, width & 0xff];
  writer.segment(0xc0, [8, ...size, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  writer.segment(0xc4, [
    ...huffman(0x00, LUMA_DC),
    ...huffman(0x10, LUMA_AC),
    ...huffman(0x01, CHROMA_DC),
    ...huffman(0x11, CHROMA_AC),
  ]);
  writer.segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
}

/**
 * Encode a picture as a baseline JPEG.
 * @param rgba the pixels; the alpha is ignored
 * @param width the width of the picture
 * @param height the height of the picture
 * @param quality 1 to 100
 * @returns the file
 */
export function encodeJpeg(rgba: Uint8Array, width: number, height: number, quality: number): Uint8Array {
  const lumaQuant = scaleQuant(LUMA_QUANT, quality);
  const chromaQuant = scaleQuant(CHROMA_QUANT, quality);
  const writer = new JpegWriter(Math.max(4096, (width * height) >> 1));
  writeHeader(writer, width, height, lumaQuant, chromaQuant);
  const luma = new Channel(writer, lumaQuant, TABLES.luma);
  const blue = new Channel(writer, chromaQuant, TABLES.chroma);
  const red = new Channel(writer, chromaQuant, TABLES.chroma);
  // One unit: 16 by 16 pixels, that is four blocks of brightness and one of each colour.
  const y = new Float32Array(256);
  const cb = new Float32Array(64);
  const cr = new Float32Array(64);
  for (let top = 0; top < height; top += 16) {
    for (let left = 0; left < width; left += 16) {
      cb.fill(0);
      cr.fill(0);
      for (let row = 0; row < 16; row++) {
        // Outside of the picture its last row and column go on.
        const line = Math.min(top + row, height - 1) * width;
        for (let column = 0; column < 16; column++) {
          const at = (line + Math.min(left + column, width - 1)) * 4;
          const [r, g, b] = [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!];
          y[row * 16 + column] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          const quarter = (row >> 1) * 8 + (column >> 1);
          cb[quarter]! += (-0.168736 * r - 0.331264 * g + 0.5 * b) / 4;
          cr[quarter]! += (0.5 * r - 0.418688 * g - 0.081312 * b) / 4;
        }
      }
      for (const start of [0, 8, 128, 136]) luma.block(y, start, 16);
      blue.block(cb, 0, 8);
      red.block(cr, 0, 8);
    }
  }
  return writer.finish();
}

/**
 * Encode a picture as a JPEG that is not bigger than the panel takes.
 * @param rgba the pixels
 * @param size the size of the picture
 * @param maxBytes the biggest file
 * @returns the file in the best quality that fits
 * @throws TransientWriteError when even the worst quality is too big
 */
export function jpegWithinLimit(rgba: Uint8Array, size: DisplaySize, maxBytes: number): Uint8Array {
  for (const quality of JPEG_QUALITIES) {
    const jpeg = encodeJpeg(rgba, size.width, size.height, quality);
    if (jpeg.length <= maxBytes) return jpeg;
  }
  throw new TransientWriteError(new Error("The picture does not fit into a frame of the display."));
}
