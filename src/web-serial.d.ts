/**
 * Minimal Web Serial API type declarations (renderer). The API is not yet in
 * lib.dom for the TS version pinned here, so declare what we use.
 */

interface SerialPortInfo {
  usbVendorId: number;
  usbProductId: number;
  /** USB serial number string (Chrome 121+); undefined when unavailable. */
  serialNumber?: string;
}

interface SerialPort {
  open(options: SerialOptions): Promise<void>;
  close(): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  getInfo(): SerialPortInfo;
  /** Web Serial disconnect event: fired when the device is unplugged/reset. */
  addEventListener(type: "disconnect", listener: () => void): void;
  removeEventListener(type: "disconnect", listener: () => void): void;
}

interface SerialOptions {
  baudRate: number;
  dataBits?: 7 | 8;
  stopBits?: 1 | 2;
  parity?: "none" | "even" | "odd";
  bufferSize?: number;
  flowControl?: "none" | "hardware";
}

interface Serial {
  getPorts(): Promise<SerialPort[]>;
  requestPort(options?: SerialPortRequestOptions): Promise<SerialPort>;
}

interface SerialPortRequestOptions {
  filters?: Array<{ usbVendorId?: number; usbProductId?: number }>;
}

interface Navigator {
  readonly serial: Serial;
}
