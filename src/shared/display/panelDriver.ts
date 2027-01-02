/**
 * What the app and the server know of a display: the interface every protocol implements (D101). The rendering hands over
 * pictures in the current orientation, in the pixel format the panel asks for; how they get onto the wire (commands, byte
 * order, turning, encoding) is the business of the driver in `drivers/`. What a panel cannot do is in its
 * {@link PanelCapabilities}, so nobody outside asks for the model.
 */

/** Display orientation codes (0..3), the ones of the Rev A protocol. */
export const Orientation = {
  PORTRAIT: 0,
  REVERSE_PORTRAIT: 1,
  LANDSCAPE: 2,
  REVERSE_LANDSCAPE: 3,
} as const;

export type Orientation = (typeof Orientation)[keyof typeof Orientation];

/** The size of a display in pixels, in portrait: the width is the short side. */
export interface DisplaySize {
  readonly width: number;
  readonly height: number;
}

/** The official Turing Smart Screen 3.5" (rev A): 320x480 pixels. */
export const TURING_3_5_SIZE: DisplaySize = { width: 320, height: 480 };

/** The connection to a panel: a serial port (Web Serial, node-serialport) or the bulk endpoints of a USB device. */
export interface SerialWriter {
  /**
   * Send data.
   * @param data the bytes
   * @param reportId the HID report's ID where the device numbers its reports; a serial port and a bulk link have none
   */
  write(data: Uint8Array, reportId?: number): Promise<void>;
  /** Resolve once everything written so far has been transmitted (optional; used by drain mode). */
  drain?(): Promise<void>;
  /** Hand over what the panel sends until the returned function is called. Absent where nothing can answer. */
  listen?(onData: (data: Uint8Array) => void): () => void;
}

/** How the pixels of a picture are packed: RGB565 little-endian (2 bytes), or RGBA (4 bytes, alpha unused). */
export type PixelFormat = "rgb565" | "rgba";

/** The bytes of one pixel. */
export const BYTES_PER_PIXEL: Readonly<Record<PixelFormat, number>> = { rgb565: 2, rgba: 4 };

/** What a panel can do. Only final after `initSize()`: some panels name their variant in the answer. */
export interface PanelCapabilities {
  /** The backlight can be dimmed. Without it the panel only knows off and full brightness. */
  readonly dimming: boolean;
  /** The panel has a reset command that reboots it. */
  readonly reset: boolean;
  /** The format `displayPilImage` takes. */
  readonly pixelFormat: PixelFormat;
  /** Parts of the picture can be sent. Without it every change sends the whole picture. */
  readonly partial: boolean;
  /** What one more rectangle costs besides its pixels, in bytes that could be sent in the same time. */
  readonly rectOverheadBytes: number;
  /** The panel needs its picture again when nothing else was sent for this long, in milliseconds. */
  readonly resendMs?: number;
  /** A round panel: the corners of a card are cut off (D137). */
  readonly round?: true;
  /** The panel has LEDs on its back whose colour can be set (`setLedColor`). */
  readonly leds?: true;
}

/** What the Rev A panels can do; assumed until a panel is connected. */
export const DEFAULT_CAPABILITIES: PanelCapabilities = {
  dimming: true,
  reset: true,
  pixelFormat: "rgb565",
  partial: true,
  rectOverheadBytes: 6,
};

/** A connected panel. All calls are queued and run one after another. */
export interface PanelDriver {
  readonly capabilities: PanelCapabilities;
  /** What `initSize()` accepted although it did not expect it, for the log; no serial number is in it. */
  readonly notes: readonly string[];
  /** Ask the panel for its variant and size, where it can tell; call it before anything else. Returns the size in portrait. */
  initSize(): Promise<DisplaySize>;
  /** The size of the panel in portrait, as far as it is known. */
  getPortraitSize(): DisplaySize;
  /** The width of a picture in the current orientation. */
  getWidth(): number;
  /** The height of a picture in the current orientation. */
  getHeight(): number;
  setOrientation(orientation: Orientation): Promise<void>;
  /** The backlight in percent (0 to 100); a panel without dimming only tells 0 from the rest. */
  setBrightness(level: number): Promise<void>;
  screenOn(): Promise<void>;
  screenOff(): Promise<void>;
  /** Colour the LEDs on the back; only a panel with `leds` has them. `screenOff` turns them off again. */
  setLedColor?(color: readonly [red: number, green: number, blue: number]): Promise<void>;
  /** Reboot the panel; only for one with the capability `reset`, the others do nothing. */
  reset(): Promise<void>;
  /**
   * Show a rectangle of the picture (the whole picture without a rectangle).
   * Returns the bytes that went over the wire.
   */
  displayPilImage(
    pixels: Uint8Array,
    x?: number,
    y?: number,
    imageWidth?: number,
    imageHeight?: number,
  ): Promise<number>;
  /** Send the last picture again; only a panel with `resendMs` has it. */
  resend?(): Promise<void>;
  /** Whether every write is transmitted before the next one starts (D26); only serial panels have it. */
  getDrainWrites?(): boolean;
  setDrainWrites?(on: boolean): void;
}

/**
 * The brightness to send for the one of the settings. A panel that only knows off and full gets full: its slider is locked,
 * so a saved 0 % would leave it dark with no way back.
 * @param capabilities what the panel can do
 * @param level the brightness of the settings in percent
 * @returns the brightness for `setBrightness`
 */
export function backlightLevel(capabilities: Pick<PanelCapabilities, "dimming">, level: number): number {
  return capabilities.dimming ? level : 100;
}

/**
 * Whether an orientation is one of the two upright ones.
 * @param orientation the orientation
 * @returns true for portrait and reverse portrait
 */
export function isPortrait(orientation: Orientation): boolean {
  return orientation === Orientation.PORTRAIT || orientation === Orientation.REVERSE_PORTRAIT;
}

/**
 * The size of a picture in an orientation.
 * @param size the panel in portrait
 * @param orientation the orientation
 * @returns the size of the picture
 */
export function sizeIn(size: DisplaySize, orientation: Orientation): DisplaySize {
  return isPortrait(orientation)
    ? { width: size.width, height: size.height }
    : { width: size.height, height: size.width };
}
