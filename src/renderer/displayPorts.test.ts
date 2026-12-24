import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./elements", () => ({ logger: { info: vi.fn() } }));

import type { PortInfoLike } from "../shared/display/deviceMatcher";
import { FatalSerialError, UnsupportedDisplayError } from "../shared/display/serialErrors";
import { FakeUsbDevice } from "../testContracts/fakeUsbDevice";
import {
  awakePort,
  grantedPanels,
  panelOf,
  requestPanel,
  SERIAL_WRITE_TIMEOUT_MS,
  UsbPort,
} from "./displayPorts";
import { WAKE_ATTEMPTS } from "../shared/display/panelWakeUp";
import { state } from "./state";

const TURING = { usbVendorId: 0x1a86, usbProductId: 0x5722 };
const SLEEPING = { usbVendorId: 0x1a86, usbProductId: 0xca21, serialNumber: "CT21INCH" };
const AWAKE = { usbVendorId: 0x1d6b, usbProductId: 0x0106, serialNumber: "20080411" };

function serialPort(info: PortInfoLike) {
  return {
    getInfo: () => info,
    open: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  } as unknown as SerialPort;
}

/** WebUSB with some devices, which can be unplugged. */
class FakeUsb extends EventTarget {
  readonly devices: FakeUsbDevice[];
  constructor(...devices: FakeUsbDevice[]) {
    super();
    this.devices = devices;
  }
  getDevices = async () => this.devices;
  unplug(device: FakeUsbDevice): void {
    this.dispatchEvent(Object.assign(new Event("disconnect"), { device }));
  }
}

// Install the devices; the list of serial ports may change while a test runs.
function stubDevices(ports: SerialPort[], usb?: FakeUsb, chosen?: SerialPort) {
  const requestPort = vi.fn(async () => chosen);
  vi.stubGlobal("navigator", {
    serial: { getPorts: async () => ports, requestPort },
    ...(usb ? { usb } : {}),
  });
  return requestPort;
}

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(state, { displayModel: "auto", wokenSize: null });
});

describe("grantedPanels", () => {
  it("lists serial and USB displays alike, the same objects every time", async () => {
    const serial = serialPort(TURING);
    const device = new FakeUsbDevice({ productId: 0x0088 });
    stubDevices([serialPort({}), serial], new FakeUsb(device, new FakeUsbDevice({ productId: 0x0005 })));
    const found = await grantedPanels();
    expect(found).toHaveLength(2);
    expect(found[0]).toBe(serial);
    expect(found[1]!.getInfo()).toEqual({ usbVendorId: 0x1cbe, usbProductId: 0x0088, serialNumber: "FAKE" });
    expect((await grantedPanels())[1]).toBe(found[1]);
  });

  it("works without WebUSB", async () => {
    stubDevices([serialPort(TURING)]);
    expect(await grantedPanels()).toHaveLength(1);
  });
});

describe("UsbPort", () => {
  it("tells only the listener of the device that is gone, and only until it is removed", async () => {
    const [first, second] = [new FakeUsbDevice(), new FakeUsbDevice()];
    const usb = new FakeUsb(first, second);
    stubDevices([], usb);
    const [port] = (await grantedPanels()) as [UsbPort];
    const lost = vi.fn();
    port.addEventListener("disconnect", lost);
    usb.unplug(second);
    expect(lost).not.toHaveBeenCalled();
    usb.unplug(first);
    expect(lost).toHaveBeenCalledTimes(1);
    port.removeEventListener("disconnect", lost);
    port.removeEventListener("disconnect", lost);
    usb.unplug(first);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it("closes the device and leaves out a serial number it does not have", async () => {
    const device = new FakeUsbDevice();
    Object.defineProperty(device, "serialNumber", { value: null });
    await device.open();
    const port = new UsbPort(device);
    expect(port.getInfo()).toEqual({ usbVendorId: 0x1cbe, usbProductId: 0x0088 });
    await port.close();
    expect(device.opened).toBe(false);
  });
});

describe("requestPanel", () => {
  it("returns what the user picks", async () => {
    const chosen = serialPort(TURING);
    stubDevices([], undefined, chosen);
    expect(await requestPanel()).toBe(chosen);
  });

  it("reports a display that is not supported instead of an empty chooser", async () => {
    const requestPort = stubDevices([], new FakeUsb(new FakeUsbDevice({ productId: 0x0126 })));
    await expect(requestPanel()).rejects.toBeInstanceOf(UnsupportedDisplayError);
    expect(requestPort).not.toHaveBeenCalled();
  });

  it("refuses a picked port that is no supported display", async () => {
    stubDevices(
      [],
      undefined,
      serialPort({ usbVendorId: 0x1a86, usbProductId: 0xfe0c, serialNumber: "AD1" }),
    );
    await expect(requestPanel()).rejects.toBeInstanceOf(UnsupportedDisplayError);
  });
});

describe("panelOf", () => {
  it("applies the model of the settings", () => {
    state.displayModel = "xuanfang-3.5";
    expect(panelOf(serialPort(TURING))).toEqual({ protocol: "revB" });
  });

  it("refuses a port that is no display", () => {
    expect(() => panelOf(serialPort({}))).toThrow(UnsupportedDisplayError);
  });
});

const sleep = async () => undefined;

describe("awakePort", () => {
  it("leaves a display alone that is awake", async () => {
    const usb = new UsbPort(new FakeUsbDevice());
    for (const port of [serialPort(TURING), serialPort(AWAKE), usb]) {
      expect(await awakePort(port, sleep)).toBe(port);
    }
  });

  it("wakes a sleeping display and remembers the size only the sleeping one names", async () => {
    const [sleeping, other, awake] = [serialPort(SLEEPING), serialPort(TURING), serialPort(AWAKE)];
    const present = [sleeping, other];
    stubDevices(present);
    vi.mocked(sleeping.close).mockImplementation(async () => {
      present[0] = awake;
    });
    expect(await awakePort(sleeping, sleep)).toBe(awake);
    expect(panelOf(awake)).toEqual({ protocol: "revC", size: { width: 480, height: 480 } });
    // Only that family has sizes that are remembered.
    expect(panelOf(other)).toEqual({ protocol: "revA" });
    state.displayModel = "turing-5";
    expect(panelOf(awake)).toEqual({ protocol: "revC", size: { width: 480, height: 800 } });
  });

  it("does not take another device that looks like an awake display for the one it wakes", async () => {
    const [sleeping, board, awake] = [serialPort(SLEEPING), serialPort(AWAKE), serialPort(AWAKE)];
    const present = [sleeping, board];
    stubDevices(present);
    let knocks = 0;
    vi.mocked(sleeping.close).mockImplementation(async () => {
      if (++knocks === 3) present[0] = awake;
    });
    expect(await awakePort(sleeping, sleep)).toBe(awake);
  });

  it("does not wait for a port that never opens", async () => {
    vi.useFakeTimers();
    const sleeping = serialPort(SLEEPING);
    vi.mocked(sleeping.open).mockReturnValue(new Promise(() => undefined));
    stubDevices([sleeping]);
    const waking = expect(awakePort(sleeping, sleep)).rejects.toBeInstanceOf(FatalSerialError);
    await vi.advanceTimersByTimeAsync(WAKE_ATTEMPTS * SERIAL_WRITE_TIMEOUT_MS);
    await waking;
    vi.useRealTimers();
  });

  it("gives up on a display that stays asleep", async () => {
    const sleeping = serialPort({ ...SLEEPING, serialNumber: "USB7INCH" });
    stubDevices([sleeping]);
    await expect(awakePort(sleeping, sleep)).rejects.toBeInstanceOf(FatalSerialError);
  });
});
