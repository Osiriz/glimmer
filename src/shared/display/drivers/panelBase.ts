/**
 * What every driver does the same way: it knows its size and orientation, and checks and copies a picture before it
 * goes out. A protocol adds its commands and `sendRect`.
 */

import {
  BYTES_PER_PIXEL,
  Orientation,
  sizeIn,
  type DisplaySize,
  type PanelCapabilities,
  type PanelDriver,
  type SerialWriter,
} from "../panelDriver";
import { PanelTransactions } from "./panelTransactions";

/** A rectangle of the picture in the current orientation. */
export interface PictureRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The common part of the drivers. */
export abstract class PanelBase implements PanelDriver {
  abstract readonly capabilities: PanelCapabilities;
  protected readonly wire: PanelTransactions;
  protected orientation: Orientation = Orientation.PORTRAIT;
  /** The panel in portrait. */
  protected portrait: DisplaySize;
  /** A picture in the current orientation. */
  protected frame: DisplaySize;

  /**
   * @param port the open connection
   * @param size the panel in portrait, until it names another size
   */
  constructor(port: SerialWriter, size: DisplaySize) {
    this.wire = new PanelTransactions(port);
    this.portrait = size;
    this.frame = size;
  }

  /** What was accepted although it was not expected ({@link PanelDriver.notes}). */
  readonly notes: string[] = [];

  /** @returns the size of the panel in portrait */
  async initSize(): Promise<DisplaySize> {
    return this.getPortraitSize();
  }

  /** @returns the size of the panel in portrait, as far as it is known */
  getPortraitSize(): DisplaySize {
    return { width: this.portrait.width, height: this.portrait.height };
  }

  /** @returns the width of a picture in the current orientation */
  getWidth(): number {
    return this.frame.width;
  }

  /** @returns the height of a picture in the current orientation */
  getHeight(): number {
    return this.frame.height;
  }

  /**
   * Take over the size a panel named.
   * @param size the panel in portrait
   */
  protected takeSize(size: DisplaySize): void {
    this.portrait = size;
    this.frame = sizeIn(size, this.orientation);
  }

  /**
   * Remember a new orientation (inside the transaction that sends it, so that pictures before it keep the old one).
   * @param orientation the orientation
   */
  protected turnTo(orientation: Orientation): void {
    this.orientation = orientation;
    this.frame = sizeIn(this.portrait, orientation);
  }

  /** @returns whether every write is transmitted before the next one starts */
  getDrainWrites(): boolean {
    return this.wire.draining;
  }

  /**
   * Turn drain mode on or off. The app always turns it on (D26); off exists for the negative control of the hardware test.
   * @param on whether writes are drained
   */
  setDrainWrites(on: boolean): void {
    this.wire.setDrain(on);
  }

  abstract setOrientation(orientation: Orientation): Promise<void>;
  abstract setBrightness(level: number): Promise<void>;
  abstract screenOff(): Promise<void>;

  /** Nothing to send by default: the brightness that follows in the init sequence lights the panel up. */
  async screenOn(): Promise<void> {}

  /** Nothing by default: only a panel with the capability `reset` has the command. */
  async reset(): Promise<void> {}

  /**
   * Show a rectangle of the picture.
   * @param pixels the pixels of exactly this rectangle, in the format of the capabilities
   * @param x its left edge (default 0)
   * @param y its top edge (default 0)
   * @param imageWidth its width (default: the whole picture)
   * @param imageHeight its height (default: the whole picture)
   * @returns the bytes that went over the wire
   */
  async displayPilImage(
    pixels: Uint8Array,
    x = 0,
    y = 0,
    imageWidth = this.frame.width,
    imageHeight = this.frame.height,
  ): Promise<number> {
    if (x < 0 || y < 0 || imageWidth <= 0 || imageHeight <= 0) {
      throw new Error(`Invalid image rectangle: x=${x}, y=${y}, w=${imageWidth}, h=${imageHeight}`);
    }
    if (x + imageWidth > this.frame.width || y + imageHeight > this.frame.height) {
      throw new Error(`Image rectangle exceeds display: x=${x}, y=${y}, w=${imageWidth}, h=${imageHeight}`);
    }
    const expectedBytes = imageWidth * imageHeight * BYTES_PER_PIXEL[this.capabilities.pixelFormat];
    if (pixels.byteLength !== expectedBytes) {
      throw new Error(
        `Picture payload size mismatch: expected ${expectedBytes} bytes, got ${pixels.byteLength}`,
      );
    }
    // Callers may reuse their conversion buffer for the next frame while this async transfer is running. Snapshot now
    // so one transfer cannot mix pixels from multiple frames; the driver may change the copy.
    const copy = pixels.slice();
    return this.wire.run(() => this.sendRect(copy, { x, y, width: imageWidth, height: imageHeight }));
  }

  /**
   * Send a checked rectangle; runs as one transaction, so no command gets in between.
   * @param pixels a copy of the pixels that belongs to the driver
   * @param rect where they go
   * @returns the bytes that went over the wire
   */
  protected abstract sendRect(pixels: Uint8Array, rect: PictureRect): Promise<number>;
}

/**
 * Refuse a brightness that is no percentage.
 * @param level the brightness
 * @throws Error outside of 0 to 100
 */
export function checkBrightness(level: number): void {
  if (!(level >= 0 && level <= 100)) throw new Error(`Brightness level must be [0-100], got ${level}`);
}
