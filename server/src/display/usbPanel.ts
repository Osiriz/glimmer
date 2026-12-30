/**
 * The displays that are plain USB devices, through the `usb` package (it speaks WebUSB, like the browser of the app, and
 * needs no driver on Linux). The package is injected, so the native binding is loaded only by the process entry.
 *
 * A container gets no events of the USB bus, so the link looks itself whether the display is still there: without that a
 * picture that does not change would hide an unplug.
 */

import type { PortLike } from "../../../src/shared/display/deviceMatcher";
import { createHidDriver, createUsbDriver } from "../../../src/shared/display/panelDrivers";
import type { FatalSerialError } from "../../../src/shared/display/serialErrors";
import {
  isHidPanel,
  isUsbPanel,
  matchPanel,
  type HidPanel,
  type UsbPanel,
} from "../../../src/shared/display/panelModels";
import type { HidReportLayout } from "../../../src/shared/display/usb/usbHidLink";
import { CORSAIR_REPORT_BYTES } from "../../../src/shared/display/usb/corsairLcd";
import { TEXT_PANELS } from "../../../src/shared/display/usb/textPanels";
import { UsbBulkLink, type UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { UsbHidLink } from "../../../src/shared/display/usb/usbHidLink";
import type { HandshakeGate } from "../../../src/shared/display/handshakeGate";
import type { DisplayLink } from "../engine/connectionLifecycle";
import { DeviceMissingError, mapNodeSerialError } from "./serialErrorMap";

/** Lists the USB devices (`usb.getDevices()` in the process entry). */
export type UsbDeviceLister = () => Promise<readonly UsbDeviceLike[]>;

/** How often the link looks whether the display is still there. */
export const USB_PRESENCE_INTERVAL_MS = 3000;

/** A USB display as the model registry reads it. */
export interface UsbPortEntry extends PortLike {
  readonly device: UsbDeviceLike;
  readonly panel: UsbPanel;
}

/**
 * Read the serial number of a device.
 * @param device the device
 * @returns the number; null or undefined when it has none or the container may not read it
 */
function serialOf(device: UsbDeviceLike): string | null | undefined {
  try {
    return device.serialNumber;
  } catch {
    return null;
  }
}

/**
 * Read the product name of a device (AIGO's screen is only one where the name says so).
 * @param device the device
 * @returns the name, undefined when the container may not read it
 */
function productNameOf(device: UsbDeviceLike): string | undefined {
  try {
    return device.productName ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * The report IDs a display answers with, for the link that takes them apart. The Corsair caps are written with the
 * numbered report `02` and answer nothing; the text panels number their reports and answer some of their commands.
 * @param panel what is known of the display
 * @returns the layout
 */
function hidLayoutOf(panel: HidPanel): HidReportLayout {
  if (panel.protocol === "trofeo") return {};
  if (panel.protocol === "corsair") return { maxReportBytes: CORSAIR_REPORT_BYTES + 1 };
  const config = TEXT_PANELS[panel.protocol];
  return {
    ...(config.answerReportId === undefined ? {} : { answerReportId: config.answerReportId }),
    maxReportBytes: config.reportBytes + (config.answerReportId === undefined ? 0 : 1),
  };
}

/**
 * List the USB displays with their identity. A display with a serial port is on the USB bus too; it is left out here, its
 * port is found in sysfs.
 * @param list the devices of the package
 * @returns the displays; none when the host gives the container no USB
 */
export async function scanUsbDevices(list: UsbDeviceLister): Promise<UsbPortEntry[]> {
  const devices = await list().catch((): readonly UsbDeviceLike[] => []);
  return devices.flatMap((device) => {
    const { vendorId: usbVendorId, productId: usbProductId } = device;
    const productName = productNameOf(device);
    const getInfo = () => ({
      usbVendorId,
      usbProductId,
      ...(productName === undefined ? {} : { productName }),
    });
    const panel = matchPanel({ getInfo });
    return panel && isUsbPanel(panel) ? [{ device, panel, getInfo }] : [];
  });
}

/**
 * Open a USB display.
 * @param options the display and what is done when it is gone
 * @param options.device the device
 * @param options.panel what is known of the display
 * @param options.gate remembers failed handshakes of HID displays
 * @param options.list lists the devices, to see whether it is still there
 * @param options.onLost called once when the display was unplugged
 * @returns the open display
 * @throws FatalSerialError (or one of its kinds) when it cannot be opened
 */
export async function openUsbPanel(options: {
  readonly device: UsbDeviceLike;
  readonly panel: UsbPanel;
  readonly list: UsbDeviceLister;
  readonly gate: HandshakeGate;
  readonly onLost: (error: FatalSerialError) => void;
}): Promise<DisplayLink> {
  const { device, panel, list, gate, onLost } = options;
  let link: UsbBulkLink | UsbHidLink;
  let createDriver: DisplayLink["createDriver"];
  let cancel: DisplayLink["cancel"];
  try {
    if (isHidPanel(panel)) {
      const hid = await UsbHidLink.open(device, hidLayoutOf(panel));
      link = hid;
      createDriver = () => createHidDriver(panel, hid, gate);
      // Ends a handshake that waits for the panel.
      cancel = () => hid.close();
    } else {
      const bulk = await UsbBulkLink.open(device);
      link = bulk;
      createDriver = () => createUsbDriver(panel, bulk);
    }
  } catch (error) {
    throw mapNodeSerialError(error);
  }
  const serial = serialOf(device);
  const isSame = (other: UsbDeviceLike): boolean =>
    other.vendorId === device.vendorId && other.productId === device.productId && serialOf(other) === serial;
  let closed = false;
  const watch = setInterval(async () => {
    // A list that cannot be read says nothing about the display.
    const devices = await list().catch(() => [device]);
    if (closed || devices.some(isSame)) return;
    closed = true;
    clearInterval(watch);
    onLost(new DeviceMissingError(new Error("The USB display was unplugged.")));
  }, USB_PRESENCE_INTERVAL_MS);
  return {
    usb: true,
    createDriver,
    ...(cancel ? { cancel } : {}),
    close: async () => {
      closed = true;
      clearInterval(watch);
      // The device may be gone already.
      await link.close().catch(() => undefined);
    },
  };
}
