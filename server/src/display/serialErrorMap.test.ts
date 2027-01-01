import { describe, expect, it } from "vitest";
import { FatalSerialError, classifySerialError } from "../../../src/shared/display/serialErrors";
import {
  DeviceMissingError,
  NoPermissionError,
  NotASerialPortError,
  PortLockedError,
  mapNodeSerialError,
} from "./serialErrorMap";

/**
 * An error the way node-serialport reports it.
 * @param message the message
 * @param code the errno code, when the binding sets one
 * @returns the error
 */
function nodeError(message: string, code?: string): Error {
  return Object.assign(new Error(message), code === undefined ? {} : { code });
}

describe("mapNodeSerialError", () => {
  // The messages recorded on a real host.
  it.each([
    [
      "a missing path",
      nodeError("Error: No such file or directory, cannot open /dev/ttyACM9"),
      DeviceMissingError,
    ],
    [
      "an unplugged panel",
      nodeError("Error: No such device or address, cannot open /dev/ttyACM0"),
      DeviceMissingError,
    ],
    [
      "a device of a group the container is not in",
      nodeError("Error: Permission denied, cannot open /dev/ttyACM0"),
      NoPermissionError,
    ],
    ["a locked port", nodeError("Error Resource temporarily unavailable Cannot lock port"), PortLockedError],
    [
      "a port in exclusive mode",
      nodeError("Error: Device or resource busy, cannot open /dev/ttyACM0"),
      PortLockedError,
    ],
    [
      "a path that is no tty",
      nodeError("Error: Inappropriate ioctl for device setting custom baud rate of 115200"),
      NotASerialPortError,
    ],
    // The words of the usb package on Linux.
    ["a USB display that is gone", nodeError("device not found (os error 2)"), DeviceMissingError],
    ["a USB display without access", nodeError("permission denied (os error 13)"), NoPermissionError],
    ["a USB display another program uses", nodeError("interface is busy (os error 16)"), PortLockedError],
    ["a USB display another program has opened", nodeError("device is busy (os error 16)"), PortLockedError],
  ])("recognizes %s by its message", (_name, error, kind) => {
    const mapped = mapNodeSerialError(error);
    expect(mapped).toBeInstanceOf(kind);
    expect(mapped.message).toContain(error.message);
  });

  it.each([
    ["ENOENT", DeviceMissingError],
    ["ENXIO", DeviceMissingError],
    ["ENODEV", DeviceMissingError],
    ["EAGAIN", PortLockedError],
    ["EBUSY", PortLockedError],
    ["ENOTTY", NotASerialPortError],
    ["EACCES", NoPermissionError],
    ["EPERM", NoPermissionError],
  ])("recognizes the code %s", (code, kind) => {
    expect(mapNodeSerialError(nodeError("something", code))).toBeInstanceOf(kind);
  });

  it("makes an unplug during a write fatal, so the send loop stops and the lifecycle reconnects", () => {
    const mapped = mapNodeSerialError(nodeError("EIO: i/o error, write", "EIO"));
    expect(mapped).toBeInstanceOf(FatalSerialError);
    expect(mapped).not.toBeInstanceOf(DeviceMissingError);
    expect(mapped).not.toBeInstanceOf(PortLockedError);
    expect(mapped).not.toBeInstanceOf(NotASerialPortError);
    expect(classifySerialError(mapped)).toBe(mapped);
  });

  it("makes every other failure fatal, a string too", () => {
    expect(mapNodeSerialError("write timed out")).toBeInstanceOf(FatalSerialError);
    expect(mapNodeSerialError({ code: 42 })).toBeInstanceOf(FatalSerialError);
    expect(mapNodeSerialError(null)).toBeInstanceOf(FatalSerialError);
    expect(mapNodeSerialError(undefined)).toBeInstanceOf(FatalSerialError);
    for (const error of ["write timed out", { code: 42 }, null, undefined]) {
      const mapped = mapNodeSerialError(error);
      expect(mapped).not.toBeInstanceOf(DeviceMissingError);
      expect(mapped).not.toBeInstanceOf(PortLockedError);
      expect(mapped).not.toBeInstanceOf(NotASerialPortError);
    }
  });

  it("passes an error that is already classified on unchanged", () => {
    const missing = new DeviceMissingError(new Error("gone"));
    expect(mapNodeSerialError(missing)).toBe(missing);
  });

  it("names each kind for the log", () => {
    const names = [
      mapNodeSerialError(nodeError("x", "ENOENT")).name,
      mapNodeSerialError(nodeError("x", "EAGAIN")).name,
      mapNodeSerialError(nodeError("x", "ENOTTY")).name,
      mapNodeSerialError(nodeError("x", "EACCES")).name,
    ];
    expect(new Set(names).size).toBe(4);
    expect(names).not.toContain("");
  });
});
