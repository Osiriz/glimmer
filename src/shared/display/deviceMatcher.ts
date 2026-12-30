/**
 * What a port says about itself, and the texts and keys made from it. Which display it is stands in `panelModels.ts`.
 */

import { describeSimulatedDisplay, simulatedDisplayOf } from "./simulatedDisplay";
import { BEADA_IDS } from "./usb/beadaPanel";
import { turingUsbModelOf } from "./usb/turingUsbModels";

/** What a port says about itself (`SerialPortInfo` of Web Serial): a port that is no USB device has no USB IDs. */
export interface PortInfoLike {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: string | number;
  /** USB serial number string (Chrome 121+); undefined when unavailable. */
  serialNumber?: string;
  /** The product name of a HID or USB device, where the platform tells it; undefined when unavailable. */
  productName?: string;
}

export interface PortLike {
  getInfo(): PortInfoLike;
}

/**
 * The USB IDs of a port as text.
 * @param info what the port says about itself
 * @param prefix what stands before each number
 * @returns vendor and product ID, four hexadecimal digits each (0000 for a missing one)
 */
function usbIds(info: PortInfoLike, prefix = ""): string {
  return [info.usbVendorId, info.usbProductId]
    .map((id) => `${prefix}${(id ?? 0).toString(16).padStart(4, "0")}`)
    .join(":");
}

/**
 * Stable identity of a port for matching across refreshes: prefer the USB
 * serial number (survives COM re-numbering and replug cycles), fall back to
 * VID:PID for devices without one.
 * @param p the serial port-like object
 * @returns a stable key string ("serial:…" or "usb:vvvv:pppp")
 */
export function portKey(p: PortLike): string {
  const info = p.getInfo();
  if (info.serialNumber) return `serial:${info.serialNumber}`;
  return `usb:${usbIds(info)}`;
}

/** Human-readable port description, including the serial number if present.
 *  @param p the serial port-like object
 *  @returns a short human-readable description of the port */
export function describePort(p: PortLike): string {
  const simulated = simulatedDisplayOf(p);
  if (simulated) return describeSimulatedDisplay(simulated);
  const info = p.getInfo();
  const usbModel = turingUsbModelOf(info.usbVendorId, info.usbProductId);
  // The product ID names the model; the serial number would say less. The same panels are sold by Turing/TURZX and
  // Lian Li (D137), so the maker is only named where it is certain.
  if (usbModel) {
    const maker = usbModel.maker === undefined ? "" : `${usbModel.maker} `;
    return `${maker}USB ${usbModel.inches}" (Win207, USB ${usbIds(info, "0x")})`;
  }
  if (info.usbVendorId === BEADA_IDS.usbVendorId) return `BeadaPanel (USB ${usbIds(info, "0x")})`;
  if (info.serialNumber) {
    return `${info.serialNumber} (USB ${usbIds(info, "0x")})`;
  }
  if (info.usbVendorId) {
    return `USB ${usbIds(info, "0x")}`;
  }
  // Bluetooth / other
  const service = info.bluetoothServiceClassId;
  return service ? `Bluetooth ${String(service).slice(0, 8)}…` : "Unknown";
}
