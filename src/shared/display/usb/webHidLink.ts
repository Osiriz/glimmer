/**
 * The connection to a display that is a HID device, in the app (WebHID, `navigator.hid`). It only needs the part of a
 * `HIDDevice` below. A block is one output report without a report ID; input reports are collected from the start, so that
 * the panel is always read.
 */

import { FatalSerialError } from "../serialErrors";
import { ReportQueue } from "./reportQueue";
import { USB_WRITE_TIMEOUT_MS, within, type UsbChannels } from "./usbBulkLink";

/** A report of the device. */
export interface HidInputReportLike {
  readonly data: DataView;
}

/** The part of a WebHID `HIDDevice` that is used. */
export interface HidDeviceLike {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  addEventListener(type: "inputreport", listener: (event: HidInputReportLike) => void): void;
  removeEventListener(type: "inputreport", listener: (event: HidInputReportLike) => void): void;
}

/** The report ID of a device that does not number its reports (the default). */
export const NO_REPORT_ID = 0;

/** An open HID display. */
export class WebHidLink implements UsbChannels {
  private readonly device: HidDeviceLike;
  private readonly reports = new ReportQueue();
  private isClosed = false;
  private readonly onReport = ({ data }: HidInputReportLike): void => {
    this.reports.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice());
  };

  private constructor(device: HidDeviceLike) {
    this.device = device;
    device.addEventListener("inputreport", this.onReport);
  }

  /**
   * Open a display.
   * @param device the display
   * @returns the link
   * @throws whatever the browser throws, for example because another program has the display
   */
  static async open(device: HidDeviceLike): Promise<WebHidLink> {
    // Before the open: the first report may come at once.
    const link = new WebHidLink(device);
    try {
      if (!device.opened) await device.open();
    } catch (error) {
      device.removeEventListener("inputreport", link.onReport);
      throw error;
    }
    return link;
  }

  /** @returns whether the link was closed; nothing is sent after that */
  get closed(): boolean {
    return this.isClosed;
  }

  /** @returns null: a HID display has no further connections */
  channel(): null {
    return null;
  }

  /**
   * Send a block as one output report.
   * @param data the bytes
   * @param reportId the report's ID, 0 for a device that does not number its reports
   * @throws FatalSerialError when the panel is gone or takes nothing any more
   */
  async write(data: Uint8Array, reportId = 0): Promise<void> {
    if (this.isClosed) throw new FatalSerialError(new Error("The display was closed."));
    try {
      await within(this.device.sendReport(reportId, Uint8Array.from(data)), USB_WRITE_TIMEOUT_MS, () => {
        throw new Error(`USB write timed out after ${USB_WRITE_TIMEOUT_MS / 1000} s.`);
      });
    } catch (error) {
      throw new FatalSerialError(error);
    }
  }

  /**
   * The next report of the panel.
   * @param timeoutMs the longest wait
   * @returns the bytes, null when nothing came in time
   */
  read(timeoutMs: number): Promise<Uint8Array | null> {
    return this.reports.next(timeoutMs);
  }

  /** Give the display back. */
  async close(): Promise<void> {
    this.isClosed = true;
    this.device.removeEventListener("inputreport", this.onReport);
    this.reports.release();
    await this.device.close();
  }
}
