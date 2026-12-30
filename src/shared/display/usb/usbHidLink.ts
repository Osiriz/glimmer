/**
 * The connection to a display that is a HID device, for the server: the interrupt endpoints of its HID interface through
 * the `usb` package (see `UsbDeviceLike`), without the driver of the system. One read is always waiting, so that the panel
 * is always read.
 *
 * A read asks for one packet. A report ends with a packet that is not full, at `maxReportBytes`, or when no further
 * packet follows: a report that fills its packets exactly ends with nothing that says so.
 *
 * A device that numbers its reports carries the ID as the first byte on the wire, also of an answer; it is put in front of
 * every write and taken off every answer, so that both variants of the app hand the driver the same bytes.
 */

import { FatalSerialError } from "../serialErrors";
import { ReportQueue } from "./reportQueue";
import { within, writeOut, type UsbChannels, type UsbDeviceLike } from "./usbBulkLink";

/** The class of a HID interface. */
const HID_CLASS = 3;
/** The longest report that is taken, unless the display names a longer one. */
export const HID_REPORT_BYTES = 512;
/** How long a report waits for its next packet. */
export const HID_PACKET_GAP_MS = 50;
/** The longest wait for one step of giving the interface back. */
export const HID_RELEASE_MS = 1000;

/** The report IDs of a display, where it numbers them. */
export interface HidReportLayout {
  /** The first byte of every answer is this report ID, which is taken off; undefined for unnumbered reports. */
  readonly answerReportId?: number;
  /** The bytes of the longest report, ID included (default 512). */
  readonly maxReportBytes?: number;
}

/** What was taken from the system. */
interface Taken {
  readonly interfaceNumber: number;
  detached: boolean;
  claimed: boolean;
}

/**
 * Run one step of giving the device back: it may fail or never end, and neither counts.
 * @param step the step, undefined where the library has none
 * @returns resolves once it ended or took too long
 */
async function tried(step: (() => Promise<void>) | undefined): Promise<void> {
  if (step)
    await within(
      step().catch(() => undefined),
      HID_RELEASE_MS,
      () => undefined,
    );
}

/**
 * Give the interface back, with the driver that was bound to it, and close the device. Best effort: the device may be gone,
 * and no step may hang or fail the close.
 * @param device the open device
 * @param taken what was taken
 * @returns resolves once both steps are over
 */
async function giveBack(device: UsbDeviceLike, taken: Taken): Promise<void> {
  // The release ends the waiting read, and the driver can only come back to a free interface.
  if (taken.claimed) await tried(device.releaseInterface?.bind(device, taken.interfaceNumber));
  if (taken.detached) await tried(device.attachKernelDriver?.bind(device, taken.interfaceNumber));
}

/** An endpoint to read from. */
interface InEndpoint {
  readonly endpointNumber: number;
  readonly packetSize: number;
}

/** An open HID display. */
export class UsbHidLink implements UsbChannels {
  private readonly device: UsbDeviceLike;
  private readonly outEndpoint: number;
  private readonly input: InEndpoint;
  private readonly reports = new ReportQueue();
  private readonly answerReportId: number | undefined;
  private readonly maxReportBytes: number;
  private reading = false;
  private isClosed = false;
  private closing: Promise<void> | null = null;
  private readonly taken: Taken;

  private constructor(
    device: UsbDeviceLike,
    taken: Taken,
    outEndpoint: number,
    input: InEndpoint,
    layout: HidReportLayout,
  ) {
    this.device = device;
    this.taken = taken;
    this.outEndpoint = outEndpoint;
    this.input = input;
    this.answerReportId = layout.answerReportId;
    this.maxReportBytes = layout.maxReportBytes ?? HID_REPORT_BYTES;
  }

  /**
   * Open a display, take its HID interface from the driver of the system and start to read.
   * @param device the display
   * @param layout which report IDs it uses
   * @returns the link
   * @throws whatever the USB library throws, and an Error for a device without a HID interface with both endpoints
   */
  static async open(device: UsbDeviceLike, layout: HidReportLayout = {}): Promise<UsbHidLink> {
    if (!device.opened) await device.open();
    let taken: Taken | null = null;
    try {
      if (!device.configuration) await device.selectConfiguration(1);
      const usbInterface = device.configuration?.interfaces.find(
        ({ alternate }) => alternate.interfaceClass === HID_CLASS,
      );
      const endpoints = usbInterface?.alternate.endpoints ?? [];
      const output = endpoints.find(({ direction }) => direction === "out");
      const input = endpoints.find(({ direction }) => direction === "in");
      if (!usbInterface || !output || !input) throw new Error("The USB device has no HID endpoints.");
      taken = { interfaceNumber: usbInterface.interfaceNumber, detached: false, claimed: false };
      // Fails when no driver is bound, which is fine; a driver that stays bound makes the claim fail.
      if (device.detachKernelDriver) {
        taken.detached = await device.detachKernelDriver(taken.interfaceNumber).then(
          () => true,
          () => false,
        );
      }
      await device.claimInterface(taken.interfaceNumber);
      taken.claimed = true;
      const link = new UsbHidLink(
        device,
        taken,
        output.endpointNumber,
        {
          endpointNumber: input.endpointNumber,
          packetSize: input.packetSize ?? HID_REPORT_BYTES,
        },
        layout,
      );
      void link.receive();
      return link;
    } catch (error) {
      if (taken) await giveBack(device, taken);
      await device.close().catch(() => undefined);
      throw error;
    }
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
   * @param data the bytes, without the report ID
   * @param reportId the report's ID, which goes in front of the bytes on the wire; undefined for unnumbered reports
   * @returns resolves once the panel has taken all of it
   * @throws FatalSerialError when the panel is gone or takes nothing any more, TransientWriteError when it took only a part
   */
  write(data: Uint8Array, reportId = 0): Promise<void> {
    if (this.isClosed) return Promise.reject(new FatalSerialError(new Error("The display was closed.")));
    const bytes = reportId === 0 ? data : Uint8Array.from([reportId, ...data]);
    return writeOut(this.device, this.outEndpoint, bytes);
  }

  /**
   * The next report of the panel.
   * @param timeoutMs the longest wait
   * @returns the bytes, null when nothing came in time or the read failed
   */
  read(timeoutMs: number): Promise<Uint8Array | null> {
    const next = this.reports.next(timeoutMs);
    // After a failed read the next request tries again.
    if (!this.reading && !this.isClosed) void this.receive();
    return next;
  }

  /** Read until the link is closed or a read fails. */
  private async receive(): Promise<void> {
    this.reading = true;
    const { endpointNumber, packetSize } = this.input;
    const packets: number[] = [];
    const deliver = () => {
      if (packets.length > 0) {
        const report = Uint8Array.from(packets.splice(0));
        this.reports.push(
          this.answerReportId !== undefined && report[0] === this.answerReportId
            ? report.subarray(1)
            : report,
        );
      }
    };
    try {
      while (!this.isClosed) {
        const transfer = this.device.transferIn(endpointNumber, packetSize);
        if (packets.length > 0)
          await within(
            transfer.then(() => undefined),
            HID_PACKET_GAP_MS,
            deliver,
          );
        const { data } = await transfer;
        if (!data) break;
        packets.push(...new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        if (data.byteLength < packetSize || packets.length >= this.maxReportBytes) deliver();
      }
    } catch {
      // A panel that is gone shows with the next write; until then a failed read is an answer that did not come.
    } finally {
      this.reading = false;
      deliver();
      this.reports.release();
    }
  }

  /**
   * Give the display back, to the driver it was taken from; the waiting read ends with it. A second call joins the first.
   * @returns resolves once the device is closed
   */
  close(): Promise<void> {
    this.isClosed = true;
    this.reports.release();
    this.closing ??= giveBack(this.device, this.taken).then(() => this.device.close());
    return this.closing;
  }
}
