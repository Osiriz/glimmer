/**
 * One of the LCD caps of Corsair's coolers and water blocks, for the tests, as strict as its protocol: it takes reports of
 * exactly 1024 bytes on the wire, the ID `02` and the byte `05` first, byte 2 as its model says it, slices that follow each
 * other with an end flag on the one that ends the JPEG, and a valid JPEG of 480x480. It refuses everything else: another
 * report ID, another first byte (the LED colours), any feature report. Written from the tables of the sources, not from
 * the driver, without importing its functions. Behind it are two faces: the `HIDDevice` of the app and the USB device of
 * the server (with the report ID on the wire).
 */

import { decodeJpeg } from "./jpegDecoder";
import type { UsbDeviceLike } from "../shared/display/usb/usbBulkLink";
import type { HidDeviceLike, HidInputReportLike } from "../shared/display/usb/webHidLink";

/** The report ID of a picture, on the wire. */
const REPORT_ID = 0x02;
/** The byte that names a picture. Everything else (the LED colours of the XC7) is refused. */
const PICTURE_START = 0x05;
/** The bytes of one report on the wire, report ID included. */
const REPORT_BYTES = 1024;
/** The bytes of the JPEG in one slice. */
const SLICE_BYTES = 1016;

/** Which cap the fake is, by its product ID. */
export type FakeCorsairProductId = 0x0c39 | 0x0c33 | 0x0c4e | 0x0c43 | 0x0c42 | 0x0c55 | 0x0c57;

/** How the display behaves. */
export interface FakeCorsairOptions {
  /** It goes blank when no picture comes for this long (falls back to its own screen). */
  readonly blanksAfterMs?: number;
  /** It holds the first writes until {@link FakeCorsair.releaseWrites}: a picture is interrupted. */
  readonly hold?: number;
}

/** A picture as it arrived, with the moment of its arrival. */
export interface FakeCorsairFrame {
  readonly jpeg: Uint8Array;
  /** The monotonic moment of the last slice, in milliseconds. */
  readonly at: number;
}

/** The byte 2 of each product, from the table of the sources. */
const MODES: Readonly<Record<number, number>> = {
  0x0c39: 0x40,
  0x0c33: 0x40,
  0x0c4e: 0x01,
  0x0c43: 0x01,
  0x0c42: 0x00,
  0x0c55: 0x00,
  0x0c57: 0x00,
};

/** The cap. */
export class FakeCorsair {
  /** Every report that arrived, the bytes on the wire, report ID included. */
  readonly received: Uint8Array[] = [];
  /** How many reports arrived at all. */
  reports = 0;
  /** Every picture that arrived completely. */
  readonly frames: FakeCorsairFrame[] = [];
  /** Whether it is gone from the bus until {@link plugIn}. */
  gone = false;
  private readonly productId: FakeCorsairProductId;
  private options: FakeCorsairOptions;
  private readonly hidListeners = new Set<(report: Uint8Array) => void>();
  private readonly usbListeners = new Set<(report: Uint8Array) => void>();
  private incoming: { bytes: number[]; index: number } | null = null;
  private lastFrameAt = 0;
  private held: (() => void)[] = [];
  private holdsLeft: number;

  /**
   * @param productId which cap this is
   * @param options how it behaves
   */
  constructor(productId: FakeCorsairProductId, options: FakeCorsairOptions = {}) {
    this.productId = productId;
    this.options = options;
    this.holdsLeft = options.hold ?? 0;
  }

  /**
   * Behave differently from now on.
   * @param options the new behaviour
   */
  behave(options: FakeCorsairOptions): void {
    this.options = options;
    this.holdsLeft = options.hold ?? 0;
  }

  /** Plug the display in again after it was gone. */
  plugIn(): void {
    this.gone = false;
  }

  /** @returns whether its screen is dark for lack of pictures */
  get blank(): boolean {
    const { blanksAfterMs } = this.options;
    return blanksAfterMs !== undefined && performance.now() - this.lastFrameAt > blanksAfterMs;
  }

  /** Let the held writes go through. */
  releaseWrites(): void {
    for (const resolve of this.held.splice(0)) resolve();
  }

  /**
   * Take one report.
   * @param report the bytes on the wire, report ID included
   * @throws Error for anything that is not a picture of this protocol
   */
  receive(report: Uint8Array): void {
    if (this.gone) throw new Error("The device is gone.");
    if (report.length !== REPORT_BYTES) {
      throw new Error(`A report of ${report.length} bytes, expected ${REPORT_BYTES}.`);
    }
    if (report[0] !== REPORT_ID) {
      throw new Error(`A report with the ID ${report[0]}, only ${REPORT_ID} is written.`);
    }
    if (report[1] !== PICTURE_START) {
      throw new Error(`The second byte is ${report[1]}, only ${PICTURE_START} is written.`);
    }
    const mode = MODES[this.productId]!;
    if (report[2] !== mode) throw new Error(`Byte 2 is ${report[2]}, expected ${mode}.`);
    const last = report[3];
    if (last !== 0 && last !== 1) throw new Error(`The end flag is ${last}.`);
    const index = report[4]! + report[5]! * 256;
    const length = report[6]! + report[7]! * 256;
    if (length < 1 || length > SLICE_BYTES) throw new Error(`A slice of ${length} bytes.`);
    if (!last && length !== SLICE_BYTES) {
      throw new Error(`A slice before the last one holds ${length} bytes.`);
    }
    const piece = report.subarray(8, 8 + length);
    if (report.subarray(8 + length).some((byte) => byte !== 0)) {
      throw new Error("The last slice is not zero-padded.");
    }
    if (this.incoming) {
      if (index !== this.incoming.index + 1) throw new Error("The slices do not follow each other.");
    } else if (index !== 0) {
      throw new Error("The first slice is not numbered 0.");
    } else {
      this.incoming = { bytes: [], index };
    }
    this.incoming.bytes.push(...piece);
    this.incoming.index = index;
    this.received.push(Uint8Array.from(report));
    this.reports++;
    if (!last) return;
    const jpeg = Uint8Array.from(this.incoming.bytes);
    this.incoming = null;
    // The picture is a JPEG of 480x480; the decoder refuses a broken one.
    const picture = decodeJpeg(jpeg);
    if (picture.width !== 480 || picture.height !== 480) {
      throw new Error(`A picture of ${picture.width}x${picture.height}.`);
    }
    this.lastFrameAt = performance.now();
    this.frames.push({ jpeg, at: this.lastFrameAt });
  }

  /**
   * The cap as the app sees it, with the collections Windows would list.
   * @param collections which top-level collections to name (default: the one that offers output report `02`)
   * @returns a `HIDDevice`
   */
  hid(
    collections?: readonly {
      readonly outputReports?: readonly { readonly reportId: number }[];
      readonly children?: readonly { readonly outputReports: readonly { readonly reportId: number }[] }[];
    }[],
  ): HidDeviceLike & {
    readonly collections: readonly {
      readonly outputReports?: readonly { readonly reportId: number }[];
      readonly children?: readonly { readonly outputReports: readonly { readonly reportId: number }[] }[];
    }[];
    sendFeatureReport(reportId: number, data: Uint8Array): Promise<void>;
  } {
    const wrapped = new Map<(event: HidInputReportLike) => void, (report: Uint8Array) => void>();
    const reported = collections ?? [{ outputReports: [{ reportId: REPORT_ID }] }];
    const device = {
      opened: false,
      vendorId: 0x1b1c,
      productId: this.productId,
      collections: reported,
      open: async () => {
        if (this.gone) throw new Error("The device is gone.");
        device.opened = true;
      },
      close: async () => {
        device.opened = false;
      },
      sendReport: async (reportId: number, data: Uint8Array<ArrayBuffer>) => {
        if (!device.opened) throw new Error("The device is not open.");
        if (reportId !== REPORT_ID) throw new Error(`The report ID ${reportId} is not ours.`);
        await this.takeWire(Uint8Array.from([REPORT_ID, ...data]));
      },
      sendFeatureReport: async (_reportId: number, _data: Uint8Array): Promise<void> => {
        throw new Error("The display takes no feature report.");
      },
      addEventListener: (_type: "inputreport", listener: (event: HidInputReportLike) => void) => {
        const forward = (report: Uint8Array) => listener({ data: new DataView(report.slice().buffer) });
        wrapped.set(listener, forward);
        this.hidListeners.add(forward);
      },
      removeEventListener: (_type: "inputreport", listener: (event: HidInputReportLike) => void) => {
        this.hidListeners.delete(wrapped.get(listener)!);
      },
    };
    return device;
  }

  /**
   * The cap as the server sees it: a HID interface with the interrupt endpoints.
   * @returns a USB device
   */
  usb(): UsbDeviceLike {
    const packets: Uint8Array[] = [];
    const reads: { resolve: (data: { data: DataView }) => void; reject: (error: Error) => void }[] = [];
    const serve = () => {
      while (reads.length > 0 && packets.length > 0) {
        const packet = packets.shift()!;
        reads.shift()!.resolve({ data: new DataView(packet.slice().buffer) });
      }
    };
    const listener = (report: Uint8Array) => {
      packets.push(report.subarray(0, REPORT_BYTES));
      serve();
    };
    let opened = false;
    return {
      get opened() {
        return opened;
      },
      vendorId: 0x1b1c,
      productId: this.productId,
      productName: "Corsair LCD cap",
      serialNumber: "FAKE",
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            alternate: {
              interfaceClass: 3,
              endpoints: [
                { endpointNumber: 1, direction: "out", packetSize: REPORT_BYTES },
                { endpointNumber: 2, direction: "in", packetSize: REPORT_BYTES },
              ],
            },
          },
        ],
      },
      open: async () => {
        if (this.gone) throw new Error("The device is gone.");
        opened = true;
        this.usbListeners.add(listener);
      },
      close: async () => {
        opened = false;
        this.usbListeners.delete(listener);
        for (const read of reads.splice(0)) read.reject(new Error("closed"));
      },
      selectConfiguration: async () => undefined,
      claimInterface: async () => undefined,
      clearHalt: async () => undefined,
      detachKernelDriver: async () => undefined,
      transferOut: async (_endpoint: number, data: Uint8Array) => {
        if (!opened) throw new Error("The device is not open.");
        await this.takeWire(Uint8Array.from(data));
        return { status: "ok", bytesWritten: data.length };
      },
      transferIn: () =>
        new Promise<{ data: DataView }>((resolve, reject) => {
          reads.push({ resolve, reject });
          serve();
        }),
    };
  }

  /**
   * Take one report from either face, holding it while the test asks for it.
   * @param report the bytes on the wire
   */
  private async takeWire(report: Uint8Array): Promise<void> {
    if (this.holdsLeft > 0) {
      this.holdsLeft--;
      await new Promise<void>((resolve) => this.held.push(resolve));
    }
    this.receive(report);
  }
}
