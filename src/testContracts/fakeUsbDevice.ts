/** A USB display for the tests: it keeps what it gets and answers when it is told to. */

import type { UsbDeviceLike } from "../shared/display/usb/usbBulkLink";

type Endpoint = { readonly endpointNumber: number; readonly direction: "in" | "out" };

/** How the device is set up. */
export interface FakeUsbOptions {
  readonly vendorId?: number;
  readonly productId?: number;
  /** Whether a configuration is active already (default true). */
  readonly configured?: boolean;
  readonly endpoints?: readonly Endpoint[];
  /** What it answers to a transfer; null for nothing. */
  readonly answer?: (data: Uint8Array) => Uint8Array | null;
}

/** A device in memory. */
export class FakeUsbDevice implements UsbDeviceLike {
  opened = false;
  readonly vendorId: number;
  readonly productId: number;
  readonly serialNumber = "FAKE";
  configuration: UsbDeviceLike["configuration"] = null;
  readonly claimed: number[] = [];
  readonly sent: { readonly endpoint: number; readonly data: Uint8Array }[] = [];
  /** How many reads were started. */
  reads = 0;
  /** The endpoints that were read. */
  readonly readEndpoints: number[] = [];
  /** The endpoints that were freed after a stall. */
  readonly freed: (readonly ["in" | "out", number])[] = [];
  private readonly options: FakeUsbOptions;
  private readonly waiting: ((data: Uint8Array) => void)[] = [];
  private readonly answers: Uint8Array[] = [];

  /** @param options what differs from a display that never answers */
  constructor(options: FakeUsbOptions = {}) {
    this.options = options;
    this.vendorId = options.vendorId ?? 0x1cbe;
    this.productId = options.productId ?? 0x0088;
    if (options.configured !== false) this.configure();
  }

  private configure(): void {
    const endpoints = this.options.endpoints ?? [
      { endpointNumber: 1, direction: "in" },
      { endpointNumber: 1, direction: "out" },
    ];
    this.configuration = { interfaces: [{ interfaceNumber: 0, alternate: { endpoints } }] };
  }

  async open(): Promise<void> {
    this.opened = true;
  }

  async close(): Promise<void> {
    this.opened = false;
  }

  async selectConfiguration(_value: number): Promise<void> {
    this.configure();
  }

  async claimInterface(interfaceNumber: number): Promise<void> {
    this.claimed.push(interfaceNumber);
  }

  async clearHalt(direction: "in" | "out", endpoint: number): Promise<void> {
    this.freed.push([direction, endpoint]);
  }

  async transferOut(
    endpoint: number,
    data: Uint8Array<ArrayBuffer>,
  ): Promise<{ status?: string; bytesWritten?: number }> {
    this.sent.push({ endpoint, data: data.slice() });
    const answer = this.options.answer?.(data);
    if (answer) this.say(answer);
    return { status: "ok", bytesWritten: data.length };
  }

  async transferIn(endpoint: number, _length: number): Promise<{ data?: DataView }> {
    this.reads++;
    this.readEndpoints.push(endpoint);
    const data =
      this.answers.shift() ?? (await new Promise<Uint8Array>((resolve) => this.waiting.push(resolve)));
    return { data: new DataView(data.buffer, data.byteOffset, data.byteLength) };
  }

  /**
   * Let the display send something.
   * @param data what it sends
   */
  say(data: Uint8Array): void {
    const reader = this.waiting.shift();
    if (reader) reader(data);
    else this.answers.push(data);
  }
}
