/**
 * The packets of the Thermalright HID displays, here the Trofeo Vision 6.86": blocks of 512 bytes. One block greets the
 * panel, which answers with its panel code and variant; a picture is a header of 20 bytes with a JPEG behind it, filled up
 * with zeros to whole blocks. Nothing is acknowledged.
 */

import type { DisplaySize } from "../panelDriver";

/** The bytes of one output report. */
export const TROFEO_BLOCK_BYTES = 512;
/** The bytes before the JPEG of a picture. */
export const TROFEO_HEADER_BYTES = 20;
/** The panel code of the 6.86" panel. */
export const TROFEO_PANEL_CODE = 128;
/** The picture the panel takes, before the extra turn of variant 2. */
export const TROFEO_NATIVE: DisplaySize = { width: 1280, height: 480 };
/** The diagonal of the panel. */
export const TROFEO_INCHES = "6.86";
/** What the handshake memory knows the display by: its USB IDs. */
export const TROFEO_KEY = "0416:5302";

const MAGIC: readonly number[] = [0xda, 0xdb, 0xdc, 0xdd];

/** What a panel says about itself. */
export interface TrofeoReply {
  readonly code: number;
  readonly variant: number;
}

/**
 * Whether a report starts like a packet of these displays.
 * @param report the bytes
 * @returns true for the magic bytes
 */
export function hasTrofeoMagic(report: Uint8Array): boolean {
  return MAGIC.every((byte, index) => report[index] === byte);
}

/**
 * The block that greets the panel.
 * @returns 512 bytes
 */
export function initBlock(): Uint8Array {
  const block = new Uint8Array(TROFEO_BLOCK_BYTES);
  block.set(MAGIC);
  block[12] = 1;
  return block;
}

/**
 * Read the answer to the greeting.
 * @param report one input report
 * @returns panel code and variant, null when it is no reply
 */
export function parseReply(report: Uint8Array): TrofeoReply | null {
  // A report too short to hold byte 12 fails its test too.
  if (!hasTrofeoMagic(report) || report[12] !== 1) return null;
  return { code: report[5]!, variant: report[4]! };
}

/**
 * The bytes of one picture.
 * @param jpeg the picture, 1280x480 (480x1280 for variant 2)
 * @returns header and JPEG, filled up to whole blocks
 */
export function framePacket(jpeg: Uint8Array): Uint8Array {
  const length = Math.ceil((TROFEO_HEADER_BYTES + jpeg.length) / TROFEO_BLOCK_BYTES) * TROFEO_BLOCK_BYTES;
  const packet = new Uint8Array(length);
  packet.set(MAGIC);
  const view = new DataView(packet.buffer);
  packet[4] = 2;
  view.setUint16(8, TROFEO_NATIVE.width, true);
  view.setUint16(10, TROFEO_NATIVE.height, true);
  packet[12] = 2;
  view.setUint32(16, jpeg.length, true);
  packet.set(jpeg, TROFEO_HEADER_BYTES);
  return packet;
}
