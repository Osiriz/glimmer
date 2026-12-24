/**
 * A PNG encoder for the frames of the Turing USB displays. It only writes 8-bit RGBA, because some of them do not show any
 * other kind, and uses the compression streams of the browser and of Node.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
/** 8 bits per channel, RGBA, the default compression and filter methods, not interlaced. */
const RGBA_FORMAT = [8, 6, 0, 0, 0] as const;
/** The filter of every row: the difference to the row above, which is mostly zero in the picture of a card. */
const FILTER_UP = 2;

/** The table of the checksum of the chunks (CRC-32). */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_unused, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

/**
 * The checksum of a chunk.
 * @param data the type and the content of the chunk
 * @returns the CRC-32
 */
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return ~crc >>> 0;
}

/**
 * Build a chunk.
 * @param type the four letters of its type
 * @param content the content
 * @returns the chunk with its length and checksum
 */
function chunk(type: string, content: Uint8Array): Uint8Array {
  const out = new Uint8Array(content.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, content.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(content, 8);
  view.setUint32(content.length + 8, crc32(out.subarray(4, content.length + 8)));
  return out;
}

/**
 * Compress in the zlib format.
 * @param data the bytes
 * @returns the compressed bytes
 */
async function deflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Encode a picture as an 8-bit RGBA PNG.
 * @param rgba the pixels
 * @param width the width of the picture
 * @param height the height of the picture
 * @param opaque whether the alpha channel is ignored and every pixel covers what is under it (default); false keeps it
 * @returns the file
 */
export async function encodePng(
  rgba: Uint8Array,
  width: number,
  height: number,
  opaque = true,
): Promise<Uint8Array> {
  const rowBytes = width * 4;
  const rows = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const from = y * rowBytes;
    const to = y * (rowBytes + 1);
    rows[to] = FILTER_UP;
    for (let x = 0; x < rowBytes; x++) {
      const alpha = opaque && (x & 3) === 3;
      const value = alpha ? 0xff : rgba[from + x]!;
      const above = y === 0 ? 0 : alpha ? 0xff : rgba[from + x - rowBytes]!;
      rows[to + 1 + x] = value - above;
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set(RGBA_FORMAT, 8);
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
    chunk("IDAT", await deflate(rows)),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
