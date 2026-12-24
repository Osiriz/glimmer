import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeUsbDevice } from "../../../testContracts/fakeUsbDevice";
import { FatalSerialError, TransientWriteError } from "../serialErrors";
import { USB_WRITE_TIMEOUT_MS, UsbBulkLink } from "./usbBulkLink";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("UsbBulkLink", () => {
  it("opens the device, takes its interface and sends to the right endpoint", async () => {
    const device = new FakeUsbDevice({ configured: false });
    const link = await UsbBulkLink.open(device);
    expect(device.opened).toBe(true);
    expect(device.claimed).toEqual([0]);
    await link.write(Uint8Array.of(1, 2, 3));
    expect(device.sent).toEqual([{ endpoint: 1, data: Uint8Array.of(1, 2, 3) }]);
    await link.close();
    expect(device.opened).toBe(false);
  });

  it("closes the device again when another program has the interface", async () => {
    const device = new FakeUsbDevice();
    device.claimInterface = async () => {
      throw new Error("busy");
    };
    await expect(UsbBulkLink.open(device)).rejects.toThrow("busy");
    expect(device.opened).toBe(false);
  });

  it("refuses a device without endpoints in both directions", async () => {
    const device = new FakeUsbDevice({ endpoints: [{ endpointNumber: 1, direction: "out" }] });
    device.close = async () => {
      throw new Error("gone");
    };
    await expect(UsbBulkLink.open(device)).rejects.toThrow(/endpoints/);
  });

  it("refuses a device that has no interfaces even after it was configured", async () => {
    const device = new FakeUsbDevice({ configured: false });
    device.selectConfiguration = async () => undefined;
    await expect(UsbBulkLink.open(device)).rejects.toThrow(/endpoints/);
  });

  it("does not open a device that is open already", async () => {
    const device = new FakeUsbDevice();
    await device.open();
    device.open = vi.fn();
    await UsbBulkLink.open(device);
    expect(device.open).not.toHaveBeenCalled();
  });

  it("tells a panel that is gone from a write that ended early", async () => {
    const device = new FakeUsbDevice();
    const link = await UsbBulkLink.open(device);
    device.transferOut = async () => ({ status: "ok", bytesWritten: 1 });
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(TransientWriteError);
    device.transferOut = async () => ({ status: "stall", bytesWritten: 4 });
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(TransientWriteError);
    device.transferOut = async () => ({});
    await expect(link.write(new Uint8Array(4))).resolves.toBeUndefined();
    device.transferOut = async () => {
      throw new Error("The device was disconnected.");
    };
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("gives up on a panel that takes nothing any more", async () => {
    const device = new FakeUsbDevice();
    const link = await UsbBulkLink.open(device);
    device.transferOut = () => new Promise(() => undefined);
    const write = expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(FatalSerialError);
    await vi.advanceTimersByTimeAsync(USB_WRITE_TIMEOUT_MS);
    await write;
  });

  it("gets an answer that comes after its time with the next read, without a second transfer", async () => {
    const device = new FakeUsbDevice();
    const link = await UsbBulkLink.open(device);
    const early = link.read(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(await early).toBeNull();
    const late = link.read(100);
    device.say(Uint8Array.of(9, 8));
    expect(await late).toEqual(Uint8Array.of(9, 8));
    expect(device.reads).toBe(1);
  });

  it("takes a failed read for no answer and an empty one for an empty packet", async () => {
    const device = new FakeUsbDevice();
    const link = await UsbBulkLink.open(device);
    device.transferIn = async () => ({});
    expect(await link.read(100)).toEqual(new Uint8Array(0));
    device.transferIn = async () => {
      throw new Error("gone");
    };
    expect(await link.read(100)).toBeNull();
  });
});
