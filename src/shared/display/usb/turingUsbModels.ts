/**
 * The Turing displays that are plain USB devices instead of serial ports (vendor 0x1CBE, "Win207"), by their product ID.
 * The list is the one of the manufacturer (https://github.com/xushouzun/TurzxOpenSource, docs/compatibility.md, MIT).
 * Left out are the panels that are too small or too flat for a card: 1.6" and 1.8" (400x400) and 12.68" (1920x140).
 */

import type { DisplaySize } from "../panelDriver";

/** The USB vendor ID of the displays. */
export const TURING_USB_VID = 0x1cbe;

/** One kind of display. */
export interface TuringUsbModel {
  readonly inches: string;
  /** The picture the panel takes, as the manufacturer lists it: some are built in landscape. */
  readonly native: DisplaySize;
  /** Shows JPEG frames; the others get PNG and JPEG only when the PNG is too big. */
  readonly prefersJpeg?: true;
  /** Never answers to a PNG. */
  readonly silentPng?: true;
  /** The highest value of the brightness command (default 100). */
  readonly maxBrightness?: number;
}

/**
 * Describe a display.
 * @param inches the diagonal
 * @param width the width of its picture
 * @param height the height of its picture
 * @returns the model
 */
function describe(inches: string, width: number, height: number): TuringUsbModel {
  return { inches, native: { width, height } };
}

/** The displays by their USB product ID. */
export const TURING_USB_MODELS: ReadonlyMap<number, TuringUsbModel> = new Map<number, TuringUsbModel>([
  [0x0021, { ...describe("2.1", 480, 480), prefersJpeg: true }],
  [0xa021, describe("2.1", 480, 480)],
  [0xb021, describe("2.1", 480, 480)],
  [0x0016, describe("2.8", 400, 400)],
  [0x0028, describe("2.8", 480, 480)],
  [0x0288, describe("2.88", 480, 480)],
  [0x0034, describe("3.4", 480, 480)],
  [0xb034, describe("3.4", 480, 480)],
  [0x0035, describe("3.5", 640, 480)],
  [0x0392, describe("3.92", 1080, 1240)],
  [0x0040, describe("4", 720, 720)],
  [0x0045, describe("4.5", 1024, 768)],
  [0x0046, describe("4.6", 320, 960)],
  [0x0055, describe("5", 720, 1280)],
  [0x0050, describe("5.2", 720, 1280)],
  [0xa062, describe("6.2", 368, 960)],
  [0xb062, describe("6.2", 448, 1280)],
  [0xc062, describe("6.2", 480, 1280)],
  [0xa065, describe("6.5", 720, 1472)],
  [0xb065, describe("6.5", 720, 1568)],
  [0x0068, describe("6.8", 1080, 2320)],
  [0xa068, describe("6.8", 1080, 2288)],
  [0x0070, { ...describe("7", 800, 1280), prefersJpeg: true }],
  [0x0080, describe("8", 800, 1280)],
  [0x0088, describe("8.8", 480, 1920)],
  // The Python project uses 462 columns; the manufacturer says 464.
  [0x0092, describe("9.2", 464, 1920)],
  [0xa092, describe("9.2", 464, 1920)],
  [0x0109, describe("10", 1200, 1920)],
  [0x0113, describe("11.3", 440, 1920)],
  [0x0123, { ...describe("12.3", 720, 1920), prefersJpeg: true, silentPng: true, maxBrightness: 80 }],
  [0x0124, describe("12.4", 2560, 666)],
  [0x0145, describe("14.5", 2560, 720)],
]);

/**
 * The size of a display the way the app counts it: in portrait, the short side is the width.
 * @param model the display
 * @returns the size in portrait
 */
export function portraitSizeOf(model: TuringUsbModel): DisplaySize {
  const { native } = model;
  return {
    width: Math.min(native.width, native.height),
    height: Math.max(native.width, native.height),
  };
}

/**
 * Find a display by its USB IDs.
 * @param usbVendorId the vendor ID
 * @param usbProductId the product ID
 * @returns the model, undefined for any other device
 */
export function turingUsbModelOf(usbVendorId?: number, usbProductId?: number): TuringUsbModel | undefined {
  if (usbVendorId !== TURING_USB_VID || usbProductId === undefined) return undefined;
  return TURING_USB_MODELS.get(usbProductId);
}
