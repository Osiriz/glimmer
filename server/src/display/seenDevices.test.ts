import { describe, expect, it } from "vitest";
import { FakeUsbDevice } from "../../../src/testContracts/fakeUsbDevice";
import { seenDevices } from "./seenDevices";
import type { SerialPortEntry } from "./sysfsPorts";

/**
 * A serial device of sysfs.
 * @param tty the kernel name
 * @param vendorId the vendor, null without USB identity
 * @param productId the product
 * @param nodeExists whether the container has the node
 * @returns the entry
 */
function entry(
  tty: string,
  vendorId: number | null,
  productId: number | null,
  nodeExists = true,
): SerialPortEntry {
  return { tty, path: `/dev/${tty}`, vendorId, productId, serialNumber: "SECRET", nodeExists };
}

/**
 * A USB device with its own IDs.
 * @param vendorId the vendor
 * @param productId the product
 * @param deviceClass the class
 * @returns the device
 */
function usb(vendorId: number, productId: number, deviceClass?: number): FakeUsbDevice {
  const device = new FakeUsbDevice({ productId });
  Object.defineProperty(device, "vendorId", { value: vendorId });
  Object.defineProperty(device, "deviceClass", { value: deviceClass });
  return device;
}

describe("seenDevices", () => {
  it("says what is done with every serial device, without a serial number", () => {
    const seen = seenDevices(
      [
        entry("ttyACM0", 0x1a86, 0x5722),
        entry("ttyACM1", 0x1a86, 0x5722),
        entry("ttyACM2", 0x1a86, 0xfe0c, false),
        entry("ttyUSB0", 0x0403, 0x6001),
        entry("ttyUSB1", null, null),
      ],
      [],
      { path: "/dev/ttyACM0" },
    );
    expect(seen.map((device) => device.verdict)).toEqual(["used", "available", "noAccess", "ignored"]);
    expect(JSON.stringify(seen)).not.toContain("SECRET");
  });

  it("says noAccess only for a known display without a node", () => {
    const seen = seenDevices([entry("ttyUSB0", 0x0403, 0x6001, false)], [], undefined);
    expect(seen.map((device) => device.verdict)).toEqual(["ignored"]);
  });

  it("lists other USB devices by ID, without hubs and without the serial ones again", () => {
    const panel = usb(0x1cbe, 0x0088);
    const seen = seenDevices(
      [entry("ttyACM0", 0x1a86, 0x5722)],
      [
        usb(0x1a86, 0x5722),
        usb(0x1d6b, 0x0002),
        usb(0x05e3, 0x0610, 9),
        panel,
        usb(0x1cbe, 0x0005),
        usb(0x046d, 0xc52b),
        usb(0x454d, 0x4e41),
      ],
      { device: panel },
    );
    expect(seen.slice(1).map(({ way, verdict }) => [way, verdict])).toEqual([
      ["usb", "used"],
      ["usb", "unsupported"],
      ["usb", "ignored"],
      ["usb", "noAccess"],
    ]);
  });

  it("reads the product name where it can, and takes a failing read as none", () => {
    const named = usb(0x1d6b, 0x0103);
    Object.defineProperty(named, "productName", { value: "Aigo USB Device" });
    const throwing = usb(0x1d6b, 0x0103);
    Object.defineProperty(throwing, "productName", {
      get: () => {
        throw new Error("no access");
      },
    });
    const seen = seenDevices([], [named, throwing], undefined);
    expect(seen.map((device) => device.verdict)).toEqual(["available", "ignored"]);
  });
});

describe("seenDevices, the IDs and what is left out", () => {
  it("leaves out a serial device with only one of its IDs, and names the IDs of the others", () => {
    const seen = seenDevices(
      [entry("ttyUSB0", 0x0403, null), entry("ttyUSB1", null, 0x6001), entry("ttyUSB2", 0x0403, 0x6001)],
      [usb(0x046d, 0xc52b)],
      undefined,
    );
    expect(seen.map((device) => device.ids)).toEqual([
      { vendor: 0x0403, product: 0x6001 },
      { vendor: 0x046d, product: 0xc52b },
    ]);
  });

  it("takes only the root hubs of Linux for hubs, not every device with such a product ID", () => {
    const seen = seenDevices([], [usb(0x046d, 0x0002)], undefined);
    expect(seen.map((device) => device.ids)).toEqual([{ vendor: 0x046d, product: 0x0002 }]);
  });
});
