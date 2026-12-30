/**
 * The displays the window can reach: serial ports (Web Serial), USB devices (WebUSB) and HID devices (WebHID). All look the same to
 * connection.ts: something with an identity that can be opened by serialSession.ts, be lost and be closed.
 */

import { pickReappearedPort } from "../shared/display/connectionLogic";
import type { PortInfoLike } from "../shared/display/deviceMatcher";
import {
  HID_PANEL_IDS,
  isAwakeRevC,
  isUnsupportedPanel,
  isUsbPanel,
  matchPanel,
  SERIAL_PANEL_IDS,
  supportedPanels,
  withKnownSize,
  type HidPanel,
  type PanelMatch,
} from "../shared/display/panelModels";
import { namesAigo } from "../shared/display/usb/textPanels";
import { CORSAIR_REPORT_ID } from "../shared/display/usb/corsairLcd";
import { simulatedDisplayOf } from "../shared/display/simulatedDisplay";
import type { FoundDisplay } from "../shared/diagnostics/connectionFacts";
import type { SeenDevice } from "../shared/diagnostics/displayFacts";
import { wakePanel } from "../shared/display/panelWakeUp";
import { FatalSerialError, UnsupportedDisplayError } from "../shared/display/serialErrors";
import type { UsbDeviceLike } from "../shared/display/usb/usbBulkLink";
import { WebHidLink, type HidDeviceLike } from "../shared/display/usb/webHidLink";
import { BAUDRATE } from "./constants";
import { logger } from "./elements";
import { state } from "./state";

/** Longest wait for one write, drain or writer close. A chunk is a few KiB (about 0.2 s at 115200 baud), so a
 *  panel that takes this long has stopped taking data (flow control held, firmware hung) while USB stays up. */
export const SERIAL_WRITE_TIMEOUT_MS = 5000;

/** How long to wait for the panel to re-enumerate after a RESET (on top of the 5 s reboot pause). */
const REAPPEAR_TIMEOUT_MS = 10_000;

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

/** A collection of a HID device, as far as it is read. */
interface HidCollectionLike {
  readonly outputReports?: readonly { readonly reportId?: number }[];
  readonly children?: readonly HidCollectionLike[];
}

/** A `HIDDevice` as `navigator.hid` lists it. */
interface HidEntry extends HidDeviceLike {
  readonly collections?: readonly HidCollectionLike[];
  readonly productName?: string;
}

/** The part of `navigator.hid` that is used (TypeScript has no types for WebHID). */
interface HidApi {
  getDevices(): Promise<HidEntry[]>;
  addEventListener(event: "disconnect", listener: (event: { readonly device: HidEntry }) => void): void;
  removeEventListener(event: "disconnect", listener: (event: { readonly device: HidEntry }) => void): void;
}

/** @returns WebHID, null where the browser has none */
function hidApi(): HidApi | null {
  return "hid" in navigator ? (navigator.hid as HidApi) : null;
}

/** A HID display, with the few members of a `SerialPort` the connection needs. */
export class HidPort {
  readonly device: HidEntry;
  /** What is known of the display: which protocol it speaks. */
  readonly panel: HidPanel;
  private link: WebHidLink | null = null;
  /** How often it was closed: an open that was overtaken by a close gives the device back. */
  private closes = 0;
  private readonly watching = new Map<() => void, (event: { readonly device: HidEntry }) => void>();

  /**
   * @param device the device
   * @param panel what is known of the display
   */
  constructor(device: HidEntry, panel: HidPanel) {
    this.device = device;
    this.panel = panel;
  }

  /** @returns the identity, like a serial port tells it */
  getInfo(): PortInfoLike {
    const { vendorId, productId, productName } = this.device;
    return {
      usbVendorId: vendorId,
      usbProductId: productId,
      ...(productName === undefined ? {} : { productName }),
    };
  }

  /**
   * Open the device.
   * @returns the link, closed again by {@link close}
   * @throws whatever the browser throws, or an Error when it was closed meanwhile
   */
  async open(): Promise<WebHidLink> {
    const closes = this.closes;
    const link = await WebHidLink.open(this.device);
    if (closes !== this.closes) {
      await link.close();
      throw new Error("The display was closed while it was opened.");
    }
    this.link = link;
    return link;
  }

  /** @returns resolves once the device is closed; the link sends nothing after this call */
  close(): Promise<void> {
    this.closes++;
    const { link } = this;
    this.link = null;
    return link ? link.close() : this.device.close();
  }

  /**
   * Watch for the device being unplugged.
   * @param event always "disconnect"
   * @param listener called when this device is gone
   */
  addEventListener(event: "disconnect", listener: () => void): void {
    const forThis = ({ device }: { readonly device: HidEntry }) => {
      if (device === this.device) listener();
    };
    this.watching.set(listener, forThis);
    hidApi()?.addEventListener(event, forThis);
  }

  /**
   * End {@link addEventListener}.
   * @param event always "disconnect"
   * @param listener the listener
   */
  removeEventListener(event: "disconnect", listener: () => void): void {
    const forThis = this.watching.get(listener);
    this.watching.delete(listener);
    if (forThis) hidApi()?.removeEventListener(event, forThis);
  }
}

/** Anything the app can show a picture on. */
export type DisplayPort = SerialPort | UsbPort | HidPort;

const hidPorts = new WeakMap<HidEntry, HidPort>();

/**
 * Wrap a HID device.
 * @param device the device
 * @param panel what is known of the display
 * @returns its port, the same one on every call
 */
function hidPortOf(device: HidEntry, panel: HidPanel): HidPort {
  let port = hidPorts.get(device);
  if (!port) {
    port = new HidPort(device, panel);
    hidPorts.set(device, port);
  }
  return port;
}

/**
 * Whether a collection or one inside it takes output reports.
 * @param collection the collection
 * @returns true when something can be written to it
 */
function takesOutput(collection: HidCollectionLike): boolean {
  return Boolean(collection.outputReports?.length) || (collection.children ?? []).some(takesOutput);
}

/**
 * Whether a collection takes an output report with this ID.
 * @param collection the collection
 * @param reportId the report's ID
 * @returns true when so
 */
function takesReport(collection: HidCollectionLike, reportId: number): boolean {
  return (
    Boolean(collection.outputReports?.some((report) => report.reportId === reportId)) ||
    (collection.children ?? []).some((child) => takesReport(child, reportId))
  );
}

/**
 * Whether one device entry offers every report the display is written with. Windows lists one device per top-level
 * collection, and the Cooler Master has several output reports, one of which resets the display: `sendReport` takes the
 * report's ID, so both of them must be reachable through the same `HIDDevice`, in whatever collection of it. The Corsair
 * caps are written with output report `02` only, and other devices of the maker sit behind other report IDs. A display
 * whose reports only appear on two devices (two entries that are not one physical one) is left out instead of guessed.
 * @param protocol the display's protocol
 * @param collections the collections of one device entry
 * @returns whether this entry offers every report
 */
function offersReports(protocol: HidPanel["protocol"], collections: readonly HidCollectionLike[]): boolean {
  if (!collections.some(takesOutput)) return false;
  if (protocol === "coolerMaster") {
    return (
      collections.some((collection) => takesReport(collection, 0x1e)) &&
      collections.some((collection) => takesReport(collection, 0x1f))
    );
  }
  if (protocol === "corsair") {
    return collections.some((collection) => takesReport(collection, CORSAIR_REPORT_ID));
  }
  return true;
}

/**
 * The HID displays. One physical device can be listed several times, once per collection: the one that can be written to
 * counts, once for each pair of IDs. AIGO's vendor ID belongs to any Linux gadget, so only a product that names AIGO
 * counts.
 * @returns their ports
 */
async function hidDisplays(): Promise<HidPort[]> {
  const devices = (await hidApi()?.getDevices()) ?? [];
  return HID_PANEL_IDS.flatMap((ids): HidPort[] => {
    const device = devices.find(
      (candidate) =>
        candidate.vendorId === ids.usbVendorId &&
        candidate.productId === ids.usbProductId &&
        !(ids.protocol === "aigo" && !namesAigo(candidate.productName)) &&
        offersReports(ids.protocol, candidate.collections ?? []),
    );
    if (!device) return [];
    if (ids.protocol === "corsair") return [hidPortOf(device, { protocol: "corsair", model: ids.corsair })];
    // The Trofeo shares its IDs with other devices and AIGO's vendor ID belongs to any Linux gadget.
    const unsure = ids.protocol === "trofeo" || ids.protocol === "aigo";
    return [hidPortOf(device, { protocol: ids.protocol, ...(unsure ? { unsure: true as const } : {}) })];
  });
}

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
  return [...serial, ...devices.map(usbPortOf), ...(await hidDisplays())];
}

/**
 * How a display is reached and which USB IDs it has, for the problem report.
 * @param port the display
 * @returns both; no IDs for a simulated display or a port without them
 */
function reachOf(port: DisplayPort): Pick<FoundDisplay, "ids" | "way"> {
  if (simulatedDisplayOf(port)) return { ids: null, way: "simulated" };
  const { usbVendorId: vendor, usbProductId: product } = port.getInfo();
  return {
    ids: vendor === undefined || product === undefined ? null : { vendor, product },
    way: port instanceof HidPort ? "hid" : port instanceof UsbPort ? "usb" : "serial",
  };
}

/**
 * What the problem report says about a display that was found.
 * @param port the display
 * @returns the facts
 * @throws UnsupportedDisplayError when it is no supported display
 */
export function foundDisplayOf(port: DisplayPort): FoundDisplay {
  return { ...reachOf(port), protocol: panelOf(port).protocol };
}

/**
 * Every device the app may use and what it does with it, for the problem report; nothing is opened.
 * @returns the devices; serial ports without USB IDs are left out
 */
export async function seenDevices(): Promise<SeenDevice[]> {
  return (await allPorts()).flatMap((port): SeenDevice[] => {
    const reach = reachOf(port);
    if (reach.ids === null && reach.way !== "simulated") return [];
    if (port === state.serialPort) return [{ ...reach, verdict: "used" }];
    if (matchPanel(port)) return [{ ...reach, verdict: "available" }];
    return [{ ...reach, verdict: isUnsupportedPanel(port.getInfo()) ? "unsupported" : "ignored" }];
  });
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
  return withKnownSize(panel, state.wokenSize);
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
  if (isUsbPanel(panel) || !panel.asleep || port instanceof UsbPort || port instanceof HidPort) return port;
  logger.info("The display sleeps, waking it up.");
  state.wokenSize = panel.size ?? null;
  // The device that sleeps can stay visible while the panel is awake: one that is there already is the right one.
  const awake = await wakePanel<DisplayPort>({
    // With a time limit: a driver that never answers must not leave the app connecting forever.
    knock: async () => {
      await withSerialTimeout(port.open({ baudRate: BAUDRATE }), "Opening the port");
      await withSerialTimeout(port.close(), "Closing the port");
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

/** Wait until the panel's port is present again after a RESET (the USB device
 *  re-enumerates, the SerialPort object may change). Another display that is connected too is not taken for it.
 *  @param previousKey the portKey of the port used before the RESET
 *  @param protocol the protocol of that panel
 *  @param sleep the wait between the tries
 *  @returns the reappeared port
 *  @throws FatalSerialError when the panel does not reappear within the timeout */
export async function waitForReappearedPort(
  previousKey: string,
  protocol: PanelMatch["protocol"],
  sleep: (ms: number) => Promise<void>,
): Promise<DisplayPort> {
  const deadline = performance.now() + REAPPEAR_TIMEOUT_MS;
  for (;;) {
    const sameKind = (await grantedPanels()).filter((port) => panelOf(port).protocol === protocol);
    const port = pickReappearedPort(sameKind, previousKey);
    if (port) return port;
    if (performance.now() >= deadline) {
      throw new FatalSerialError(
        new Error(`Display did not reappear after the reset (${REAPPEAR_TIMEOUT_MS / 1000} s).`),
      );
    }
    await sleep(500);
  }
}
