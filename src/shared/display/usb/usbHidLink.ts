/**
 * The connection to a display that is a HID device, for the server: the interrupt endpoints of its HID interface through
 * the `usb` package (see `UsbDeviceLike`), without the driver of the system. One read is always waiting, so that the panel
 * is always read.
 *
 * A read asks for one packet. A report ends with a packet that is not full, at {@link HID_REPORT_BYTES}, or when no further
 * packet follows: a report that fills its packets exactly ends with nothing that says so.
 */

import { FatalSerialError } from "../serialErrors";
import { ReportQueue } from "./reportQueue";
import { within, writeOut, type UsbChannels, type UsbDeviceLike } from "./usbBulkLink";

/** The class of a HID interface. */
const HID_CLASS = 3;
/** The longest report that is taken. */
export const HID_REPORT_BYTES = 512;
/** How long a report waits for its next packet. */
export const HID_PACKET_GAP_MS = 50;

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
  private reading = false;
  private isClosed = false;

  private constructor(device: UsbDeviceLike, outEndpoint: number, input: InEndpoint) {
    this.device = device;
    this.outEndpoint = outEndpoint;
    this.input = input;
  }

  /**
   * Open a display, take its HID interface from the driver of the system and start to read.
   * @param device the display
   * @returns the link
   * @throws whatever the USB library throws, and an Error for a device without a HID interface with both endpoints
   */
  static async open(device: UsbDeviceLike): Promise<UsbHidLink> {
    if (!device.opened) await device.open();
    try {
      if (!device.configuration) await device.selectConfiguration(1);
      const usbInterface = device.configuration?.interfaces.find(
        ({ alternate }) => alternate.interfaceClass === HID_CLASS,
      );
      const endpoints = usbInterface?.alternate.endpoints ?? [];
      const output = endpoints.find(({ direction }) => direction === "out");
      const input = endpoints.find(({ direction }) => direction === "in");
      if (!usbInterface || !output || !input) throw new Error("The USB device has no HID endpoints.");
      // Fails when no driver is bound, which is fine; a driver that stays bound makes the claim fail.
      await device.detachKernelDriver?.(usbInterface.interfaceNumber).catch(() => undefined);
      await device.claimInterface(usbInterface.interfaceNumber);
      const link = new UsbHidLink(device, output.endpointNumber, {
        endpointNumber: input.endpointNumber,
        packetSize: input.packetSize ?? HID_REPORT_BYTES,
      });
      void link.receive();
      return link;
    } catch (error) {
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
   * @param data the bytes
   * @returns resolves once the panel has taken all of it
   * @throws FatalSerialError when the panel is gone or takes nothing any more, TransientWriteError when it took only a part
   */
  write(data: Uint8Array): Promise<void> {
    if (this.isClosed) return Promise.reject(new FatalSerialError(new Error("The display was closed.")));
    return writeOut(this.device, this.outEndpoint, data);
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
      if (packets.length > 0) this.reports.push(Uint8Array.from(packets.splice(0)));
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
        if (data.byteLength < packetSize || packets.length >= HID_REPORT_BYTES) deliver();
      }
    } catch {
      // A panel that is gone shows with the next write; until then a failed read is an answer that did not come.
    } finally {
      this.reading = false;
      deliver();
      this.reports.release();
    }
  }

  /** Give the display back; the waiting read ends with it. */
  async close(): Promise<void> {
    this.isClosed = true;
    this.reports.release();
    await this.device.close();
  }
}
