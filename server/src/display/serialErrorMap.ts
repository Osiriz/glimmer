/**
 * Turns the errors of node-serialport into the error kinds of the shared send loop.
 * `classifySerialError` only knows the names of Web Serial; the Node binding reports a `code`
 * for some errors (`EIO` after an unplug) and only a message for others. The messages were recorded on a real
 * host:
 *
 * - opening a missing path: "No such file or directory, cannot open /dev/ttyACM9"
 * - opening while the panel is unplugged (the device node in the container stays): "No such device or address, cannot open …"
 * - opening a port another process holds: "Resource temporarily unavailable Cannot lock port"
 * - opening a port another container holds in exclusive mode (TIOCEXCL): "Device or resource busy, cannot open …"
 * - a path that is no tty: "Inappropriate ioctl for device setting custom baud rate of 115200"
 * - writing after an unplug: code `EIO`, "EIO: i/o error, write"
 *
 * "Device missing" and "port locked" are waits with a clear status, never an exit; every error ends the
 * session (fatal), and the connection lifecycle decides how to come back.
 */

import { FatalSerialError } from "../../../src/shared/display/serialErrors";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** The display is not there (unplugged, wrong path, not mapped into the container). */
export class DeviceMissingError extends FatalSerialError {
  /** @param cause the original error */
  constructor(cause: unknown) {
    super(cause);
    this.name = "DeviceMissingError";
  }
}

/** Another process holds the port (a second Glimmer; the Python original takes no lock). */
export class PortLockedError extends FatalSerialError {
  /** @param cause the original error */
  constructor(cause: unknown) {
    super(cause);
    this.name = "PortLockedError";
  }
}

/** The path is no serial device. */
export class NotASerialPortError extends FatalSerialError {
  /** @param cause the original error */
  constructor(cause: unknown) {
    super(cause);
    this.name = "NotASerialPortError";
  }
}

/** The container may not open the device: its group is not the one of the device on the host (`DEVICE_GID`). */
export class NoPermissionError extends FatalSerialError {
  /** @param cause the original error */
  constructor(cause: unknown) {
    super(cause);
    this.name = "NoPermissionError";
  }
}

const MISSING_CODES = new Set(["ENOENT", "ENXIO", "ENODEV"]);
// "device not found", "device is busy" and "interface is busy" are the words of the `usb` package.
const MISSING_MESSAGES = [
  "no such file or directory",
  "no such device or address",
  "no such device",
  "device not found",
];
// "Resource busy" (EBUSY): another program holds the device in exclusive mode (TIOCEXCL, exclusiveLock.ts).
const LOCKED_CODES = new Set(["EAGAIN", "EBUSY"]);
const LOCKED_MESSAGES = [
  "cannot lock port",
  "resource temporarily unavailable",
  "resource busy",
  "device is busy",
  "interface is busy",
];
const PERMISSION_CODES = new Set(["EACCES", "EPERM"]);
const PERMISSION_MESSAGES = ["permission denied", "operation not permitted"];
const NOT_A_TTY_MESSAGES = ["inappropriate ioctl for device"];

/**
 * Map an error of node-serialport (or of the adapter's own checks) to an error kind of the send loop.
 * @param error what the binding, a callback or a timeout produced
 * @returns a FatalSerialError, or one of its kinds above
 */
export function mapNodeSerialError(error: unknown): FatalSerialError {
  if (error instanceof FatalSerialError) return error;
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const message = errorMessage(error).toLowerCase();
  if (MISSING_CODES.has(code) || MISSING_MESSAGES.some((text) => message.includes(text))) {
    return new DeviceMissingError(error);
  }
  if (LOCKED_CODES.has(code) || LOCKED_MESSAGES.some((text) => message.includes(text))) {
    return new PortLockedError(error);
  }
  if (PERMISSION_CODES.has(code) || PERMISSION_MESSAGES.some((text) => message.includes(text))) {
    return new NoPermissionError(error);
  }
  if (code === "ENOTTY" || NOT_A_TTY_MESSAGES.some((text) => message.includes(text))) {
    return new NotASerialPortError(error);
  }
  return new FatalSerialError(error);
}
