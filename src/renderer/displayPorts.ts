/**
 * The displays the window can reach: serial ports (Web Serial) and USB devices (WebUSB). Both look the same to
 * connection.ts: something with an identity that can be opened by serialSession.ts, be lost and be closed.
 */

import type { PortInfoLike } from "../shared/display/deviceMatcher";
import {
  isUnsupportedPanel,
  matchPanel,
  SERIAL_PANEL_IDS,
  supportedPanels,
  type PanelMatch,
} from "../shared/display/panelModels";
import { wakePanel } from "../shared/display/panelWakeUp";
import { FatalSerialError, UnsupportedDisplayError } from "../shared/display/serialErrors";
import type { UsbDeviceLike } from "../shared/display/usb/usbBulkLink";
import { BAUDRATE } from "./constants";
import { logger } from "./elements";
import { state } from "./state";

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
  if (panel.protocol === "revC" && !panel.size && state.wokenSize) return { ...panel, size: state.wokenSize };
  return panel;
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
  const awake = await wakePanel<DisplayPort>({
    knock: async () => {
      await port.open({ baudRate: BAUDRATE });
      await port.close();
    },
    findAwake: async () => {
      const others = await grantedPanels();
      return others.find((other) => isAwakeRevC(panelOf(other))) ?? null;
    },
    sleep,
  });
  if (!awake) throw new FatalSerialError(new Error("The display did not wake up."));
  return awake;
}

/**
 * Whether a display is a Rev C panel that is awake.
 * @param panel what is known of it
 * @returns true for such a panel
 */
function isAwakeRevC(panel: PanelMatch): boolean {
  return panel.protocol === "revC" && !panel.asleep;
}
