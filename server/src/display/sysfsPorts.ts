/**
 * What sysfs says about the serial devices. sysfs is visible in the container,
 * so the server can check that the mapped port is the panel, find it under another name (`DISPLAY_PATH=auto`,
 * variant B) and see whether a reset made it leave the bus (a panel that stays was hung and ignored the reset).
 * `SerialPort.list()` is not used: it needs `udevadm`, which the image does not have.
 *
 * For a `ttyACM` device the USB attributes are one level above `device/` (the interface's parent), for a USB
 * serial adapter (`ttyUSB`) one more level up; the scan walks up until it finds `idVendor`. Paths are POSIX
 * strings on purpose: this only ever runs on Linux, the tests feed a fake reader.
 */

import type { PortLike } from "../../../src/shared/display/deviceMatcher";
import { matchPanel } from "../../../src/shared/display/panelModels";

/** The file access the scan needs (sync: sysfs answers from memory). */
export interface SysfsReader {
  /** The trimmed text of a file, or null when it cannot be read. */
  readText(file: string): string | null;
  /** The entries of a folder, or none when it cannot be read. */
  list(folder: string): readonly string[];
  /** Whether a path exists (a device node, a sysfs entry). */
  exists(file: string): boolean;
  /** The target of a symlink chain, or null when the path cannot be resolved. */
  realpath(file: string): string | null;
}

/** One serial device as sysfs shows it. */
export interface SerialPortEntry {
  /** The kernel name, e.g. `ttyACM0`. */
  readonly tty: string;
  /** The device node, e.g. `/dev/ttyACM0`. */
  readonly path: string;
  readonly vendorId: number | null;
  readonly productId: number | null;
  readonly serialNumber: string | null;
  /** Whether the node exists here (in the container only the mapped device has one, variant A). */
  readonly nodeExists: boolean;
}

const TTY_CLASS = "/sys/class/tty";
const SERIAL_TTY = /^tty(?:ACM|USB)\d+$/;
/** How far above `device/` the USB attributes may be (ttyACM: 1, ttyUSB: 2). */
const MAX_LEVELS_UP = 3;

/**
 * Parse a hexadecimal USB id.
 * @param text the content of `idVendor` / `idProduct`
 * @returns the id, or null when it is no hex number
 */
function parseHexId(text: string | null): number | null {
  if (text === null || !/^[0-9a-f]{1,4}$/i.test(text)) return null;
  return Number.parseInt(text, 16);
}

/**
 * Read the USB attributes of the device behind a tty.
 * @param sys the sysfs access
 * @param tty the kernel name
 * @returns the attributes; null ids when none were found
 */
function usbAttributes(
  sys: SysfsReader,
  tty: string,
): Pick<SerialPortEntry, "vendorId" | "productId" | "serialNumber"> {
  let folder = `${TTY_CLASS}/${tty}/device`;
  for (let level = 0; level < MAX_LEVELS_UP; level++) {
    folder = `${folder}/..`;
    const vendor = sys.readText(`${folder}/idVendor`);
    if (vendor !== null) {
      return {
        vendorId: parseHexId(vendor),
        productId: parseHexId(sys.readText(`${folder}/idProduct`)),
        serialNumber: sys.readText(`${folder}/serial`),
      };
    }
  }
  return { vendorId: null, productId: null, serialNumber: null };
}

/**
 * List the serial devices (`ttyACM*`, `ttyUSB*`) with their USB identity.
 * @param sys the sysfs access
 * @returns the devices, sorted by name
 */
export function scanSerialPorts(sys: SysfsReader): SerialPortEntry[] {
  return sys
    .list(TTY_CLASS)
    .filter((tty) => SERIAL_TTY.test(tty))
    .toSorted()
    .map((tty) => {
      const { vendorId, productId, serialNumber } = usbAttributes(sys, tty);
      return {
        tty,
        path: `/dev/${tty}`,
        vendorId,
        productId,
        serialNumber,
        nodeExists: sys.exists(`/dev/${tty}`),
      };
    });
}

/**
 * A device the way the model registry (`panelModels.ts`) reads it.
 * @param entry the device
 * @returns the port; without IDs when sysfs has no USB identity of it
 */
export function portOf(entry: SerialPortEntry): PortLike {
  const { vendorId, productId, serialNumber } = entry;
  if (vendorId === null || productId === null) return { getInfo: () => ({}) };
  return {
    getInfo: () => ({
      usbVendorId: vendorId,
      usbProductId: productId,
      ...(serialNumber === null ? {} : { serialNumber }),
    }),
  };
}

/**
 * Whether a device is a display the server supports.
 * @param entry the device
 * @returns true for a display
 */
export function isPanelEntry(entry: SerialPortEntry): boolean {
  return matchPanel(portOf(entry)) !== null;
}

/**
 * The kernel name of the tty a path stands for (through a `/dev/serial/by-id/…` link too).
 * @param sys the sysfs access
 * @param devicePath the configured path
 * @returns the kernel name, or null when the path is no serial tty
 */
export function ttyOfPath(sys: SysfsReader, devicePath: string): string | null {
  const target = sys.realpath(devicePath) ?? devicePath;
  const name = target.slice(target.lastIndexOf("/") + 1);
  return SERIAL_TTY.test(name) ? name : null;
}

/**
 * Whether the tty is on the bus right now (a panel leaves it for about 2 s after a reset).
 * @param sys the sysfs access
 * @param tty the kernel name
 * @returns true while sysfs lists it
 */
export function isTtyPresent(sys: SysfsReader, tty: string): boolean {
  return sys.exists(`${TTY_CLASS}/${tty}`);
}

/** What the identity check found for the configured path. */
export type IdentityFinding =
  /** sysfs does not know the path (no tty, or the panel is unplugged): nothing to say yet. */
  | { readonly kind: "unknown" }
  /** The path is this display. */
  | { readonly kind: "panel"; readonly entry: SerialPortEntry }
  /** The path is this other device; `panel` is where a display is, when one is visible. */
  | { readonly kind: "otherDevice"; readonly entry: SerialPortEntry; readonly panel: SerialPortEntry | null };

/**
 * Check that the configured path is a display.
 * @param sys the sysfs access
 * @param devicePath the configured path
 * @param entries the serial devices, when they are scanned already
 * @returns the finding
 */
export function checkIdentity(
  sys: SysfsReader,
  devicePath: string,
  entries: readonly SerialPortEntry[] = scanSerialPorts(sys),
): IdentityFinding {
  const tty = ttyOfPath(sys, devicePath);
  const entry = tty === null ? undefined : entries.find((candidate) => candidate.tty === tty);
  if (entry === undefined) return { kind: "unknown" };
  if (isPanelEntry(entry)) return { kind: "panel", entry };
  return { kind: "otherDevice", entry, panel: entries.find(isPanelEntry) ?? null };
}
