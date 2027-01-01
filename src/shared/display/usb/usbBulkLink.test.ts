import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeBeadaPanel } from "../../../testContracts/fakeBeadaPanel";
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

  it("writes to the out endpoint and reads from the in endpoint", async () => {
    const device = new FakeUsbDevice({
      endpoints: [
        { endpointNumber: 2, direction: "in" },
        { endpointNumber: 1, direction: "out" },
      ],
      answer: () => Uint8Array.of(7),
    });
    const link = await UsbBulkLink.open(device);
    await link.write(Uint8Array.of(1));
    expect(await link.read(100)).toEqual(Uint8Array.of(7));
    expect(device.sent[0]!.endpoint).toBe(1);
    expect(device.readEndpoints).toEqual([2]);
  });

  it("selects a configuration when the USB library throws because none is active", async () => {
    const device = new FakeUsbDevice();
    const active = device.configuration;
    let selected = false;
    device.selectConfiguration = async () => void (selected = true);
    Object.defineProperty(device, "configuration", {
      get: () => {
        if (!selected) throw new Error("configuration error: device is not configured");
        return active;
      },
    });
    await UsbBulkLink.open(device);
    expect(selected).toBe(true);
    expect(device.claimed).toEqual([0]);
  });

  it("uses the documented endpoints when the panel does not name its configuration", async () => {
    const device = new FakeUsbDevice({ answer: () => Uint8Array.of(7) });
    Object.defineProperty(device, "configuration", {
      get: () => {
        throw new Error("getString error: stall");
      },
    });
    const link = await UsbBulkLink.open(device);
    await link.write(Uint8Array.of(1));
    await link.read(100);
    expect(device.claimed).toEqual([0]);
    expect(device.sent[0]!.endpoint).toBe(1);
    expect(device.readEndpoints).toEqual([1]);
    expect(link.channel(2)).not.toBeNull();
  });

  it("reaches a second pair of endpoints beside the first", async () => {
    const device = new FakeUsbDevice({
      endpoints: [
        { endpointNumber: 1, direction: "in" },
        { endpointNumber: 1, direction: "out" },
        { endpointNumber: 2, direction: "out" },
        { endpointNumber: 2, direction: "in" },
        { endpointNumber: 3, direction: "out" },
        { endpointNumber: 4, direction: "in" },
      ],
      answer: () => Uint8Array.of(7),
    });
    const link = await UsbBulkLink.open(device);
    const second = link.channel(2)!;
    await second.write(Uint8Array.of(1));
    expect(await second.read(100)).toEqual(Uint8Array.of(7));
    expect(device.sent.map(({ endpoint }) => endpoint)).toEqual([2]);
    expect(device.readEndpoints).toEqual([2]);
    expect(link.channel(2)).toBe(second);
    // The connection itself is no further one, 3 cannot answer and 4 takes nothing.
    for (const number of [1, 3, 4]) expect(link.channel(number)).toBeNull();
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
    const silent = new FakeUsbDevice({ endpoints: [{ endpointNumber: 1, direction: "in" }] });
    await expect(UsbBulkLink.open(silent)).rejects.toThrow(/endpoints/);
    expect(silent.opened).toBe(false);
  });

  it("refuses a device that has no interfaces even after it was configured", async () => {
    const device = new FakeUsbDevice({ configured: false });
    device.selectConfiguration = async () => undefined;
    await expect(UsbBulkLink.open(device)).rejects.toThrow(/endpoints/);
    await expect(UsbBulkLink.open(device)).rejects.not.toBeInstanceOf(TypeError);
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
    // Nothing is blocked after that.
    expect(device.freed).toEqual([]);
    device.transferOut = async () => ({ status: "stall", bytesWritten: 4 });
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(TransientWriteError);
    device.transferOut = async () => ({});
    await expect(link.write(new Uint8Array(4))).resolves.toBeUndefined();
    // No time limit goes on after its write.
    expect(vi.getTimerCount()).toBe(0);
    device.transferOut = async () => {
      throw new Error("The device was disconnected.");
    };
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("frees the endpoint after a stall, also when that fails or takes too long", async () => {
    const device = new FakeUsbDevice();
    const link = await UsbBulkLink.open(device);
    // A browser reports the stall, the package of the server throws.
    device.transferOut = async () => ({ status: "stall", bytesWritten: 0 });
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(TransientWriteError);
    device.transferOut = async () => {
      throw new Error("endpoint stalled");
    };
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(FatalSerialError);
    expect(device.freed).toEqual([
      ["out", 1],
      ["out", 1],
    ]);
    device.clearHalt = async () => {
      throw new Error("gone");
    };
    await expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(FatalSerialError);
    device.clearHalt = () => new Promise(() => undefined);
    const write = expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(FatalSerialError);
    await vi.advanceTimersByTimeAsync(1000);
    await write;
  });

  it("gives up on a panel that takes nothing any more", async () => {
    const device = new FakeUsbDevice();
    const link = await UsbBulkLink.open(device);
    device.transferOut = () => new Promise(() => undefined);
    const write = expect(link.write(new Uint8Array(4))).rejects.toBeInstanceOf(FatalSerialError);
    await vi.advanceTimersByTimeAsync(USB_WRITE_TIMEOUT_MS);
    await write;
    // The transfer is still running, so its endpoint is left alone.
    expect(device.freed).toEqual([]);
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

  it("keeps an answer that comes between two reads only on the further connections", async () => {
    const device = new FakeBeadaPanel();
    const link = await UsbBulkLink.open(device);
    for (const [number, connection, expected] of [
      [1, link, null],
      [2, link.channel(2)!, Uint8Array.of(9)],
    ] as const) {
      const early = connection.read(100);
      await vi.advanceTimersByTimeAsync(100);
      expect(await early).toBeNull();
      device.push(number, Uint8Array.of(9));
      await vi.advanceTimersByTimeAsync(0);
      const next = connection.read(100);
      await vi.advanceTimersByTimeAsync(100);
      expect(await next).toEqual(expected);
      // It is handed out once.
      const last = connection.read(100);
      await vi.advanceTimersByTimeAsync(100);
      expect(await last).toBeNull();
    }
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
