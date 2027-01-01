import { afterEach, describe, expect, it, vi } from "vitest";
import { FatalSerialError } from "../serialErrors";
import { USB_WRITE_TIMEOUT_MS } from "./usbBulkLink";
import { WebHidLink, type HidDeviceLike, type HidInputReportLike } from "./webHidLink";

/** A `HIDDevice` in memory. */
class FakeHid implements HidDeviceLike {
  opened = false;
  readonly vendorId = 0x0416;
  readonly productId = 0x5302;
  readonly listeners = new Set<(event: HidInputReportLike) => void>();
  readonly sent: { readonly reportId: number; readonly data: Uint8Array }[] = [];
  open = vi.fn(async () => {
    this.opened = true;
  });
  close = vi.fn(async () => {
    this.opened = false;
  });
  sendReport = vi.fn(async (reportId: number, data: Uint8Array) => {
    this.sent.push({ reportId, data });
  });
  addEventListener(_type: "inputreport", listener: (event: HidInputReportLike) => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: "inputreport", listener: (event: HidInputReportLike) => void): void {
    this.listeners.delete(listener);
  }
  say(bytes: number[]): void {
    const data = new DataView(Uint8Array.from([9, ...bytes]).buffer, 1);
    for (const listener of this.listeners) listener({ data });
  }
}

describe("WebHidLink", () => {
  afterEach(() => vi.useRealTimers());

  it("opens a closed device only, writes with report ID 0 and reads the reports", async () => {
    const device = new FakeHid();
    const listened = vi.spyOn(device, "addEventListener");
    const link = await WebHidLink.open(device);
    expect(listened).toHaveBeenCalledWith("inputreport", expect.any(Function));
    await WebHidLink.open(device);
    expect(device.open).toHaveBeenCalledTimes(1);
    expect(link.channel()).toBeNull();
    await link.write(Uint8Array.of(1, 2));
    expect(device.sent).toEqual([{ reportId: 0, data: Uint8Array.of(1, 2) }]);
    device.say([3, 4]);
    expect(await link.read(10)).toEqual(Uint8Array.of(3, 4));
  });

  it("stops listening when the open fails and on close", async () => {
    const device = new FakeHid();
    const removed = vi.spyOn(device, "removeEventListener");
    device.open.mockRejectedValueOnce(new Error("in use"));
    await expect(WebHidLink.open(device)).rejects.toThrow();
    expect(device.listeners.size).toBe(0);
    const link = await WebHidLink.open(device);
    const waiting = link.read(1000);
    await link.close();
    // At once, not only when its time is up.
    expect(await Promise.race([waiting, Promise.resolve("pending")])).toBeNull();
    expect(removed.mock.calls.map(([type]) => type)).toEqual(["inputreport", "inputreport"]);
    await expect(link.write(Uint8Array.of(1))).rejects.toBeInstanceOf(FatalSerialError);
    expect(device.sendReport).not.toHaveBeenCalled();
    expect(device.listeners.size).toBe(0);
    expect(device.close).toHaveBeenCalledTimes(1);
  });

  it("keeps a report although its buffer is used again", async () => {
    const device = new FakeHid();
    const link = await WebHidLink.open(device);
    const data = new DataView(Uint8Array.of(3, 4).buffer);
    for (const listener of device.listeners) listener({ data });
    data.setUint8(0, 9);
    expect(await link.read(10)).toEqual(Uint8Array.of(3, 4));
  });

  it("fails fatally when a report cannot be sent or takes too long", async () => {
    const device = new FakeHid();
    const link = await WebHidLink.open(device);
    device.sendReport.mockRejectedValueOnce(new Error("gone"));
    await expect(link.write(Uint8Array.of(1))).rejects.toBeInstanceOf(FatalSerialError);
    vi.useFakeTimers();
    device.sendReport.mockImplementationOnce(() => new Promise(() => undefined));
    const result = expect(link.write(Uint8Array.of(1))).rejects.toBeInstanceOf(FatalSerialError);
    await vi.advanceTimersByTimeAsync(USB_WRITE_TIMEOUT_MS);
    await result;
  });
});
