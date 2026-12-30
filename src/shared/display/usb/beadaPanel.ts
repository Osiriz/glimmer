/**
 * The packets of the BeadaPanel displays of NXElec. Two protocols share one USB interface: Panel-Link carries the pictures
 * as one endless stream, Status-Link asks for the size and sets the backlight. Written after the specifications of the
 * manufacturer (Panel-Link Rev. 1.0, Status-Link Rev. 1.1 and 1.3, https://www.nxelec.com); no code was taken over.
 */

import type { DisplaySize } from "../panelDriver";

/** The USB IDs, the same for every model. */
export const BEADA_IDS = { usbVendorId: 0x4e58, usbProductId: 0x1001 } as const;

/** A model of the BeadaPanel. */
export interface BeadaModel {
  readonly names: readonly string[];
  readonly inches: string;
  readonly native: DisplaySize;
}

/**
 * The models whose diagonal is known; there are more, up to 1920x480. A display never says which one it is, only the size
 * of its picture, so nothing in the driver depends on this list.
 */
export const BEADA_MODELS: readonly BeadaModel[] = [
  { names: ["3"], inches: "3.5", native: { width: 480, height: 320 } },
  { names: ["4"], inches: "4.3", native: { width: 800, height: 480 } },
  { names: ["5", "5C", "5P"], inches: "5", native: { width: 800, height: 480 } },
  { names: ["5S"], inches: "5", native: { width: 854, height: 480 } },
  { names: ["6", "6P"], inches: "6.8", native: { width: 1280, height: 480 } },
];

/** The endpoint number of Status-Link, in both directions (firmware 5.00 and later). Panel-Link has number 1. */
export const STATUS_ENDPOINT = 2;

/** The Status-Link messages that are used. */
export const StatusType = { GET_PANEL_INFO: 1, PANELLINK_RESET: 2, SET_BACKLIGHT: 3 } as const;

/** The Panel-Link tags that are used; panels with version 1 of the protocol know only the old numbers. */
export const TagType = { LEGACY_START: 1, LEGACY_END: 2, START: 5, END: 6 } as const;

/** The length of a Panel-Link tag. */
export const TAG_BYTES = 270;
const FORMAT_OFFSET = 12;
const STATUS_HEADER_BYTES = 20;
const INFO_BYTES = STATUS_HEADER_BYTES + 80;
const STATUS_NAME = new TextEncoder().encode("STATUS-LINK");
/** Version 1: the specification says 2, but what is known to work with real panels sends 1. */
const VERSION = 1;

/** The sizes that are believed: anything else is no answer of a display. */
const MIN_SIDE = 160;
const MAX_SIDE = 4096;

/**
 * Whether a panel can have this side. The rows of an odd width would have to be filled up; no panel has one.
 * @param side the side in pixels
 * @returns true for a side that is believed
 */
const isSide = (side: number): boolean => side >= MIN_SIDE && side <= MAX_SIDE && side % 2 === 0;

/** What a panel says about itself. */
export interface PanelInfo {
  /** The picture it takes: most are built in landscape. */
  readonly native: DisplaySize;
  /** Version 1 of Panel-Link, with the old tags. */
  readonly legacy: boolean;
  /** The highest value of the backlight. */
  readonly maxBrightness: number;
}

/**
 * The checksum of both protocols: the inverted sum of the 16-bit words, with the carry added.
 * @param bytes an even number of bytes
 * @returns the checksum
 */
function checksum16(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 2) sum += view.getUint16(i, true);
  sum = (sum >>> 16) + (sum & 0xffff);
  sum += sum >>> 16;
  return ~sum & 0xffff;
}

/**
 * Build a tag, which starts or ends a stream.
 * @param type the kind of the tag
 * @param format what the stream carries; nothing for the end
 * @returns the packet
 */
export function streamTag(type: number, format = ""): Uint8Array {
  const tag = new Uint8Array(TAG_BYTES);
  tag.set(new TextEncoder().encode("PANEL-LINK"));
  tag.set([VERSION, type], 10);
  tag.set(new TextEncoder().encode(format), FORMAT_OFFSET);
  const end = TAG_BYTES - 2;
  new DataView(tag.buffer).setUint16(end, checksum16(tag.subarray(0, end)), true);
  return tag;
}

/**
 * Describe a stream of uncompressed RGB565 pictures. The panel converts and turns them itself, so this works on every
 * model; the faster way into the picture memory (`image/x-raw`) needs a table of the models.
 * @param size the size the panel named
 * @returns the text for {@link streamTag}
 */
export function streamFormat(size: DisplaySize): string {
  return `video/x-raw, format=RGB16, height=${size.height}, width=${size.width}, framerate=0/1`;
}

/**
 * Build a Status-Link message.
 * @param type the kind of the message
 * @param payload what follows the header
 * @returns the packet
 */
export function statusMessage(type: number, payload: readonly number[] = []): Uint8Array {
  const message = new Uint8Array(STATUS_HEADER_BYTES + payload.length);
  message.set(STATUS_NAME);
  message.set([VERSION, type], STATUS_NAME.length);
  const view = new DataView(message.buffer);
  view.setUint16(16, message.length, true);
  view.setUint16(18, checksum16(message.subarray(0, 18)), true);
  message.set(payload, STATUS_HEADER_BYTES);
  return message;
}

/**
 * Read the answer to GET_PANEL_INFO.
 * @param packet what the panel sent
 * @returns what it says, null when it is something else
 */
export function parsePanelInfo(packet: Uint8Array): PanelInfo | null {
  if (packet.length < INFO_BYTES || packet[STATUS_NAME.length + 1] !== StatusType.GET_PANEL_INFO) return null;
  if (!STATUS_NAME.every((byte, i) => packet[i] === byte)) return null;
  const view = new DataView(packet.buffer, packet.byteOffset + STATUS_HEADER_BYTES);
  const native = { width: view.getUint16(70, true), height: view.getUint16(72, true) };
  if (!isSide(native.width) || !isSide(native.height)) return null;
  return {
    native,
    legacy: view.getUint8(2) === 1,
    // Never above 100: every known panel counts in percent, and too dark does less harm than too bright.
    maxBrightness: Math.min(view.getUint8(78) || 100, 100),
  };
}
