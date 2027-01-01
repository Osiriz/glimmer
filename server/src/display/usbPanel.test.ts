import { HandshakeGate } from "../../../src/shared/display/handshakeGate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { FakeTextPanel } from "../../../src/testContracts/fakeTextPanel";
import { FakeUsbDevice } from "../../../src/testContracts/fakeUsbDevice";
import type { HidPanel } from "../../../src/shared/display/panelModels";
import { CORSAIR_REPORT_BYTES } from "../../../src/shared/display/usb/corsairLcd";
import { UsbHidLink } from "../../../src/shared/display/usb/usbHidLink";
import { DeviceMissingError, NoPermissionError } from "./serialErrorMap";
import { openUsbPanel, scanUsbDevices, USB_PRESENCE_INTERVAL_MS } from "./usbPanel";

// The one display of a list of devices.
async function panelOf(device: UsbDeviceLike) {
  const [entry] = await scanUsbDevices(async () => [device]);
  return entry!.panel;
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

  it("leaves every Corsair device that is no LCD cap alone", async () => {
    const others = [
      Object.assign(new FakeUsbDevice(), { vendorId: 0x1b1c, productId: 0x0c37 }),
      Object.assign(new FakeUsbDevice(), { vendorId: 0x1b1c, productId: 0x0c40 }),
      Object.assign(new FakeUsbDevice(), { vendorId: 0x1b1c, productId: 0x0c53 }),
      Object.assign(new FakeUsbDevice(), { vendorId: 0x1b1c, productId: 0x0c5b }),
      Object.assign(new FakeUsbDevice(), { vendorId: 0x1b1c, productId: 0x1b3e }),
    ];
    const found = await scanUsbDevices(async () => others);
    expect(found).toEqual([]);
    for (const device of others) expect(device.opened).toBe(false);
  });

  it("leaves a display alone whose product name cannot be read", async () => {
    const panel = new FakeTextPanel("aigo");
    const device = panel.usb() as unknown as { productName: unknown } & UsbDeviceLike;
    Object.defineProperty(device, "productName", {
      get: () => {
        throw new Error("no access");
      },
    });
    const found = await scanUsbDevices(async () => [device]);
    // Without the name the display of the generic ID is not ours.
    expect(found).toEqual([]);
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
    // Another display of the same model stays plugged in, and other devices with the same serial number.
    const others = [
      Object.assign(new FakeUsbDevice(), { serialNumber: "OTHER" }),
      new FakeUsbDevice({ productId: 0x0005 }),
      Object.assign(new FakeUsbDevice(), { vendorId: 0x1a86 }),
    ];
    const lists: (() => Promise<UsbDeviceLike[]>)[] = [
      async () => [...others, device],
      async () => Promise.reject(new Error("busy")),
      async () => others,
    ];
    const list = vi.fn(async () => (lists.shift() ?? (async () => []))());
    const onLost = vi.fn();
    const link = await openUsbPanel({
      gate: new HandshakeGate(),
      device,
      panel: await panelOf(device),
      list,
      onLost,
    });
    expect(link.usb).toBe(true);
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS * 2);
    expect(onLost).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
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
    const link = await openUsbPanel({
      gate: new HandshakeGate(),
      device,
      panel: await panelOf(device),
      list,
      onLost,
    });
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS);
    await link.close();
    expect(vi.getTimerCount()).toBe(0);
    expect(waiting).toHaveLength(1);
    waiting[0]!([]);
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS);
    expect(onLost).not.toHaveBeenCalled();
    expect(device.opened).toBe(false);
  });

  it("reports a loss once although two slow looks find it", async () => {
    const device = new FakeUsbDevice();
    const waiting: ((devices: UsbDeviceLike[]) => void)[] = [];
    const list = () => new Promise<UsbDeviceLike[]>((resolve) => waiting.push(resolve));
    const onLost = vi.fn();
    await openUsbPanel({ gate: new HandshakeGate(), device, panel: await panelOf(device), list, onLost });
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS * 2);
    expect(waiting).toHaveLength(2);
    for (const answer of waiting) answer([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(onLost).toHaveBeenCalledTimes(1);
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
    const link = await openUsbPanel({
      gate: new HandshakeGate(),
      device,
      panel: await panelOf(device),
      list,
      onLost,
    });
    await vi.advanceTimersByTimeAsync(USB_PRESENCE_INTERVAL_MS);
    expect(onLost).not.toHaveBeenCalled();
    await link.close();
  });

  it("says when the container may not open the display", async () => {
    const device = new FakeUsbDevice();
    device.open = async () => Promise.reject(new Error("Permission denied (os error 13)"));
    const opening = openUsbPanel({
      gate: new HandshakeGate(),
      device,
      panel: await panelOf(device),
      list: async () => [device],
      onLost: () => undefined,
    });
    await expect(opening).rejects.toBeInstanceOf(NoPermissionError);
  });
});

describe("the report layout of a HID display", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["trofeo", {}],
    ["corsair", { maxReportBytes: CORSAIR_REPORT_BYTES + 1 }],
    ["thermaltake", { maxReportBytes: 1024 }],
    // Its answers carry a report ID, which comes on top of the report's bytes.
    ["coolerMaster", { answerReportId: 0x20, maxReportBytes: 1024 }],
  ] as const)("is what the link is opened with: %s", async (protocol, layout) => {
    const open = vi.spyOn(UsbHidLink, "open").mockRejectedValue(new Error("stop here"));
    const device = new FakeUsbDevice();
    const opening = openUsbPanel({
      gate: new HandshakeGate(),
      device,
      panel: { protocol } as HidPanel,
      list: async () => [device],
      onLost: () => undefined,
    });
    await expect(opening).rejects.toThrow();
    expect(open.mock.calls).toEqual([[device, layout]]);
  });
});
