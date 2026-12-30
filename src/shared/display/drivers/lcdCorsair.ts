/**
 * The driver of the LCD caps of Corsair's coolers and water blocks (USB `1b1c`, HID, `usb/corsairLcd.ts`). Not tried on
 * the real displays.
 *
 * There is no greeting, no start command and no answer: a picture is a JPEG in slices of 1016 bytes, one output report
 * each. The display falls back to its own screen without new pictures, so the last one is sent again every second
 * (`resendMs`); what a card that does not change, a dimmed backlight and a black screen do is shared with `jpegPanel.ts`.
 * The backlight cannot be set: the known command is a feature report whose range differs per model, and it would need
 * feature reports in both links. The pixels are darkened instead, like in `lcdTrofeo.ts`. The only thing this driver ever
 * writes is output report `02` with `05` behind it.
 */

import type { DisplaySize } from "../panelDriver";
import {
  CORSAIR_MAX_JPEG_BYTES,
  CORSAIR_REPORT_BYTES,
  CORSAIR_REPORT_ID,
  CORSAIR_RESEND_MS,
  CORSAIR_SLICE_BYTES,
  corsairSlices,
  type CorsairModel,
} from "../usb/corsairLcd";
import type { HidLink } from "./lcdTrofeo";
import { JpegPanel } from "./jpegPanel";

/** The picture the caps take, round. */
const SIZE: DisplaySize = { width: 480, height: 480 };

/** The driver of the Corsair LCD caps. */
export class LcdCorsair extends JpegPanel {
  private readonly model: CorsairModel;

  /**
   * @param link the open HID device
   * @param model which cap this is, for byte 2 of the picture reports
   */
  constructor(link: HidLink, model: CorsairModel) {
    super(link, SIZE, {
      maxJpegBytes: CORSAIR_MAX_JPEG_BYTES,
      reportBytes: CORSAIR_REPORT_BYTES,
      overheadBytes: CORSAIR_REPORT_BYTES - CORSAIR_SLICE_BYTES,
      resendMs: CORSAIR_RESEND_MS,
      round: true,
    });
    this.model = model;
  }

  /**
   * Build the reports of the picture that is on the panel and send them, one output report each.
   * @returns the reports, one per slice
   */
  protected async showAgain(): Promise<Uint8Array[]> {
    const reports = corsairSlices(this.jpeg!, this.model);
    await this.sendReports(reports, CORSAIR_REPORT_ID);
    return reports;
  }
}
