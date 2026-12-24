import { describe, expect, it } from "vitest";
import { checkIdentity, portOf, isTtyPresent, isPanelEntry, scanSerialPorts, ttyOfPath } from "./sysfsPorts";
import type { SerialPortEntry, SysfsReader } from "./sysfsPorts";

/**
 * A fake sysfs with the layout of a real host: the panel as ttyACM0 (USB attributes one
 * level above `device/`) and a USB serial adapter as ttyUSB0 (two levels up).
 * @param options what differs from that host
 * @param options.files extra or replaced files
 * @param options.nodes the device nodes that exist here
 * @param options.links symlink targets
 * @returns the reader
 */
function fakeSysfs(
  options: {
    files?: Record<string, string | null>;
    nodes?: readonly string[];
    links?: Record<string, string>;
  } = {},
): SysfsReader {
  const files: Record<string, string | null> = {
    "/sys/class/tty/ttyACM0/device/../idVendor": "1a86",
    "/sys/class/tty/ttyACM0/device/../idProduct": "5722",
    "/sys/class/tty/ttyACM0/device/../serial": "USB35INCHIPSV2",
    "/sys/class/tty/ttyUSB0/device/../../idVendor": "0403",
    "/sys/class/tty/ttyUSB0/device/../../idProduct": "6001",
    ...options.files,
  };
  const nodes = new Set(options.nodes ?? ["/dev/ttyACM0"]);
  return {
    readText: (file) => files[file] ?? null,
    list: (folder) => (folder === "/sys/class/tty" ? ["tty0", "ttyUSB0", "ttyACM0", "ttyS0", "console"] : []),
    exists: (file) =>
      nodes.has(file) ||
      (file.startsWith("/sys/class/tty/") && files[`${file}/device/../idVendor`] !== undefined),
    realpath: (file) => options.links?.[file] ?? null,
  };
}

describe("scanSerialPorts", () => {
  it("lists the ACM and USB serial devices with their USB identity, walking up to the USB device", () => {
    expect(scanSerialPorts(fakeSysfs())).toEqual([
      {
        tty: "ttyACM0",
        path: "/dev/ttyACM0",
        vendorId: 0x1a86,
        productId: 0x5722,
        serialNumber: "USB35INCHIPSV2",
        nodeExists: true,
      },
      {
        tty: "ttyUSB0",
        path: "/dev/ttyUSB0",
        vendorId: 0x0403,
        productId: 0x6001,
        serialNumber: null,
        nodeExists: false,
      },
    ]);
  });

  it("leaves the identity empty when no USB attributes are found or they are no hex ids", () => {
    const sys = fakeSysfs({
      files: {
        "/sys/class/tty/ttyACM0/device/../idVendor": "zz",
        "/sys/class/tty/ttyACM0/device/../idProduct": null,
        "/sys/class/tty/ttyUSB0/device/../../idVendor": null,
      },
    });
    const [acm, usb] = scanSerialPorts(sys);
    expect(acm).toMatchObject({ vendorId: null, productId: null });
    expect(usb).toMatchObject({ vendorId: null, productId: null, serialNumber: null });
  });
});

/**
 * A sysfs whose only USB attributes of ttyACM0 are `idVendor` at the given depth.
 * @param levels how many `../` above `device/` the file is
 * @returns the reader
 */
function vendorAtLevel(levels: number): SysfsReader {
  return fakeSysfs({
    files: {
      "/sys/class/tty/ttyACM0/device/../idVendor": null,
      [`/sys/class/tty/ttyACM0/device/${"../".repeat(levels)}idVendor`]: "1a86",
    },
  });
}

/**
 * The vendor id the scan reads for ttyACM0 from the given `idVendor` text.
 * @param text the content of the file
 * @returns the id, or null
 */
function vendorWith(text: string): number | null {
  const sys = fakeSysfs({ files: { "/sys/class/tty/ttyACM0/device/../idVendor": text } });
  return scanSerialPorts(sys)[0]!.vendorId;
}

describe("scanSerialPorts boundaries", () => {
  it("takes every number of a tty name, and only whole names", () => {
    const sys: SysfsReader = {
      ...fakeSysfs(),
      list: () => ["ttyACM10", "ttyUSB12", "xttyACM1", "ttyACM1x", "ttyACM", "ttyS1"],
    };
    expect(scanSerialPorts(sys).map((entry) => entry.tty)).toEqual(["ttyACM10", "ttyUSB12"]);
  });

  it("looks three levels above device/ for the USB attributes and no further", () => {
    expect(scanSerialPorts(vendorAtLevel(3))[0]!.vendorId).toBe(0x1a86);
    expect(scanSerialPorts(vendorAtLevel(4))[0]!.vendorId).toBeNull();
  });

  it("accepts only a whole hex id of one to four digits", () => {
    expect(vendorWith("ABCD")).toBe(0xabcd);
    expect(vendorWith("a")).toBe(0xa);
    expect(vendorWith("12345")).toBeNull();
    expect(vendorWith("1a86zz")).toBeNull();
    expect(vendorWith("zz1a86")).toBeNull();
    expect(vendorWith("")).toBeNull();
  });
});

describe("portOf", () => {
  const entry = scanSerialPorts(fakeSysfs())[0]!;

  it("hands over the identity, without a serial number when there is none", () => {
    expect(portOf(entry).getInfo()).toEqual({
      usbVendorId: 0x1a86,
      usbProductId: 0x5722,
      serialNumber: "USB35INCHIPSV2",
    });
    expect(portOf({ ...entry, serialNumber: null }).getInfo()).toEqual({
      usbVendorId: 0x1a86,
      usbProductId: 0x5722,
    });
  });

  it("knows nothing of a device without USB IDs", () => {
    expect(portOf({ ...entry, vendorId: null }).getInfo()).toEqual({});
    expect(portOf({ ...entry, productId: null }).getInfo()).toEqual({});
  });
});

describe("isPanelEntry", () => {
  const panel: SerialPortEntry = {
    tty: "ttyACM0",
    path: "/dev/ttyACM0",
    vendorId: 0x1a86,
    productId: 0x5722,
    serialNumber: "USB35INCHIPSV2",
    nodeExists: true,
  };

  it("knows the panel by its serial number and by VID/PID without one", () => {
    expect(isPanelEntry(panel)).toBe(true);
    expect(isPanelEntry({ ...panel, serialNumber: null })).toBe(true);
  });

  it("knows the panel by its serial number alone, whatever the VID/PID say", () => {
    expect(isPanelEntry({ ...panel, vendorId: 0x0403, productId: 0x6001 })).toBe(true);
  });

  it("does not take another device or one without an identity for the panel", () => {
    expect(isPanelEntry({ ...panel, vendorId: 0x0403, productId: 0x6001, serialNumber: null })).toBe(false);
    expect(isPanelEntry({ ...panel, vendorId: null })).toBe(false);
    expect(isPanelEntry({ ...panel, productId: null })).toBe(false);
  });
});

describe("ttyOfPath", () => {
  it("names the tty of a device node and of a by-id link", () => {
    const by = "/dev/serial/by-id/usb-1a86_USB35INCHIPSV2-if00";
    const sys = fakeSysfs({ links: { [by]: "/dev/ttyACM0" } });
    expect(ttyOfPath(sys, "/dev/ttyACM0")).toBe("ttyACM0");
    expect(ttyOfPath(sys, by)).toBe("ttyACM0");
  });

  it("takes any number and only the last part of the path", () => {
    expect(ttyOfPath(fakeSysfs(), "/dev/ttyACM10")).toBe("ttyACM10");
    expect(ttyOfPath(fakeSysfs(), "/dev/ttyUSB7")).toBe("ttyUSB7");
    expect(ttyOfPath(fakeSysfs(), "/dev/xttyACM1")).toBeNull();
  });

  it("returns null for a path that is no serial tty", () => {
    expect(ttyOfPath(fakeSysfs(), "/dev/null")).toBeNull();
    expect(ttyOfPath(fakeSysfs(), "ttyACM0x")).toBeNull();
  });
});

describe("isTtyPresent", () => {
  it("sees whether the tty is on the bus", () => {
    expect(isTtyPresent(fakeSysfs(), "ttyACM0")).toBe(true);
    expect(isTtyPresent(fakeSysfs(), "ttyACM1")).toBe(false);
  });
});

describe("checkIdentity", () => {
  it("confirms the panel", () => {
    expect(checkIdentity(fakeSysfs(), "/dev/ttyACM0")).toMatchObject({
      kind: "panel",
      entry: { path: "/dev/ttyACM0" },
    });
  });

  it("says nothing about a path sysfs does not know (unplugged, or no tty)", () => {
    expect(checkIdentity(fakeSysfs(), "/dev/ttyACM3")).toEqual({ kind: "unknown" });
    expect(checkIdentity(fakeSysfs(), "/dev/null")).toEqual({ kind: "unknown" });
  });

  it("warns about another device and names where the panel is", () => {
    const finding = checkIdentity(fakeSysfs(), "/dev/ttyUSB0");
    expect(finding).toMatchObject({ kind: "otherDevice", panel: { tty: "ttyACM0" } });
  });

  it("warns about another device when the panel is not visible at all", () => {
    const sys = fakeSysfs({
      files: {
        "/sys/class/tty/ttyACM0/device/../idVendor": "0403",
        "/sys/class/tty/ttyACM0/device/../serial": null,
      },
    });
    expect(checkIdentity(sys, "/dev/ttyUSB0")).toMatchObject({ kind: "otherDevice", panel: null });
  });
});
