/**
 * A BeadaPanel for the tests, as strict as the real one is said to be: it takes pictures only after it was asked for its
 * data and its stream was reset, takes no command while it holds an answer nobody has read, and knows a picture only by
 * its length. What it does not take is a transfer that never ends.
 */

import { FakeUsbDevice } from "./fakeUsbDevice";

/** How the panel is set up. */
export interface FakeBeadaOptions {
  readonly width?: number;
  readonly height?: number;
  readonly panelLinkVersion?: number;
  readonly maxBrightness?: number;
  /** Whether it has the connection for questions (default true); old firmware has none. */
  readonly statusLink?: boolean;
}

const never = <T>(): Promise<T> => new Promise(() => undefined);
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes).replace(/\0+$/, "");

/**
 * Whether the checksum at the end of a header is right: with it, the words add up to 0xffff.
 * @param header the header
 * @returns true for a right checksum
 */
function isSound(header: Uint8Array): boolean {
  let sum = 0;
  for (let i = 0; i < header.length; i += 2) sum += header[i]! + header[i + 1]! * 256;
  while (sum > 0xffff) sum = (sum % 0x10000) + Math.floor(sum / 0x10000);
  return sum === 0xffff;
}

/** The panel. */
export class FakeBeadaPanel extends FakeUsbDevice {
  /** Every picture that arrived completely, as it is on the screen. */
  readonly pictures: Uint8Array[] = [];
  /** The kinds of the tags that arrived. */
  readonly tags: number[] = [];
  /** What the last stream carries. */
  format = "";
  backlight = 100;
  /** The answers nobody has read yet, by endpoint. */
  readonly held: Record<number, Uint8Array[]> = { 1: [], 2: [] };
  /** How many questions it does not answer. */
  deafFor = 0;
  /** The next transfer of a picture ends after this many bytes. */
  cutAfter: number | null = null;
  private readonly setup: Required<FakeBeadaOptions>;
  private readonly readers: Record<number, ((data: Uint8Array) => void)[]> = { 1: [], 2: [] };
  private asked = false;
  private readyAt = Infinity;
  private pictureBytes = 0;
  private received: number[] = [];

  /** @param options what differs from a BeadaPanel 5 */
  constructor(options: FakeBeadaOptions = {}) {
    const numbers = options.statusLink === false ? [1] : [1, 2];
    super({
      vendorId: 0x4e58,
      productId: 0x1001,
      endpoints: numbers.flatMap((endpointNumber) => [
        { endpointNumber, direction: "in" as const },
        { endpointNumber, direction: "out" as const },
      ]),
    });
    this.setup = {
      width: 800,
      height: 480,
      panelLinkVersion: 2,
      maxBrightness: 100,
      statusLink: true,
      ...options,
    };
  }

  /** @returns the answer to the question for its data */
  info(): Uint8Array {
    const { width, height, panelLinkVersion, maxBrightness } = this.setup;
    const packet = new Uint8Array(100);
    packet.set(new TextEncoder().encode("STATUS-LINK"));
    packet.set([3, 1], 11);
    packet.set([100, 0], 16);
    packet.set([0x38, 0x08, panelLinkVersion, 3, 4, 10], 20);
    packet.set([width & 0xff, width >> 8, height & 0xff, height >> 8], 90);
    packet.set([maxBrightness, 50], 98);
    return packet;
  }

  /**
   * Let the panel send something.
   * @param endpoint the endpoint number
   * @param packet what it sends
   */
  push(endpoint: number, packet: Uint8Array): void {
    const reader = this.readers[endpoint]!.shift();
    if (reader) reader(packet);
    else this.held[endpoint]!.push(packet);
  }

  override async transferIn(endpoint: number, _length: number): Promise<{ data?: DataView }> {
    const packet =
      this.held[endpoint]!.shift() ??
      (await new Promise<Uint8Array>((resolve) => this.readers[endpoint]!.push(resolve)));
    return { data: new DataView(packet.buffer, packet.byteOffset, packet.byteLength) };
  }

  override async transferOut(
    endpoint: number,
    data: Uint8Array<ArrayBuffer>,
  ): Promise<{ status?: string; bytesWritten?: number }> {
    if (this.held[1]!.length + this.held[2]!.length > 0) return never();
    if (endpoint === 2) {
      this.command(data);
    } else {
      if (Date.now() < this.readyAt) return never();
      const { cutAfter } = this;
      if (cutAfter !== null && data.length > 270) {
        this.cutAfter = null;
        this.receive(data.subarray(0, cutAfter));
        return { status: "ok", bytesWritten: cutAfter };
      }
      this.receive(data);
    }
    return { status: "ok", bytesWritten: data.length };
  }

  private command(data: Uint8Array): void {
    const length = data[16]! + data[17]! * 256;
    if (
      text(data.subarray(0, 11)) !== "STATUS-LINK" ||
      length !== data.length ||
      !isSound(data.subarray(0, 20))
    )
      throw new Error("Not a Status-Link message.");
    switch (data[12]) {
      case 1:
        this.asked = true;
        if (this.deafFor > 0) this.deafFor--;
        else this.push(2, this.info());
        break;
      case 2:
        this.pictureBytes = 0;
        this.received = [];
        if (this.asked) this.readyAt = Date.now() + 1000;
        break;
      case 3:
        this.backlight = data[20]!;
        break;
      default:
        throw new Error("Unknown Status-Link message.");
    }
  }

  private receive(data: Uint8Array): void {
    if (data.length === 270 && text(data.subarray(0, 10)) === "PANEL-LINK" && this.received.length === 0) {
      if (!isSound(data)) throw new Error("Wrong checksum.");
      const type = data[11]!;
      const old = this.setup.panelLinkVersion === 1;
      this.tags.push(type);
      this.pictureBytes = 0;
      if (type !== (old ? 1 : 5)) return;
      this.format = text(data.subarray(12, 268));
      const number = (name: string) => Number(new RegExp(`${name}=(\\d+)`).exec(this.format)?.[1]);
      this.pictureBytes = number("width") * number("height") * 2;
      return;
    }
    if (this.pictureBytes === 0) throw new Error("A picture outside of a stream.");
    for (const byte of data) this.received.push(byte);
    while (this.received.length >= this.pictureBytes)
      this.pictures.push(Uint8Array.from(this.received.splice(0, this.pictureBytes)));
  }
}
