/**
 * The serial transport of the server: node-serialport behind the `SerialWriter` of the shared protocol class.
 * What tests with a real panel showed it needs:
 *
 * - `lock: true` (an exclusive lock), so a second Glimmer cannot mix its bytes into the picture;
 * - a time limit on every open, write and drain: a write or drain on a port that closed meanwhile never calls
 *   back, it waits for a reopen, so a write to a closed port is refused at once;
 * - listeners on `error` and `close` (an unplug ends with `close`, `disconnected: true`): an unhandled `error`
 *   event would end the process; the link reports the loss once instead.
 *
 * Every error leaves here as a kind of `FatalSerialError` (serialErrorMap.ts). The port itself is injected, so
 * the native binding is loaded only by the process entry.
 */

import type { SerialWriter } from "../../../src/shared/display/panelDriver";
import { FatalSerialError } from "../../../src/shared/display/serialErrors";
import { mapNodeSerialError } from "./serialErrorMap";

/** The options node-serialport is opened with. */
export interface NodePortOptions {
  readonly path: string;
  readonly baudRate: number;
  readonly rtscts: boolean;
  readonly lock: boolean;
  readonly autoOpen: false;
}

/** The callback of a port operation (node-serialport passes null or nothing on success). */
export type PortCallback = (error: Error | null | undefined) => void;

/** The part of node-serialport's `SerialPort` the link uses. */
export interface NodePort {
  readonly isOpen: boolean;
  open(callback: PortCallback): void;
  write(data: Buffer, callback: PortCallback): unknown;
  drain(callback: PortCallback): void;
  close(callback: PortCallback): void;
  on(event: "data", listener: (data: Uint8Array) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "close", listener: (error?: (Error & { disconnected?: boolean }) | null) => void): unknown;
}

/** Creates a port (`new SerialPort(options)` in the process entry). */
export type NodePortFactory = (options: NodePortOptions) => NodePort;

/** How the link is opened. */
export interface NodeSerialLinkOptions {
  readonly path: string;
  /** Hardware flow control (RTS/CTS); `SERIAL_RTSCTS=auto` means on. */
  readonly rtscts: boolean;
  /** Called once when the port fails or closes without a `close()` of ours. */
  readonly onLost: (error: FatalSerialError) => void;
  /** The time limit of open, write, drain and close (5 s, like the exe's `SERIAL_WRITE_TIMEOUT_MS`). */
  readonly timeoutMs?: number;
}

/** The baud rate of the rev-A panel (the Python original and the exe use the same). */
export const BAUD_RATE = 115200;
/** The default time limit of every port operation. */
export const SERIAL_TIMEOUT_MS = 5000;

/**
 * Run a callback-style port operation with a time limit.
 * @param what what is done (for the timeout message)
 * @param timeoutMs the time limit
 * @param operation starts the operation and calls back once
 * @returns resolves when the operation succeeded
 */
function withTimeout(
  what: string,
  timeoutMs: number,
  operation: (done: (error: Error | null | undefined) => void) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new FatalSerialError(new Error(`${what} timed out after ${timeoutMs} ms`)));
    }, timeoutMs);
    operation((error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(mapNodeSerialError(error));
      else resolve();
    });
  });
}

/** A serial port to the panel, open until `close()` or a loss. */
export class NodeSerialLink implements SerialWriter {
  private readonly port: NodePort;
  private readonly timeoutMs: number;
  private readonly onLost: (error: FatalSerialError) => void;
  private closedByUs = false;
  private lost = false;
  private listener: ((data: Uint8Array) => void) | null = null;

  /**
   * @param port the port, not opened yet
   * @param options the path, flow control, loss callback and time limit
   */
  private constructor(port: NodePort, options: NodeSerialLinkOptions) {
    this.port = port;
    this.timeoutMs = options.timeoutMs ?? SERIAL_TIMEOUT_MS;
    this.onLost = options.onLost;
    // Always read, so that the input buffer cannot fill up; without a listener the bytes are dropped.
    port.on("data", (data) => this.listener?.(data));
    port.on("error", (error) => this.reportLoss(error));
    port.on("close", (error) => {
      if (!this.closedByUs) this.reportLoss(error ?? new Error("The port closed."));
    });
  }

  /**
   * Open the port.
   * @param factory creates the node-serialport object
   * @param options the path, flow control, loss callback and time limit
   * @returns the open link
   * @throws FatalSerialError (or one of its kinds) when the port cannot be opened
   */
  static async open(factory: NodePortFactory, options: NodeSerialLinkOptions): Promise<NodeSerialLink> {
    let port: NodePort;
    try {
      port = factory({
        path: options.path,
        baudRate: BAUD_RATE,
        rtscts: options.rtscts,
        lock: true,
        autoOpen: false,
      });
    } catch (error) {
      throw mapNodeSerialError(error);
    }
    const link = new NodeSerialLink(port, options);
    await withTimeout("Opening the port", link.timeoutMs, (done) => port.open(done));
    return link;
  }

  /** @returns whether the port is open and was not lost */
  get isOpen(): boolean {
    return this.port.isOpen && !this.lost && !this.closedByUs;
  }

  /**
   * Write bytes.
   * @param data the bytes
   * @returns resolves once the binding accepted them
   */
  write(data: Uint8Array): Promise<void> {
    if (!this.isOpen) return Promise.reject(new FatalSerialError(new Error("The port is not open.")));
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    return withTimeout("Serial write", this.timeoutMs, (done) => this.port.write(bytes, done));
  }

  /** @returns resolves once everything written so far has been transmitted */
  drain(): Promise<void> {
    if (!this.isOpen) return Promise.reject(new FatalSerialError(new Error("The port is not open.")));
    return withTimeout("Serial drain", this.timeoutMs, (done) => this.port.drain(done));
  }

  /**
   * Hand over what the panel sends.
   * @param onData gets the bytes as they arrive
   * @returns ends it
   */
  listen(onData: (data: Uint8Array) => void): () => void {
    this.listener = onData;
    return () => {
      this.listener = null;
    };
  }

  /** Close the port; a failure or a timeout is ignored (the device may be gone). */
  async close(): Promise<void> {
    if (this.closedByUs) return;
    this.closedByUs = true;
    if (!this.port.isOpen) return;
    await withTimeout("Closing the port", this.timeoutMs, (done) => this.port.close(done)).catch(
      () => undefined,
    );
  }

  /**
   * Report a loss once.
   * @param error what the port reported
   */
  private reportLoss(error: unknown): void {
    if (this.lost || this.closedByUs) return;
    this.lost = true;
    this.onLost(mapNodeSerialError(error));
  }
}
