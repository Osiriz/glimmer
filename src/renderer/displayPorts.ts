/**
 * The displays the window can reach: serial ports (Web Serial) and USB devices (WebUSB). Both look the same to
 * connection.ts: something with an identity that can be opened by serialSession.ts, be lost and be closed.
 */

import type { PortInfoLike } from "../shared/display/deviceMatcher";
import {
  isAwakeRevC,
  isUnsupportedPanel,
  matchPanel,
  SERIAL_PANEL_IDS,
  supportedPanels,
  withWokenSize,
  type PanelMatch,
} from "../shared/display/panelModels";
import { wakePanel } from "../shared/display/panelWakeUp";
import { FatalSerialError, UnsupportedDisplayError } from "../shared/display/serialErrors";
import type { UsbDeviceLike } from "../shared/display/usb/usbBulkLink";
import { BAUDRATE } from "./constants";
import { logger } from "./elements";
import { state } from "./state";

/** Longest wait for one write, drain or writer close. A chunk is a few KiB (about 0.2 s at 115200 baud), so a
 *  panel that takes this long has stopped taking data (flow control held, firmware hung) while USB stays up. */
export const SERIAL_WRITE_TIMEOUT_MS = 5000;

/**
 * Give up on a serial operation that does not finish in time. Without this a stalled panel would hang the send
 * loop (and every later close) forever, and no reconnect would ever start.
 * @param promise the operation
 * @param what what it was, for the error message
 * @returns the operation's result
 * @throws FatalSerialError when the operation takes longer than SERIAL_WRITE_TIMEOUT_MS
 */
export function withSerialTimeout<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new FatalSerialError(new Error(`${what} timed out after ${SERIAL_WRITE_TIMEOUT_MS} ms`))),
      SERIAL_WRITE_TIMEOUT_MS,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** The part of `navigator.usb` that is used (TypeScript has no types for WebUSB). */
interface UsbApi {
  getDevices(): Promise<UsbDeviceLike[]>;
  addEventListener(event: "disconnect", listener: (event: { readonly device: UsbDeviceLike }) => void): void;
  removeEventListener(
    event: "disconnect",
    listener: (event: { readonly device: UsbDeviceLike }) => void,
  ): void;
}

/** @returns WebUSB, null where the browser has none */
function usbApi(): UsbApi | null {
  return "usb" in navigator ? (navigator.usb as UsbApi) : null;
}

/** A USB display, with the few members of a `SerialPort` the connection needs. */
export class UsbPort {
  readonly device: UsbDeviceLike;
  /** What is registered at `navigator.usb` for each listener. */
  private readonly watching = new Map<() => void, (event: { readonly device: UsbDeviceLike }) => void>();

  /** @param device the device */
  constructor(device: UsbDeviceLike) {
    this.device = device;
  }

  /** @returns the identity, like a serial port tells it */
  getInfo(): PortInfoLike {
    const { vendorId, productId, serialNumber } = this.device;
    return { usbVendorId: vendorId, usbProductId: productId, ...(serialNumber ? { serialNumber } : {}) };
  }

  /** @returns resolves once the device is closed */
  close(): Promise<void> {
    return this.device.close();
  }

  /**
   * Watch for the device being unplugged (WebUSB reports that for all devices together).
   * @param event always "disconnect"
   * @param listener called when this device is gone
   */
  addEventListener(event: "disconnect", listener: () => void): void {
    const forThis = ({ device }: { readonly device: UsbDeviceLike }) => {
      if (device === this.device) listener();
    };
    this.watching.set(listener, forThis);
    usbApi()?.addEventListener(event, forThis);
  }

  /**
   * End {@link addEventListener}.
   * @param event always "disconnect"
   * @param listener the listener
   */
  removeEventListener(event: "disconnect", listener: () => void): void {
    const forThis = this.watching.get(listener);
    this.watching.delete(listener);
    if (forThis) usbApi()?.removeEventListener(event, forThis);
  }
}

/** Anything the app can show a picture on. */
export type DisplayPort = SerialPort | UsbPort;

/** The same object for the same device, so that a port can be found again. */
const usbPorts = new WeakMap<UsbDeviceLike, UsbPort>();

/**
 * Wrap a USB device.
 * @param device the device
 * @returns its port, the same one on every call
 */
function usbPortOf(device: UsbDeviceLike): UsbPort {
  let port = usbPorts.get(device);
  if (!port) {
    port = new UsbPort(device);
    usbPorts.set(device, port);
  }
  return port;
}

/** @returns every device the app may use, displays or not */
async function allPorts(): Promise<DisplayPort[]> {
  const serial = await navigator.serial.getPorts();
  const devices = (await usbApi()?.getDevices()) ?? [];
  return [...serial, ...devices.map(usbPortOf)];
}

/** @returns the connected displays the app supports, the sure matches first */
export async function grantedPanels(): Promise<DisplayPort[]> {
  return supportedPanels(await allPorts());
}

/**
 * Let the user pick a serial port; only from a click. A display that is connected and known but not supported is reported
 * instead, because the chooser would only be empty.
 * @returns the port
 * @throws UnsupportedDisplayError for a display that is not supported
 */
export async function requestPanel(): Promise<SerialPort> {
  if ((await allPorts()).some((port) => isUnsupportedPanel(port.getInfo())))
    throw new UnsupportedDisplayError();
  const port = await navigator.serial.requestPort({ filters: [...SERIAL_PANEL_IDS] });
  if (!matchPanel(port)) throw new UnsupportedDisplayError();
  return port;
}

/**
 * What is known of a display, with the model of the settings and the size it had while it slept.
 * @param port the display
 * @returns its protocol and, if known, its size
 * @throws UnsupportedDisplayError when it is no supported display
 */
export function panelOf(port: DisplayPort): PanelMatch {
  const panel = matchPanel(port, state.displayModel);
  if (!panel) throw new UnsupportedDisplayError();
  return withWokenSize(panel, state.wokenSize);
}

/**
 * Wake a display that sleeps; every other one is returned as it is.
 * @param port the display
 * @param sleep the wait between the tries
 * @returns the port of the display that is awake
 * @throws FatalSerialError when it does not wake up
 */
export async function awakePort(
  port: DisplayPort,
  sleep: (ms: number) => Promise<void>,
): Promise<DisplayPort> {
  const panel = panelOf(port);
  if (panel.protocol === "turingUsb" || !panel.asleep || port instanceof UsbPort) return port;
  logger.info("The display sleeps, waking it up.");
  state.wokenSize = panel.size ?? null;
  // Another device that looks like an awake panel is not the one that is being woken up.
  const before = new Set((await grantedPanels()).filter((other) => isAwakeRevC(panelOf(other))));
  const awake = await wakePanel<DisplayPort>({
    // With a time limit: a driver that never answers must not leave the app connecting forever.
    knock: async () => {
      await withSerialTimeout(port.open({ baudRate: BAUDRATE }), "Opening the port");
      await withSerialTimeout(port.close(), "Closing the port");
    },
    findAwake: async () => {
      const others = await grantedPanels();
      return others.find((other) => isAwakeRevC(panelOf(other)) && !before.has(other)) ?? null;
    },
    sleep,
  });
  if (!awake) throw new FatalSerialError(new Error("The display did not wake up."));
  return awake;
}
