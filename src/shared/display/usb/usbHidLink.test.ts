import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FatalSerialError } from "../serialErrors";
import type { UsbDeviceLike } from "./usbBulkLink";
import { HID_PACKET_GAP_MS, HID_RELEASE_MS, HID_REPORT_BYTES, UsbHidLink } from "./usbHidLink";

type Endpoints = NonNullable<UsbDeviceLike["configuration"]>["interfaces"][number]["alternate"]["endpoints"];

const ENDPOINTS: Endpoints = [
  { endpointNumber: 2, direction: "out", packetSize: 512 },
  { endpointNumber: 3, direction: "in", packetSize: 8 },
];

/**
 * A HID display like the reported one: a vendor interface besides the HID interface.
 * @param endpoints the endpoints of the HID interface
 * @returns the device and what was done with it
 */
function fakeDevice(endpoints: Endpoints = ENDPOINTS) {
  const calls: string[] = [];
  const reads: { resolve: (bytes: number[] | null) => void; reject: () => void }[] = [];
  const configuration = {
    interfaces: [
      { interfaceNumber: 1, alternate: { interfaceClass: 255, endpoints: [] } },
      { interfaceNumber: 0, alternate: { interfaceClass: 3, endpoints } },
    ],
  };
  const device = {
    opened: false,
    vendorId: 0x0416,
    productId: 0x5302,
    configuration: configuration as UsbDeviceLike["configuration"],
    open: vi.fn(async () => undefined),
    close: vi.fn(async () => {
      for (const read of reads.splice(0)) read.reject();
    }),
    selectConfiguration: vi.fn(async () => {
      device.configuration = configuration;
    }),
    detachKernelDriver: vi.fn(async (number: number) => {
      calls.push(`detach ${number}`);
    }),
    claimInterface: vi.fn(async (number: number) => {
      calls.push(`claim ${number}`);
    }),
    clearHalt: vi.fn(async () => undefined),
    transferOut: vi.fn(async (_endpoint: number, data: Uint8Array) => ({
      status: "ok",
      bytesWritten: data.length,
    })),
    transferIn: vi.fn(
      (_endpoint: number, _length: number) =>
        new Promise<{ data?: DataView }>((resolve, reject) => {
          reads.push({
            resolve: (bytes) => resolve(bytes ? { data: new DataView(Uint8Array.from(bytes).buffer) } : {}),
            reject: () => reject(new Error("cancelled")),
          });
        }),
    ),
  };
  /**
   * Answer the waiting read with one packet.
   * @param bytes what it holds, null for a read without data
   */
  const packet = async (bytes: number[] | null) => {
    reads.shift()?.resolve(bytes);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { device, calls, reads, packet };
}

/**
 * Some bytes to send.
 * @param length how many
 * @returns the bytes, counting up
 */
const bytes = (length: number) => Array.from({ length }, (_, i) => i % 256);

describe("UsbHidLink", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("takes the HID interface from the driver before the claim and keeps one read waiting", async () => {
    const { device, calls, reads } = fakeDevice();
    const link = await UsbHidLink.open(device);
    expect(calls).toEqual(["detach 0", "claim 0"]);
    expect(device.transferIn).toHaveBeenCalledWith(3, 8);
    expect(reads).toHaveLength(1);
    expect(link.channel()).toBeNull();
  });

  it("goes on when there is no driver to detach, or no way to do it", async () => {
    const { device, calls } = fakeDevice();
    device.detachKernelDriver.mockRejectedValueOnce(new Error("no driver"));
    await UsbHidLink.open(device);
    const browserLike = fakeDevice().device;
    Reflect.deleteProperty(browserLike, "detachKernelDriver");
    await UsbHidLink.open(browserLike);
    expect(calls).toEqual(["claim 0"]);
  });

  it("selects a configuration when none is active", async () => {
    const { device } = fakeDevice();
    device.configuration = null;
    await UsbHidLink.open(device);
    expect(device.selectConfiguration).toHaveBeenCalledWith(1);
  });

  it("refuses a device without a HID interface or without both endpoints, and closes it", async () => {
    for (const endpoints of [[], [ENDPOINTS[0]!], [ENDPOINTS[1]!]]) {
      const { device } = fakeDevice(endpoints);
      device.close.mockRejectedValueOnce(new Error("gone"));
      // A refusal of its own, not a crash on what is missing.
      await expect(UsbHidLink.open(device)).rejects.not.toBeInstanceOf(TypeError);
      expect(device.close).toHaveBeenCalled();
    }
    const { device } = fakeDevice();
    device.configuration = { interfaces: [] };
    await expect(UsbHidLink.open(device)).rejects.not.toBeInstanceOf(TypeError);
    device.configuration = null;
    device.selectConfiguration.mockImplementationOnce(async () => undefined);
    device.opened = true;
    device.open.mockClear();
    await expect(UsbHidLink.open(device)).rejects.not.toBeInstanceOf(TypeError);
    // An open device is not opened again.
    expect(device.open).not.toHaveBeenCalled();
  });

  it("writes to the OUT endpoint and fails like the bulk link", async () => {
    const { device } = fakeDevice();
    const link = await UsbHidLink.open(device);
    await link.write(Uint8Array.of(1, 2));
    expect(device.transferOut).toHaveBeenCalledWith(2, Uint8Array.of(1, 2));
    device.transferOut.mockRejectedValueOnce(new Error("gone"));
    await expect(link.write(Uint8Array.of(1))).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("writes a numbered report with its ID in front", async () => {
    const { device } = fakeDevice();
    const link = await UsbHidLink.open(device, { answerReportId: 0x20, maxReportBytes: 1024 });
    await link.write(Uint8Array.of(1, 2), 0x1e);
    expect(device.transferOut).toHaveBeenCalledWith(2, Uint8Array.of(0x1e, 1, 2));
    await link.write(Uint8Array.of(1, 2));
    expect(device.transferOut).toHaveBeenLastCalledWith(2, Uint8Array.of(1, 2));
  });

  it("joins the packets of a report up to a short one", async () => {
    const { device, packet } = fakeDevice();
    const link = await UsbHidLink.open(device);
    const report = link.read(1000);
    for (let at = 0; at < 36; at += 8) await packet(bytes(36).slice(at, at + 8));
    expect(await report).toEqual(Uint8Array.from(bytes(36)));
  });

  it("ends a report that fills its packets when nothing follows", async () => {
    const { device, packet } = fakeDevice();
    const link = await UsbHidLink.open(device);
    const report = link.read(1000);
    await packet(bytes(8));
    await vi.advanceTimersByTimeAsync(HID_PACKET_GAP_MS);
    expect(await report).toEqual(Uint8Array.from(bytes(8)));
    // The read that was waiting then starts the next report.
    await packet([1, 2]);
    expect(await link.read(10)).toEqual(Uint8Array.of(1, 2));
  });

  it("takes the answer's report ID off, and an answer without it as it is", async () => {
    const { device, packet } = fakeDevice();
    const link = await UsbHidLink.open(device, { answerReportId: 0x20, maxReportBytes: 1024 });
    const read = link.read(1000);
    await packet([0x20, ...Array.from({ length: 1023 }, (_, i) => i % 256)]);
    // The ID is taken off; the rest of the report is what the driver sees.
    expect(await read).toEqual(Uint8Array.from(Array.from({ length: 1023 }, (_, i) => i % 256)));
    // An answer that does not start with the ID is handed on as it is.
    const unnumbered = link.read(1000);
    await packet(Array.from({ length: 1024 }, (_, i) => (i + 1) % 256));
    expect(await unnumbered).toEqual(Uint8Array.from(Array.from({ length: 1024 }, (_, i) => (i + 1) % 256)));
  });

  it("ends a report at its largest length, and ignores an empty packet", async () => {
    const { device, packet } = fakeDevice([ENDPOINTS[0]!, { endpointNumber: 3, direction: "in" }]);
    const link = await UsbHidLink.open(device);
    expect(device.transferIn).toHaveBeenCalledWith(3, HID_REPORT_BYTES);
    await packet([]);
    await packet(bytes(HID_REPORT_BYTES));
    expect(await link.read(10)).toEqual(Uint8Array.from(bytes(HID_REPORT_BYTES)));
  });

  it("gives nothing for a failed read and tries again with the next request", async () => {
    const { device, reads, packet } = fakeDevice();
    const link = await UsbHidLink.open(device);
    const failed = link.read(1000);
    reads.shift()?.reject();
    expect(await failed).toBeNull();
    const again = link.read(1000);
    expect(device.transferIn).toHaveBeenCalledTimes(2);
    // Without data the endpoint is stalled: no spinning.
    await packet(null);
    expect(await again).toBeNull();
    expect(device.transferIn).toHaveBeenCalledTimes(2);
  });

  it("hands on what came of a report when the next read fails", async () => {
    const { device, reads, packet } = fakeDevice();
    const link = await UsbHidLink.open(device);
    const report = link.read(1000);
    await packet(bytes(8));
    reads.shift()?.reject();
    expect(await report).toEqual(Uint8Array.from(bytes(8)));
  });

  it("stops reading on close", async () => {
    const { device } = fakeDevice();
    const link = await UsbHidLink.open(device);
    const waiting = link.read(1000);
    await link.close();
    expect(await waiting).toBeNull();
    const later = link.read(5);
    await vi.advanceTimersByTimeAsync(5);
    expect(await later).toBeNull();
    expect(device.transferIn).toHaveBeenCalledTimes(1);
  });
});

describe("UsbHidLink after close", () => {
  it("says so and sends nothing", async () => {
    const { device } = fakeDevice();
    const link = await UsbHidLink.open(device);
    expect(link.closed).toBe(false);
    await link.close();
    expect(link.closed).toBe(true);
    await expect(link.write(new Uint8Array(512))).rejects.toBeInstanceOf(FatalSerialError);
    expect(device.transferOut).not.toHaveBeenCalled();
  });
});

/**
 * A device whose interface can be released and whose driver can be attached again.
 * @returns the fake with both steps
 */
function givable() {
  const fake = fakeDevice();
  const device = Object.assign(fake.device, {
    releaseInterface: vi.fn(async (number: number) => {
      fake.calls.push(`release ${number}`);
      // Like the library: the waiting read ends with the release.
      for (const read of fake.reads.splice(0)) read.reject();
    }),
    attachKernelDriver: vi.fn(async (number: number) => {
      fake.calls.push(`attach ${number}`);
    }),
  });
  device.close.mockImplementation(async () => void fake.calls.push("close"));
  return { ...fake, device };
}

describe("UsbHidLink giving the display back", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("releases the interface and attaches the driver again, once", async () => {
    const { device, calls } = givable();
    const link = await UsbHidLink.open(device);
    const waiting = link.read(1000);
    await Promise.all([link.close(), link.close()]);
    expect(calls).toEqual(["detach 0", "claim 0", "release 0", "attach 0", "close"]);
    expect(await waiting).toBeNull();
    expect(device.close).toHaveBeenCalledTimes(1);
  });

  it("attaches no driver that it did not detach", async () => {
    const { device, calls } = givable();
    device.detachKernelDriver.mockRejectedValueOnce(new Error("no driver"));
    await (await UsbHidLink.open(device)).close();
    expect(calls).toEqual(["claim 0", "release 0", "close"]);
  });

  it("attaches no driver where the library cannot detach one", async () => {
    const { device, calls } = givable();
    Reflect.deleteProperty(device, "detachKernelDriver");
    await (await UsbHidLink.open(device)).close();
    expect(calls).toEqual(["claim 0", "release 0", "close"]);
  });

  it("attaches the driver again when the claim fails", async () => {
    const { device, calls } = givable();
    device.claimInterface.mockRejectedValueOnce(new Error("busy"));
    await expect(UsbHidLink.open(device)).rejects.toThrow("busy");
    expect(calls).toEqual(["detach 0", "attach 0", "close"]);
  });

  it("closes although the display is gone, also when a step never ends", async () => {
    const { device } = givable();
    device.releaseInterface.mockImplementationOnce(() => new Promise<void>(() => undefined));
    device.attachKernelDriver.mockRejectedValueOnce(new Error("gone"));
    const link = await UsbHidLink.open(device);
    const waiting = link.read(10_000);
    const closing = link.close();
    // Whoever waits for a report hears at once, although the read of the device has not ended.
    expect(await Promise.race([waiting, Promise.resolve("pending")])).toBeNull();
    await vi.advanceTimersByTimeAsync(HID_RELEASE_MS);
    await closing;
    expect(device.close).toHaveBeenCalledTimes(1);
  });
});
