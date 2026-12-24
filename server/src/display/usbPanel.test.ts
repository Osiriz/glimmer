import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { FakeUsbDevice } from "../../../src/testContracts/fakeUsbDevice";
import { DeviceMissingError, NoPermissionError } from "./serialErrorMap";
import { openUsbPanel, scanUsbDevices, USB_PRESENCE_INTERVAL_MS } from "./usbPanel";

// The one display of a list of devices.
async function modelOf(device: UsbDeviceLike) {
  const [entry] = await scanUsbDevices(async () => [device]);
  return entry!.model;
}

describe("scanUsbDevices", () => {
  it("lists only the USB displays it knows", async () => {
    const display = new FakeUsbDevice();
    const others = [
      Object.assign(new FakeUsbDevice(), { vendorId: 0x1a86, productId: 0x5722 }),
      new FakeUsbDevice({ productId: 0x0005 }),
    ];
    const found = await scanUsbDevices(async () => [...others, display]);
    expect(found.map((entry) => entry.device)).toEqual([display]);
    expect(found[0]!.getInfo()).toEqual({ usbVendorId: 0x1cbe, usbProductId: 0x0088 });
  });

  it("finds nothing where the host gives the container no USB", async () => {
    expect(await scanUsbDevices(async () => Promise.reject(new Error("no usbfs")))).toEqual([]);
  });
});

describe("openUsbPanel", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports an unplugged display once, and not one that is still there or a list that failed", async () => {
    const device = new FakeUsbDevice();
    // Another display of the same model stays plugged in.
    const twin = Object.assign(new FakeUsbDevice(), { serialNumber: "OTHER" });
    const lists: (() => Promise<UsbDeviceLike[]>)[] = [
      async () => [twin, device],
      async () => Promise.reject(new Error("busy")),
      async () => [twin],
    ];
    const list = vi.fn(async () => (lists.shift() ?? (async () => []))());
    const onLost = vi.fn();
    const link = await openUsbPanel({ device, model: await modelOf(device), list, onLost });
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS * 2);
    expect(onLost).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS * 3);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onLost.mock.calls[0]![0]).toBeInstanceOf(DeviceMissingError);
    // Closing a device that is gone fails; that is nothing to report.
    device.close = async () => Promise.reject(new Error("gone"));
    await link.close();
  });

  it("does not report a loss after it was closed, even when it was looking right then", async () => {
    const device = new FakeUsbDevice();
    const waiting: ((devices: UsbDeviceLike[]) => void)[] = [];
    const list = () => new Promise<UsbDeviceLike[]>((resolve) => waiting.push(resolve));
    const onLost = vi.fn();
    const link = await openUsbPanel({ device, model: await modelOf(device), list, onLost });
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS);
    await link.close();
    expect(waiting).toHaveLength(1);
    waiting[0]!([]);
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS);
    expect(onLost).not.toHaveBeenCalled();
    expect(device.opened).toBe(false);
  });

  it("keeps a display whose serial number cannot be read", async () => {
    const device = new FakeUsbDevice();
    Object.defineProperty(device, "serialNumber", {
      get: () => {
        throw new Error("no access");
      },
    });
    const onLost = vi.fn();
    const list = async (): Promise<UsbDeviceLike[]> => [device];
    const link = await openUsbPanel({ device, model: await modelOf(device), list, onLost });
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS);
    expect(onLost).not.toHaveBeenCalled();
    await link.close();
  });

  it("says when the container may not open the display", async () => {
    const device = new FakeUsbDevice();
    device.open = async () => Promise.reject(new Error("Permission denied (os error 13)"));
    const opening = openUsbPanel({
      device,
      model: await modelOf(device),
      list: async () => [device],
      onLost: () => undefined,
    });
    await expect(opening).rejects.toBeInstanceOf(NoPermissionError);
  });
});
