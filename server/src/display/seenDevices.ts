/**
 * What the problem report says about the devices the server has looked at: the serial devices of sysfs and, with
 * `DISPLAY_PATH=auto`, the USB devices. Only IDs and what is done with the device; nothing is opened.
 */

import type { SeenDevice } from "../../../src/shared/diagnostics/displayFacts";
import {
  isHidPanel,
  isUnsupportedPanel,
  isUsbPanel,
  matchPanel,
} from "../../../src/shared/display/panelModels";
import type { UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { portOf, type SerialPortEntry } from "./sysfsPorts";

/** The device class of a USB hub. */
const HUB_CLASS = 9;
/** The vendor of the root hubs of Linux, and the product IDs they use. */
const ROOT_HUB_VENDOR = 0x1d6b;
const ROOT_HUB_PRODUCTS: ReadonlySet<number> = new Set([1, 2, 3]);

/** The device that is used: the path of a serial port or a USB device. */
export type UsedDevice = { readonly path: string } | { readonly device: UsbDeviceLike };

/**
 * What is done with a device that is not used.
 * @param info the identity of the device
 * @returns the verdict
 */
function verdictOf(info: ReturnType<typeof portOf>): "available" | "unsupported" | "ignored" {
  if (matchPanel(info)) return "available";
  return isUnsupportedPanel(info.getInfo()) ? "unsupported" : "ignored";
}

/**
 * Say what is done with every device.
 * @param serial the serial devices of sysfs
 * @param usb the USB devices
 * @param used the device the server takes, undefined when it takes none
 * @returns the devices; serial ports without USB IDs and hubs are left out
 */
export function seenDevices(
  serial: readonly SerialPortEntry[],
  usb: readonly UsbDeviceLike[],
  used: UsedDevice | undefined,
): SeenDevice[] {
  const ttys = new Set<string>();
  const fromSysfs = serial.flatMap((entry): SeenDevice[] => {
    const { vendorId: vendor, productId: product, path } = entry;
    if (vendor === null || product === null) return [];
    ttys.add(`${vendor}:${product}`);
    let verdict: SeenDevice["verdict"] = verdictOf(portOf(entry));
    // Only a display without a node is missing something; another adapter without one is simply not used.
    if (verdict === "available" && !entry.nodeExists) verdict = "noAccess";
    if (used && "path" in used && used.path === path) verdict = "used";
    return [{ ids: { vendor, product }, way: "serial", verdict }];
  });
  const fromUsb = usb.flatMap((device): SeenDevice[] => {
    const { vendorId: vendor, productId: product, deviceClass } = device;
    // A serial device is on the bus too; it is listed once.
    if (ttys.has(`${vendor}:${product}`)) return [];
    if (deviceClass === HUB_CLASS || (vendor === ROOT_HUB_VENDOR && ROOT_HUB_PRODUCTS.has(product)))
      return [];
    // AIGO's screen is only one where the product name says so; an unreadable name counts as none.
    let productName: string | undefined;
    try {
      productName = device.productName ?? undefined;
    } catch {
      productName = undefined;
    }
    const info = {
      getInfo: () => ({
        usbVendorId: vendor,
        usbProductId: product,
        ...(productName === undefined ? {} : { productName }),
      }),
    };
    const panel = matchPanel(info);
    let verdict: SeenDevice["verdict"] = verdictOf(info);
    // A serial display without a serial port cannot be opened.
    if (panel && !isUsbPanel(panel)) verdict = "noAccess";
    if (used && "device" in used && used.device === device) verdict = "used";
    return [{ ids: { vendor, product }, way: panel && isHidPanel(panel) ? "hid" : "usb", verdict }];
  });
  return [...fromSysfs, ...fromUsb];
}
