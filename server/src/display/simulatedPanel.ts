/**
 * A rev-A panel in memory: it reads the byte stream `LcdCommRevA` writes and keeps the picture the real panel
 * would show. The server's simulated display (D50, `DISPLAY_PATH=simulated:<inches>`) and the CI integration test
 * use it instead of a serial port.
 *
 * The stream is a sequence of 6-byte headers (x, y, end x, end y packed into five bytes, then the command; see
 * `coordsHeader` in lcdRevA.ts). SET_ORIENTATION is 16 bytes; DISPLAY_BITMAP is followed by the rectangle's pixels
 * in RGB565 little-endian. Writes may split or join these freely; the decoder works on bytes.
 */

import { Orientation } from "../../../src/shared/display/panelDriver";
import { Cmd } from "../../../src/shared/display/drivers/lcdRevA";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";

const HEADER_BYTES = 6;
const ORIENTATION_BYTES = 16;

/** What the panel shows. */
export interface PanelState {
  /** The picture in RGB565 little-endian, `width × height` pixels in the current orientation. */
  readonly rgb565: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly orientation: Orientation;
  readonly screenOn: boolean;
  /** The backlight in percent (the inverse of the panel's 0 = brightest .. 255 = darkest). */
  readonly brightness: number;
}

/** A decoded header. */
interface Header {
  readonly x: number;
  readonly y: number;
  readonly endX: number;
  readonly endY: number;
  readonly command: number;
}

/**
 * Unpack a 6-byte header (the inverse of `coordsHeader`).
 * @param bytes the six bytes
 * @returns the coordinates and the command
 */
function parseHeader(bytes: Uint8Array): Header {
  const [b0, b1, b2, b3, b4, b5] = bytes as unknown as [number, number, number, number, number, number];
  return {
    x: (b0 << 2) | (b1 >> 6),
    y: ((b1 & 63) << 4) | (b2 >> 4),
    endX: ((b2 & 15) << 6) | (b3 >> 2),
    endY: ((b3 & 3) << 8) | b4,
    command: b5,
  };
}

/** The bitmap whose pixels are arriving. */
interface PendingBitmap {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly total: number;
  received: number;
}

/** A rev-A panel that only exists in memory. */
export class SimulatedPanel {
  private readonly portrait: DisplaySize;
  private width: number;
  private height: number;
  private orientation: Orientation = Orientation.PORTRAIT;
  private pixels: Uint16Array;
  private screenOn = false;
  private brightness = 0;
  private header = new Uint8Array(ORIENTATION_BYTES);
  private headerLength = 0;
  private bitmap: PendingBitmap | null = null;
  /** The low byte of a pixel whose high byte is in the next write. */
  private lowByte: number | null = null;
  private readonly onBitmap: () => void;

  /**
   * @param size the panel in portrait (the 3.5" is 320×480)
   * @param onBitmap called after every complete bitmap (the picture changed)
   */
  constructor(size: DisplaySize, onBitmap: () => void = () => undefined) {
    this.portrait = size;
    this.width = size.width;
    this.height = size.height;
    this.pixels = new Uint16Array(size.width * size.height);
    this.onBitmap = onBitmap;
  }

  /**
   * Feed bytes as the serial port would carry them.
   * @param data the bytes of one write
   */
  receive(data: Uint8Array): void {
    let offset = 0;
    while (offset < data.length) {
      offset = this.bitmap ? this.takePixels(data, offset) : this.takeHeaderByte(data, offset);
    }
  }

  /** @returns what the panel shows now */
  state(): PanelState {
    return {
      rgb565: new Uint8Array(this.pixels.buffer.slice(0)),
      width: this.width,
      height: this.height,
      orientation: this.orientation,
      screenOn: this.screenOn,
      brightness: this.brightness,
    };
  }

  /**
   * Collect one header byte and run the command once the header is complete.
   * @param data the bytes of the write
   * @param offset where to read
   * @returns the next offset
   */
  private takeHeaderByte(data: Uint8Array, offset: number): number {
    this.header[this.headerLength++] = data[offset]!;
    if (this.headerLength < HEADER_BYTES) return offset + 1;
    const command = this.header[5];
    if (command === Cmd.SET_ORIENTATION && this.headerLength < ORIENTATION_BYTES) return offset + 1;
    const bytes = this.header.subarray(0, this.headerLength);
    this.headerLength = 0;
    this.run(bytes);
    return offset + 1;
  }

  /**
   * Run a complete command.
   * @param bytes its header (16 bytes for SET_ORIENTATION, 6 otherwise)
   */
  private run(bytes: Uint8Array): void {
    const header = parseHeader(bytes);
    switch (header.command) {
      case Cmd.DISPLAY_BITMAP: {
        const width = header.endX - header.x + 1;
        const height = header.endY - header.y + 1;
        this.bitmap = { x: header.x, y: header.y, width, total: width * height, received: 0 };
        break;
      }
      case Cmd.SET_ORIENTATION:
        this.applyOrientation(bytes);
        break;
      case Cmd.SET_BRIGHTNESS:
        this.brightness = Math.round(((255 - header.x) / 255) * 100);
        break;
      case Cmd.SCREEN_ON:
        this.screenOn = true;
        break;
      case Cmd.SCREEN_OFF:
        this.screenOn = false;
        break;
      case Cmd.CLEAR:
        this.pixels.fill(0);
        break;
      case Cmd.RESET:
        // The real panel reboots: dark, empty and portrait until the init sequence runs again.
        this.screenOn = false;
        this.resize(Orientation.PORTRAIT);
        break;
      default:
        // An unknown command is ignored, as the panel does.
        break;
    }
  }

  /**
   * Switch the orientation; the panel starts from an empty picture of the new size.
   * @param bytes the 16-byte command (orientation code + 100 in byte 6)
   */
  private applyOrientation(bytes: Uint8Array): void {
    const code = bytes[6]! - 100;
    const known = Object.values(Orientation) as number[];
    this.resize(known.includes(code) ? (code as Orientation) : Orientation.PORTRAIT);
  }

  /**
   * Set the orientation and the matching size.
   * @param orientation the new orientation
   */
  private resize(orientation: Orientation): void {
    const portrait = orientation === Orientation.PORTRAIT || orientation === Orientation.REVERSE_PORTRAIT;
    this.orientation = orientation;
    this.width = portrait ? this.portrait.width : this.portrait.height;
    this.height = portrait ? this.portrait.height : this.portrait.width;
    this.pixels = new Uint16Array(this.width * this.height);
  }

  /**
   * Copy pixel bytes of the pending bitmap into the picture.
   * @param data the bytes of the write
   * @param offset where the pixels start
   * @returns the next offset
   */
  private takePixels(data: Uint8Array, offset: number): number {
    const bitmap = this.bitmap!;
    let at = offset;
    while (at < data.length && bitmap.received < bitmap.total) {
      const byte = data[at++]!;
      if (this.lowByte === null) {
        this.lowByte = byte;
        continue;
      }
      const value = this.lowByte | (byte << 8);
      this.lowByte = null;
      const column = bitmap.x + (bitmap.received % bitmap.width);
      const row = bitmap.y + Math.floor(bitmap.received / bitmap.width);
      if (column < this.width && row < this.height) this.pixels[row * this.width + column] = value;
      bitmap.received++;
    }
    if (bitmap.received === bitmap.total) {
      this.bitmap = null;
      this.onBitmap();
    }
    return at;
  }
}
