/**
 * The displays that are plain USB devices instead of serial ports (vendor 0x1CBE, "Win207"), by their product ID.
 * The sizes and the JPEG preference are the ones of the manufacturer (https://github.com/xushouzun/TurzxOpenSource,
 * docs/compatibility.md and docs/win207-protocol.md, MIT); the picture limits and the products behind the `a`-prefixed
 * product IDs are the ones of Lian Li (https://github.com/sgtaziz/lian-li-linux, MIT): the same panels are sold by both,
 * under different names, and the firmware is one platform (the facts are in decision D137). Left out are the panels that
 * are too small or too flat for a card: 1.6" and 1.8" (400x400) and 12.68" (1920x140), plus `a019` (SL Infinity Flex,
 * untested upstream), `0005` and `0006` (the wireless LCD fans).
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
  /**
   * The biggest picture the firmware ingests, in bytes (default 950,000). Lian Li names one per product; the
   * manufacturer lists only the limit of the files on the device, never verified against the live transfer. A panel
   * whose PNG layer is what it shows (the OLED Curve) gets a higher limit, so its PNG is used up to there and only a
   * bigger one falls back to the JPEG behind it.
   */
  readonly maxPictureBytes?: number;
  /** The init of the Lian Li products: SyncClock before StopClock, so the clock layer takes the right time. */
  readonly lianLi?: true;
  /**
   * The maker whose name the app may show for this product ID, when only one maker sells it. Several of these
   * panels are sold by Turing/TURZX and by Lian Li under different names; there the name stays without a maker.
   */
  readonly maker?: string;
  /** A cooler or a case of Lian Li: its own software must be closed (decision 3 of the display plan). */
  readonly makerSoftware?: true;
  /** A round panel: the corners of a card are cut off (decision 4 of the display plan). */
  readonly round?: true;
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
  [0x0021, { ...describe("2.1", 480, 480), prefersJpeg: true, round: true }],
  [0xa021, { ...describe("2.1", 480, 480), round: true }],
  [0xb021, { ...describe("2.1", 480, 480), round: true }],
  [0x0016, describe("2.8", 400, 400)],
  [0x0028, { ...describe("2.8", 480, 480), round: true }],
  [0x0288, { ...describe("2.88", 480, 480), round: true }],
  [0x0034, { ...describe("3.4", 480, 480), round: true }],
  [0xb034, { ...describe("3.4", 480, 480), round: true }],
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
  [0xa065, { ...describe("6.5", 720, 1472), makerSoftware: true }],
  [0xb065, describe("6.5", 720, 1568)],
  [0x0068, describe("6.8", 1080, 2320)],
  [0xa068, { ...describe("6.8", 1080, 2288), maxPictureBytes: 1_048_576, makerSoftware: true }],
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
  // The Lian Li products: HydroShift II LCD Square and Universal Screen 8.8" (D137).
  [
    0xa034,
    {
      ...describe("3.4", 480, 480),
      maxPictureBytes: 153_600,
      lianLi: true,
      makerSoftware: true,
      maker: "Lian Li",
    },
  ],
  [0xa088, { ...describe("8.8", 480, 1920), maxPictureBytes: 512_000, lianLi: true }],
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
