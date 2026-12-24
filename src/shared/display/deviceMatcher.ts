/**
 * Turing Smart Screen device matching.
 *
 * Identifies the 3.5" (rev A) panel via its CH340 USB identity. Matching
 * order mirrors LcdCommRevA.auto_detect_com_port() in the reference Python
 * project: the serial number "USB35INCHIPSV2" takes priority, with a
 * VID/PID fallback (0x1a86:0x5722).
 *
 * Note: the VID/PID pair is also used by rev B panels, which speak another
 * protocol; their serial number "2017-2-25" rules them out. Any other serial
 * number is let through with the VID/PID, because the one of the UsbPCMonitor
 * 5" and 7" (same protocol as rev A) is not documented. Extracted into its own
 * module so the matcher is unit-testable without a browser/Electron runtime.
 */

import { describeSimulatedDisplay, simulatedDisplayOf } from "./simulatedDisplay";

// Turing Smart Screen 3.5" (rev A): CH340 VID/PID.
export const TURING_VID = 0x1a86;
export const TURING_PID = 0x5722;
export const TURING_SERIAL_V2 = "USB35INCHIPSV2";

/** The serial number of the rev B panels (XuanFang 3.5" and "flagship"), `lcd_comm_rev_b.py`. */
export const REV_B_SERIAL = "2017-2-25";

/** What a port says about itself (`SerialPortInfo` of Web Serial): a port that is no USB device has no USB IDs. */
export interface PortInfoLike {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: string | number;
  /** USB serial number string (Chrome 121+); undefined when unavailable. */
  serialNumber?: string;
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

/** True when the port is a rev B panel: the USB IDs of rev A, but another protocol.
 *  @param p the serial port-like object
 *  @returns true for a rev B panel */
export function isRevBPort(p: PortLike): boolean {
  return p.getInfo().serialNumber === REV_B_SERIAL;
}

/** True when the port looks like a display with the rev A protocol (Turing 3.5", UsbPCMonitor).
 *  @param p the serial port-like object
 *  @returns true when the port matches by serial number or VID/PID and is no rev B panel */
export function isTuringPort(p: PortLike): boolean {
  const info = p.getInfo();
  if (info.serialNumber === TURING_SERIAL_V2) return true;
  if (isRevBPort(p)) return false;
  return info.usbVendorId === TURING_VID && info.usbProductId === TURING_PID;
}

/** Human-readable port description, including the serial number if present.
 *  @param p the serial port-like object
 *  @returns a short human-readable description of the port */
export function describePort(p: PortLike): string {
  const simulated = simulatedDisplayOf(p);
  if (simulated) return describeSimulatedDisplay(simulated);
  const info = p.getInfo();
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
