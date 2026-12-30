/**
 * The connection to a display that is a plain USB device: one bulk endpoint in each direction. It only needs the part of
 * the WebUSB interface below, which the browser of the app (`navigator.usb`) and the `usb` package of the server both have.
 */

import { FatalSerialError, TransientWriteError } from "../serialErrors";
import type { SerialWriter } from "../panelDriver";

/** The part of a WebUSB `USBDevice` that is used. */
export interface UsbDeviceLike {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  /** The class of the device, where known; 9 is a hub. */
  readonly deviceClass?: number;
  readonly serialNumber?: string | null | undefined;
  /** The product name, where the platform tells it (AIGO's screen names itself here). */
  readonly productName?: string | null | undefined;
  /** The active configuration; null or undefined before one is selected. */
  readonly configuration?:
    | {
        readonly interfaces: readonly {
          readonly interfaceNumber: number;
          readonly alternate: {
            /** The class of the interface; 3 is HID. */
            readonly interfaceClass?: number;
            readonly endpoints: readonly {
              readonly endpointNumber: number;
              readonly direction: "in" | "out";
              readonly packetSize?: number;
            }[];
          };
        }[];
      }
    | null
    | undefined;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  /** Take an interface from the driver of the system; only the `usb` package has it, and only on Linux it does something. */
  detachKernelDriver?(interfaceNumber: number): Promise<void>;
  /** Give the interface back to it; like {@link detachKernelDriver}. */
  attachKernelDriver?(interfaceNumber: number): Promise<void>;
  releaseInterface?(interfaceNumber: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  clearHalt(direction: "in" | "out", endpointNumber: number): Promise<void>;
  transferOut(
    endpointNumber: number,
    data: Uint8Array<ArrayBuffer>,
  ): Promise<{ readonly status?: string | undefined; readonly bytesWritten?: number }>;
  transferIn(endpointNumber: number, length: number): Promise<{ readonly data?: DataView | undefined }>;
}

/** A connection that can be asked for the next answer. */
export interface UsbLink extends SerialWriter {
  /**
   * Wait for what the panel sends next.
   * @param timeoutMs the longest wait
   * @returns the bytes, null when nothing came in time
   */
  read(timeoutMs: number): Promise<Uint8Array | null>;
}

/** A display that has further connections besides the one for the pictures. */
export interface UsbChannels extends UsbLink {
  /**
   * Another connection of the same display.
   * @param endpointNumber its endpoint number, the same in both directions
   * @returns the connection, always the same one for a number; null when the display has no such endpoints
   */
  channel(endpointNumber: number): UsbLink | null;
}

/** The longest write, like the control program of the manufacturer. */
export const USB_WRITE_TIMEOUT_MS = 10_000;
/** The longest answer. */
const REPLY_BYTES = 512;
/** The longest wait for a blocked endpoint to be freed. */
const CLEAR_HALT_TIMEOUT_MS = 1000;

/**
 * What the manufacturers document for all models: interface 0, OUT 0x01, IN 0x81 (Turing, docs/win207-protocol.md); the
 * BeadaPanel has OUT 0x02 and IN 0x82 as well (Status-Link, section 1).
 */
const DOCUMENTED: UsbDeviceLike["configuration"] = {
  interfaces: [
    {
      interfaceNumber: 0,
      alternate: {
        endpoints: [
          { endpointNumber: 1, direction: "out" },
          { endpointNumber: 1, direction: "in" },
          { endpointNumber: 2, direction: "out" },
          { endpointNumber: 2, direction: "in" },
        ],
      },
    },
  ],
};

/**
 * Read the active configuration. The `usb` package of the server throws where a browser returns null, and also when the
 * panel does not name its configuration or an interface, which nobody needs.
 * @param device the open device
 * @returns the configuration, the documented one when it cannot be read, null when none is active
 */
function configurationOf(device: UsbDeviceLike): UsbDeviceLike["configuration"] {
  try {
    return device.configuration;
  } catch (error) {
    return String(error).includes("not configured") ? null : DOCUMENTED;
  }
}

/**
 * Give up on a USB operation that does not finish in time.
 * @param promise the operation
 * @param ms the longest wait
 * @param late what happens then
 * @returns the result of the operation or of `late`
 */
export async function within<T>(promise: Promise<T>, ms: number, late: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      try {
        resolve(late());
      } catch (error) {
        reject(error);
      }
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Send a block to an endpoint as one transfer.
 * @param device the open device
 * @param endpointNumber the endpoint to write to
 * @param data the bytes
 * @returns resolves once the panel has taken all of it
 * @throws FatalSerialError when the panel is gone or takes nothing any more, TransientWriteError when it took only a part
 */
export async function writeOut(
  device: UsbDeviceLike,
  endpointNumber: number,
  data: Uint8Array,
): Promise<void> {
  /** Free the endpoint after a stall: it would refuse every later write, also the ones of the next connection. */
  const unblock = async (): Promise<void> => {
    const cleared = device.clearHalt("out", endpointNumber).catch(() => undefined);
    await within(cleared, CLEAR_HALT_TIMEOUT_MS, () => undefined);
  };
  let sent;
  let timedOut = false;
  try {
    sent = await within(
      device.transferOut(endpointNumber, Uint8Array.from(data)),
      USB_WRITE_TIMEOUT_MS,
      () => {
        timedOut = true;
        throw new Error(`USB write timed out after ${USB_WRITE_TIMEOUT_MS / 1000} s.`);
      },
    );
  } catch (error) {
    // Not after a timeout: that transfer is still running.
    if (!timedOut) await unblock();
    throw new FatalSerialError(error);
  }
  // A browser reports a stall like this, the `usb` package throws.
  if (sent.status === "stall") await unblock();
  if (
    (sent.status !== undefined && sent.status !== "ok") ||
    (sent.bytesWritten ?? data.length) !== data.length
  ) {
    throw new TransientWriteError(
      new Error(`USB write ended early (${sent.status}, ${sent.bytesWritten} bytes).`),
    );
  }
}

/** An open display. */
export class UsbBulkLink implements UsbChannels {
  private readonly device: UsbDeviceLike;
  private readonly outEndpoint: number;
  private readonly inEndpoint: number;
  /** A read that is still waiting: it cannot be taken back, so the next `read` goes on waiting for it. */
  private pending: Promise<Uint8Array | null> | null = null;
  /** The other connections of the display, by their endpoint number. */
  private readonly channels: ReadonlyMap<number, UsbBulkLink>;
  /** Whether an answer that comes between two reads waits for the next one. Without it, it is dropped as too late. */
  private readonly keepsAnswers: boolean;

  private constructor(
    device: UsbDeviceLike,
    outEndpoint: number,
    inEndpoint: number,
    channels: ReadonlyMap<number, UsbBulkLink>,
    keepsAnswers: boolean,
  ) {
    this.device = device;
    this.outEndpoint = outEndpoint;
    this.inEndpoint = inEndpoint;
    this.channels = channels;
    this.keepsAnswers = keepsAnswers;
  }

  /**
   * Open a display and take its interface.
   * @param device the display
   * @returns the link
   * @throws whatever the USB library throws, for example because no driver is bound or another program has the display
   */
  static async open(device: UsbDeviceLike): Promise<UsbBulkLink> {
    if (!device.opened) await device.open();
    try {
      let configuration = configurationOf(device);
      if (!configuration) {
        await device.selectConfiguration(1);
        configuration = configurationOf(device);
      }
      const [usbInterface] = configuration?.interfaces ?? [];
      const endpoints = usbInterface?.alternate.endpoints ?? [];
      const numberOf = (direction: "in" | "out") =>
        endpoints.find((endpoint) => endpoint.direction === direction)?.endpointNumber;
      const [output, input] = [numberOf("out"), numberOf("in")];
      if (!usbInterface || output === undefined || input === undefined) {
        throw new Error("The USB device has no endpoints for pictures.");
      }
      await device.claimInterface(usbInterface.interfaceNumber);
      const answering = new Set(
        endpoints.filter(({ direction }) => direction === "in").map((endpoint) => endpoint.endpointNumber),
      );
      const others = endpoints
        .filter(
          ({ direction, endpointNumber: number }) =>
            direction === "out" && number !== output && answering.has(number),
        )
        .map(
          ({ endpointNumber: number }) =>
            [number, new UsbBulkLink(device, number, number, new Map(), true)] as const,
        );
      return new UsbBulkLink(device, output, input, new Map(others), false);
    } catch (error) {
      await device.close().catch(() => undefined);
      throw error;
    }
  }

  /**
   * Another connection of the same display.
   * @param endpointNumber its endpoint number, the same in both directions
   * @returns the connection, null when the display has no such endpoints
   */
  channel(endpointNumber: number): UsbBulkLink | null {
    return this.channels.get(endpointNumber) ?? null;
  }

  /**
   * Send a block as one transfer.
   * @param data the bytes
   * @returns resolves once the panel has taken all of it
   * @throws FatalSerialError when the panel is gone or takes nothing any more, TransientWriteError when it took only a part
   */
  write(data: Uint8Array): Promise<void> {
    return writeOut(this.device, this.outEndpoint, data);
  }

  /**
   * Wait for what the panel sends next.
   * @param timeoutMs the longest wait
   * @returns the bytes (none for an empty packet), null when nothing came in time or the read failed
   */
  async read(timeoutMs: number): Promise<Uint8Array | null> {
    const running = (this.pending ??= this.receive());
    const received = await within<{ readonly answer: Uint8Array | null } | null>(
      running.then((answer) => ({ answer })),
      timeoutMs,
      () => null,
    );
    if (!received) return null;
    this.pending = null;
    return received.answer;
  }

  /** @returns the next packet, null when the read failed */
  private async receive(): Promise<Uint8Array | null> {
    try {
      const { data } = await this.device.transferIn(this.inEndpoint, REPLY_BYTES);
      return data ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(0);
    } catch {
      // A panel that is gone shows with the next write; until then a failed read is an answer that did not come.
      return null;
    } finally {
      if (!this.keepsAnswers) this.pending = null;
    }
  }

  /** Give the display back. */
  async close(): Promise<void> {
    await this.device.close();
  }
}
