/**
 * The LCD caps of Corsair's coolers and water blocks: seven USB product IDs of the vendor `1b1c`, and one protocol with no
 * greeting, no start command and no answer. A picture is a JPEG of 480x480 in slices of 1016 bytes, one output report each.
 * The report has the ID `02` and is 1024 bytes long with it, so 1023 bytes follow the ID.
 *
 * The facts come from two projects, read on 2026-12-30 (facts only, no code copied): OpenLinkHub (GPL-3.0) names the IDs
 * and the products, corsair-elite-display (MIT) the packet and the repeat; two further projects confirm the packet of the
 * Elite cap. What byte 2 means is named by nobody: every model gets the value of the source that uses it the widest, kept
 * as data here.
 */

/** The vendor ID of the Corsair LCD caps. Corsair makes keyboards, mice and pumps too, so it never counts alone. */
export const CORSAIR_VENDOR_ID = 0x1b1c;

/** The diagonal of every cap; for the round panel that is its diameter. */
export const CORSAIR_INCHES = "2.1";

/** The report ID of a picture. The only thing that is ever written to these displays. */
export const CORSAIR_REPORT_ID = 0x02;

/** The bytes of one report without its ID: the byte `05`, six bytes of header, then the slice. */
export const CORSAIR_REPORT_BYTES = 1023;

/** The bytes of the JPEG in one slice. */
export const CORSAIR_SLICE_BYTES = 1016;

/** No source names a limit; far above what a picture of this size needs. corsair-elite-display lowers the quality only to
 *  reach 30 pictures a second, which is not needed here. The slices then stay far below what a byte counts. */
export const CORSAIR_MAX_JPEG_BYTES = 64 * 1024;

/** The display falls back to its own screen without new pictures; both sources send at least one a second. */
export const CORSAIR_RESEND_MS = 1000;

/** One of the LCD caps. */
export interface CorsairModel {
  readonly usbProductId: number;
  /** Byte 2 of the picture reports. What it selects is not documented; the value the widest source sends. */
  readonly mode: number;
}

/** The models, by their product ID. corsair-elite-display lists four more, which are left out: `0c37` and `0c40` are the pump
 *  and fan controllers of the H150i and H100i RGB ELITE, and `0c53` and `0c5b` are named by no second source. */
export const CORSAIR_MODELS: readonly CorsairModel[] = [
  // The Elite LCD cap of the Commander Core and of the Elite Capellix coolers.
  { usbProductId: 0x0c39, mode: 0x40 },
  // The Elite LCD cap of the Commander Core family.
  { usbProductId: 0x0c33, mode: 0x40 },
  // The iCUE LINK AIO LCD.
  { usbProductId: 0x0c4e, mode: 0x01 },
  // The iCUE LINK XD5 LCD, the pump and reservoir.
  { usbProductId: 0x0c43, mode: 0x01 },
  // The XC7 ELITE LCD, the CPU water block.
  { usbProductId: 0x0c42, mode: 0x00 },
  // The Nautilus LCD cap.
  { usbProductId: 0x0c55, mode: 0x00 },
  // The Nautilus LCD cap, second revision.
  { usbProductId: 0x0c57, mode: 0x00 },
];

/**
 * The model behind a pair of USB IDs.
 * @param usbVendorId the vendor ID
 * @param usbProductId the product ID
 * @returns the model, undefined for every other device
 */
export function corsairModelOf(usbVendorId?: number, usbProductId?: number): CorsairModel | undefined {
  return usbVendorId === CORSAIR_VENDOR_ID
    ? CORSAIR_MODELS.find((model) => model.usbProductId === usbProductId)
    : undefined;
}

/**
 * The reports of one picture: the JPEG in slices of 1016 bytes, one report each, the last zero-padded, with the ID `02`
 * in front where the link does not put it there itself.
 * @param jpeg the picture, 480x480
 * @param model which cap this is, for byte 2
 * @returns the reports, without the report ID, one per slice
 */
export function corsairSlices(jpeg: Uint8Array, model: CorsairModel): Uint8Array[] {
  const count = Math.ceil(jpeg.length / CORSAIR_SLICE_BYTES);
  const reports: Uint8Array[] = [];
  for (let index = 0; index < count; index++) {
    const piece = jpeg.subarray(
      index * CORSAIR_SLICE_BYTES,
      Math.min((index + 1) * CORSAIR_SLICE_BYTES, jpeg.length),
    );
    const report = new Uint8Array(CORSAIR_REPORT_BYTES);
    report[0] = 0x05;
    report[1] = model.mode;
    // The last slice is the one that ends the JPEG, also when it is full.
    report[2] = index + 1 === count ? 1 : 0;
    report[3] = index & 0xff;
    report[4] = (index >> 8) & 0xff;
    report[5] = piece.length & 0xff;
    report[6] = (piece.length >> 8) & 0xff;
    report.set(piece, 7);
    reports.push(report);
  }
  return reports;
}
