/**
 * The session to the display: opening the serial port or the USB device (writer, reader
 * drain, driver, send loop), closing it again and the USB "disconnect" listener.
 * It publishes the session on `state`; when to open, close and retry is the
 * decision of connection.ts.
 */

import type { PanelDriver, SerialWriter } from "../shared/display/panelDriver";
import {
  createHidDriver,
  createSerialDriver,
  createUsbDriver,
  type SerialPanel,
} from "../shared/display/panelDrivers";
import { SendLoop, idleResend } from "../shared/display/sendLoop";
import { isHidPanel, isUsbPanel, type HidPanel, type UsbPanel } from "../shared/display/panelModels";
import { UsbBulkLink } from "../shared/display/usb/usbBulkLink";
import {
  FatalSerialError,
  PortOpenError,
  UnsupportedDisplayError,
  UsbOpenError,
} from "../shared/display/serialErrors";
import { simulatedDisplayOf } from "../shared/display/simulatedDisplay";
import { connectionFacts } from "./connectionFacts";
import { BAUDRATE } from "./constants";
import { outage } from "./connectionOutage";
import { handshakeGate } from "./handshakeGate";
import { HidPort, panelOf, UsbPort, withSerialTimeout, type DisplayPort } from "./displayPorts";
import { logger } from "./elements";
import { setCapabilities, setDisplaySize, transferFrame } from "./scene";
import { updateMeta } from "./settings";
import { state } from "./state";

/** The open streams of a serial port. The reader drains what the panel sends: unexpected data must not pile up in the
 *  buffer of Chromium and stall the link. */
export const sessionStreams: {
  reader: ReadableStreamDefaultReader<Uint8Array> | null;
  writer: WritableStreamDefaultWriter<Uint8Array> | null;
} = { reader: null, writer: null };

// One listener per port, so detaching always removes exactly what was attached.
const disconnectListeners = new WeakMap<DisplayPort, () => void>();

/** Watch a connected port for sudden USB loss (unplug, reset, driver
 *  restart). Attach only once the init sequence succeeded, so the RESET's
 *  own intentional USB drop never reaches the loss handler.
 *  @param port the connected port
 *  @param onDisconnect called when the USB device disappears */
export function attachDisconnectListener(port: DisplayPort, onDisconnect: () => void): void {
  detachDisconnectListener(port);
  disconnectListeners.set(port, onDisconnect);
  port.addEventListener("disconnect", onDisconnect);
}

/** Detach the USB "disconnect" listener from a port (best effort).
 *  @param port the port whose listener should be removed */
function detachDisconnectListener(port: DisplayPort): void {
  const listener = disconnectListeners.get(port);
  if (!listener) return;
  disconnectListeners.delete(port);
  try {
    port.removeEventListener("disconnect", listener);
  } catch {
    // best effort
  }
}

/**
 * Open the port with hardware flow control (rtscts=True in the Python original), or without it when the
 * driver refuses it. Each attempt may take SERIAL_WRITE_TIMEOUT_MS: a driver that never answers must not
 * leave the app "connecting" forever.
 * @param port the port to open
 * @throws FatalSerialError when an attempt timed out; the open error when the port is already open or
 *   cannot be opened without flow control either
 */
async function openPort(port: SerialPort): Promise<void> {
  try {
    await withSerialTimeout(
      port.open({ baudRate: BAUDRATE, bufferSize: 1024 * 1024, flowControl: "hardware" }),
      "Opening the port",
    );
  } catch (e1) {
    // A timeout leaves the first attempt running, and an open port refuses any open: no second attempt.
    if (e1 instanceof FatalSerialError || isAlreadyOpen(e1)) throw e1;
    outage.once("warn", `Opening the port with hardware flow control failed, trying without: ${e1}`);
    await withSerialTimeout(port.open({ baudRate: BAUDRATE, bufferSize: 1024 * 1024 }), "Opening the port");
  }
}

/**
 * Open the port, also when an earlier session could not close it in time: close it then and try once more.
 * @param port the port to open
 */
async function openOrReopenPort(port: SerialPort): Promise<void> {
  try {
    await openPort(port);
  } catch (error) {
    if (!isAlreadyOpen(error)) throw error;
    outage.once("warn", "The port was still open from the last connection — closing it and trying again.");
    await withSerialTimeout(port.close(), "Closing the port");
    await openPort(port);
  }
}

/**
 * Whether open() failed because the port is open already (Web Serial: InvalidStateError).
 * @param error what open() threw
 * @returns true for an already open port
 */
function isAlreadyOpen(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "InvalidStateError";
}

/**
 * Wrap an open port into a SerialWriter for the shared LCD class. The stream's writer is kept in `sessionStreams.writer`, so
 * a later close can release it before closing the port.
 * @param port the open port
 * @returns the writer
 * @throws Error when the port has no writable stream
 */
export function createSerialWriter(port: SerialPort): SerialWriter {
  const writable = port.writable;
  if (!writable) throw new Error("The serial port has no writable stream.");
  let writer = writable.getWriter();
  sessionStreams.writer = writer;
  return {
    write(data: Uint8Array) {
      return withSerialTimeout(writer.write(data), "Serial write");
    },
    // Only used in drain mode (LcdCommRevA.setDrainWrites, hardware test): closing the writer resolves
    // once all buffered data has been transmitted (Web Serial spec); the port then hands out a new stream.
    async drain() {
      await withSerialTimeout(writer.close(), "Serial drain");
      const next = port.writable;
      if (!next) throw new Error("The serial port has no writable stream after draining.");
      writer = next.getWriter();
      sessionStreams.writer = writer;
    },
  };
}

/**
 * Open a USB display and build its driver.
 * @param port the display
 * @param panel what is known of it
 * @returns the driver
 * @throws UsbOpenError when it cannot be opened, FatalSerialError when that did not finish in time
 */
async function openUsbDriver(port: UsbPort, panel: Exclude<UsbPanel, HidPanel>): Promise<PanelDriver> {
  let link: UsbBulkLink;
  try {
    link = await withSerialTimeout(UsbBulkLink.open(port.device), "Opening the USB display");
  } catch (error) {
    throw error instanceof FatalSerialError ? error : new UsbOpenError(error);
  }
  state.serialPort = port;
  return createUsbDriver(panel, link);
}

/**
 * Open a HID display and build its driver.
 * @param port the display
 * @param panel what is known of it
 * @returns the driver
 * @throws PortOpenError when it cannot be opened, FatalSerialError when that did not finish in time
 */
async function openHidDriver(port: HidPort, panel: HidPanel): Promise<PanelDriver> {
  // Before the open, so that a disconnect during it closes the port.
  state.serialPort = port;
  try {
    return createHidDriver(
      panel,
      await withSerialTimeout(port.open(), "Opening the HID display"),
      handshakeGate,
    );
  } catch (error) {
    throw error instanceof FatalSerialError ? error : new PortOpenError(error);
  }
}

/**
 * Open a serial port, take its writer, read what the display sends and build the driver.
 * @param port the port
 * @param panel what is known of the display
 * @returns the driver
 * @throws PortOpenError when the port cannot be opened, FatalSerialError when that did not finish in time
 */
async function openSerialDriver(port: SerialPort, panel: SerialPanel): Promise<PanelDriver> {
  try {
    await openOrReopenPort(port);
  } catch (error) {
    throw error instanceof FatalSerialError ? error : new PortOpenError(error);
  }
  state.serialPort = port;

  const serialWriter = createSerialWriter(port);
  // Drain the readable side: reads any bytes the device sends and discards
  // them so the stream's internal buffer cannot grow unbounded. Only the
  // answer to the size request (initSize) is listened to; the Web Serial spec
  // warns that an unread stream stalls the port's flow.
  const readable = port.readable;
  if (readable) {
    const reader = readable.getReader();
    sessionStreams.reader = reader;
    const answer: { listener: ((data: Uint8Array) => void) | null } = { listener: null };
    // A simulated display never answers: it is not asked.
    if (!simulatedDisplayOf(port)) {
      serialWriter.listen = (onData) => {
        answer.listener = onData;
        return () => {
          answer.listener = null;
        };
      };
    }
    void (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.length === 0) continue;
          if (answer.listener) {
            answer.listener(value);
          } else {
            logger.debug(`Discarded unexpected data from the display: ${value.length} bytes.`);
          }
        }
      } catch {
        // Stream errored/aborted — the port is being torn down.
      }
    })();
  }

  // D26: every write is its own USB transfer (the panel firmware garbles bitmaps when Chromium merges
  // writes). Verified on a panel with cdp-hwtest.mjs; no extra wait after a transfer is needed.
  return createSerialDriver(panel, serialWriter);
}

/**
 * Open a display and build its driver.
 * @param port the display
 * @returns the driver
 * @throws UnsupportedDisplayError when the identity does not fit the kind of the port
 */
async function openDriver(port: DisplayPort): Promise<PanelDriver> {
  const panel = panelOf(port);
  if (port instanceof HidPort) {
    if (isHidPanel(panel)) return openHidDriver(port, panel);
  } else if (port instanceof UsbPort) {
    if (isUsbPanel(panel) && !isHidPanel(panel)) return openUsbDriver(port, panel);
  } else if (!isUsbPanel(panel)) {
    return openSerialDriver(port, panel);
  }
  throw new UnsupportedDisplayError();
}

/** Open a session on `port`: open the port or the USB device, create the
 *  driver and the send loop. Publishes everything on `state` and returns the
 *  new driver.
 *  @param port the display to open
 *  @param onConnectionLoss called when the send loop dies of a fatal error (USB unplug, port closed)
 *  @returns the driver bound to the new session
 *  @throws PortOpenError or UsbOpenError when the display cannot be opened, FatalSerialError when that did not finish in time */
export async function openSession(
  port: DisplayPort,
  onConnectionLoss: (reason: string) => void,
): Promise<PanelDriver> {
  connectionFacts.step("open");
  const lcd = await openDriver(port);
  connectionFacts.step("greeting");
  // The size of the display comes from the panel (D49), not from a constant; what it can do is known after that, too.
  const size = await lcd.initSize();
  connectionFacts.sized(lcd.getPortraitSize(), lcd.capabilities);
  for (const note of lcd.notes) outage.once("warn", `Display: ${note}.`, connectionFacts.label());
  setCapabilities(lcd.capabilities);
  setDisplaySize(size);
  // The Resolution under the preview follows the size (another display, not only another orientation).
  updateMeta();
  state.lcd = lcd;

  // Own the diff+send pipeline: the SendLoop serializes transfers and drops
  // stale frames under load. Fatal errors (USB unplug, port closed) stop the
  // loop and trigger the automatic reconnect flow.
  state.sendLoop = new SendLoop(transferFrame, {
    onFatalError: (error) => {
      logger.error(`Send loop stopped: ${error.message}`);
      onConnectionLoss(`Send loop: ${error.message}`);
    },
    ...idleResend(lcd),
    onRetry: (error, retry) => {
      connectionFacts.retried();
      if (retry === 1) logger.warn(`Sending to the display failed, trying again: ${error.message}`);
    },
  });
  return lcd;
}

/** Close the serial session: stop the send loop, release reader and writer
 *  (otherwise port.close() throws "port is locked"), detach the disconnect
 *  listener and close the port. Every step is best effort; failures go to
 *  `onError`.
 *  @param onError sink for close failures */
export async function closeSession(onError: (what: string, error: unknown) => void): Promise<void> {
  if (state.sendLoop) {
    state.sendLoop.stop();
    state.sendLoop = null;
  }
  if (sessionStreams.reader) {
    try {
      await sessionStreams.reader.cancel();
    } catch (error) {
      onError("Closing reader", error);
    }
    sessionStreams.reader = null;
  }
  if (sessionStreams.writer) {
    try {
      await withSerialTimeout(sessionStreams.writer.close(), "Closing the writer");
    } catch (error) {
      onError("Closing writer", error);
      // A stalled write keeps close() pending forever. Abort marks the stream as failed; it is not awaited,
      // because by the Streams spec it, too, waits for the write in flight. Closing the port ends that write.
      sessionStreams.writer.abort().catch(() => undefined);
      // Without this the stream stays locked, and Chromium refuses to close the port now and on every later try (D94).
      sessionStreams.writer.releaseLock();
    }
    sessionStreams.writer = null;
  }
  if (state.serialPort) {
    // Remove the USB-disconnect listener before closing, so the close does
    // not itself trigger the reconnect path.
    detachDisconnectListener(state.serialPort);
    try {
      await withSerialTimeout(state.serialPort.close(), "Closing the port");
    } catch (error) {
      // the device may already be gone
      onError("Closing port", error);
    }
    state.serialPort = null;
  }
  state.lcd = null;
}
