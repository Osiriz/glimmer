/**
 * A Trofeo Vision 6.86" for the tests, as strict as the protocol: it takes blocks of exactly 512 bytes, a greeting with
 * nothing but its magic bytes, and pictures with a correct header that are filled up with zeros. Behind it are two faces:
 * the `HIDDevice` of the app and the USB device of the server.
 */

import type { UsbDeviceLike } from "../shared/display/usb/usbBulkLink";
import type { HidDeviceLike, HidInputReportLike } from "../shared/display/usb/webHidLink";

const MAGIC = [0xda, 0xdb, 0xdc, 0xdd];

/** How the panel behaves. */
export interface FakeTrofeoOptions {
  /** The panel code it names (default 128). */
  readonly code?: number;
  readonly variant?: number;
  /** How many greetings it does not answer. */
  readonly deafFor?: number;
  /** How late it answers, in milliseconds. */
  readonly delayMs?: number;
  /** It vanishes from the bus when it is greeted, and has to be plugged in again. */
  readonly restartsOnGreeting?: boolean;
  /** It goes blank when no picture comes for this long. */
  readonly blanksAfterMs?: number;
}

/** A picture as it arrived. */
export interface FakeFrame {
  readonly jpeg: Uint8Array;
}

/**
 * The reply of a panel.
 * @param code the panel code
 * @param variant the variant
 * @returns a report of 512 bytes with a serial number behind byte 20
 */
export function trofeoReply(code = 128, variant = 1): Uint8Array {
  const reply = new Uint8Array(512);
  reply.set(MAGIC);
  reply[4] = variant;
  reply[5] = code;
  reply[12] = 1;
  reply[16] = 0x10;
  reply.set(new TextEncoder().encode("SERIALNUMBER0001"), 20);
  return reply;
}

/** The panel. */
export class FakeTrofeo {
  greetings = 0;
  /** Every block that arrived. */
  blocks = 0;
  readonly frames: FakeFrame[] = [];
  /** Whether it restarted and is gone until {@link plugIn}. */
  gone = false;
  private options: FakeTrofeoOptions;
  private readonly listeners = new Set<(report: Uint8Array) => void>();
  private incoming: { bytes: number[]; length: number; need: number } | null = null;
  private lastFrameAt = 0;

  /** @param options what differs from a panel that answers at once */
  constructor(options: FakeTrofeoOptions = {}) {
    this.options = options;
  }

  /**
   * Behave differently from now on.
   * @param options the new behaviour
   */
  behave(options: FakeTrofeoOptions): void {
    this.options = options;
  }

  /** Plug a restarted panel in again. */
  plugIn(): void {
    this.gone = false;
  }

  /** @returns whether its screen is dark for lack of pictures */
  get blank(): boolean {
    const { blanksAfterMs } = this.options;
    return blanksAfterMs !== undefined && performance.now() - this.lastFrameAt > blanksAfterMs;
  }

  /**
   * Send a report to the host.
   * @param report the bytes
   */
  say(report: Uint8Array): void {
    for (const listener of this.listeners) listener(report);
  }

  /**
   * Take one output report.
   * @param block the bytes
   * @throws Error for anything that is not the protocol
   */
  receive(block: Uint8Array): void {
    if (this.gone) throw new Error("The device is gone.");
    if (block.length !== 512) throw new Error(`A block of ${block.length} bytes.`);
    this.blocks++;
    if (this.incoming) {
      this.take(block);
      return;
    }
    if (!MAGIC.every((byte, index) => block[index] === byte)) throw new Error("Wrong magic bytes.");
    if (block[4] === 2) {
      this.startFrame(block);
      return;
    }
    if (block[12] !== 1 || block.some((byte, index) => index > 3 && index !== 12 && byte !== 0)) {
      throw new Error("Not a greeting.");
    }
    this.greet();
  }

  private greet(): void {
    this.greetings++;
    const { code, variant, deafFor = 0, delayMs, restartsOnGreeting } = this.options;
    if (restartsOnGreeting) {
      this.gone = true;
      return;
    }
    if (this.greetings <= deafFor) return;
    const reply = trofeoReply(code, variant);
    setTimeout(() => this.say(reply), delayMs ?? 1);
  }

  private startFrame(block: Uint8Array): void {
    const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
    if (view.getUint16(8, true) !== 1280 || view.getUint16(10, true) !== 480 || block[12] !== 2) {
      throw new Error("Wrong picture header.");
    }
    const length = view.getUint32(16, true);
    this.incoming = { bytes: [], length, need: Math.ceil((20 + length) / 512) * 512 };
    this.take(block);
  }

  private take(block: Uint8Array): void {
    const incoming = this.incoming!;
    incoming.bytes.push(...block);
    if (incoming.bytes.length < incoming.need) return;
    this.incoming = null;
    const end = 20 + incoming.length;
    if (incoming.bytes.slice(end).some((byte) => byte !== 0)) throw new Error("Wrong padding.");
    this.frames.push({ jpeg: Uint8Array.from(incoming.bytes.slice(20, end)) });
    this.lastFrameAt = performance.now();
  }

  /**
   * The panel as the app sees it.
   * @param reports the collections have output reports (default); without them it is the other part of the device
   * @returns a `HIDDevice`
   */
  hid(reports = true): HidDeviceLike & {
    readonly collections: readonly { readonly outputReports: readonly { readonly reportId?: number }[] }[];
  } {
    const wrapped = new Map<(event: HidInputReportLike) => void, (report: Uint8Array) => void>();
    const device = {
      opened: false,
      vendorId: 0x0416,
      productId: 0x5302,
      collections: [{ outputReports: reports ? [{}] : [] }],
      open: async () => {
        if (this.gone) throw new Error("The device is gone.");
        device.opened = true;
      },
      close: async () => {
        device.opened = false;
      },
      sendReport: async (_id: number, data: Uint8Array) => {
        if (!device.opened) throw new Error("The device is not open.");
        this.receive(data);
      },
      addEventListener: (_type: "inputreport", listener: (event: HidInputReportLike) => void) => {
        const forward = (report: Uint8Array) => listener({ data: new DataView(report.slice().buffer) });
        wrapped.set(listener, forward);
        this.listeners.add(forward);
      },
      removeEventListener: (_type: "inputreport", listener: (event: HidInputReportLike) => void) => {
        this.listeners.delete(wrapped.get(listener)!);
      },
    };
    return device;
  }

  /**
   * The panel as the server sees it: a HID interface with the reported endpoints, and a vendor interface.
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
      for (let i = 0; i < report.length; i += 8) packets.push(report.subarray(i, i + 8));
      serve();
    };
    let opened = false;
    return {
      get opened() {
        return opened;
      },
      vendorId: 0x0416,
      productId: 0x5302,
      serialNumber: "FAKE",
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            alternate: {
              interfaceClass: 3,
              endpoints: [
                { endpointNumber: 2, direction: "out", packetSize: 512 },
                { endpointNumber: 3, direction: "in", packetSize: 8 },
              ],
            },
          },
          { interfaceNumber: 1, alternate: { interfaceClass: 255, endpoints: [] } },
        ],
      },
      open: async () => {
        if (this.gone) throw new Error("The device is gone.");
        opened = true;
        this.listeners.add(listener);
      },
      close: async () => {
        opened = false;
        this.listeners.delete(listener);
        for (const read of reads.splice(0)) read.reject(new Error("closed"));
      },
      selectConfiguration: async () => undefined,
      claimInterface: async () => undefined,
      clearHalt: async () => undefined,
      transferOut: async (_endpoint: number, data: Uint8Array) => {
        if (!opened) throw new Error("The device is not open.");
        this.receive(data);
        return { status: "ok", bytesWritten: data.length };
      },
      transferIn: () =>
        new Promise<{ data: DataView }>((resolve, reject) => {
          reads.push({ resolve, reject });
          serve();
        }),
    };
  }
}
