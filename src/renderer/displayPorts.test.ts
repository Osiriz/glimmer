import { FakeTrofeo } from "../testContracts/fakeTrofeo";
import { FakeTextPanel } from "../testContracts/fakeTextPanel";
import { FakeCorsair } from "../testContracts/fakeCorsair";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./elements", () => ({ logger: { info: vi.fn() } }));

import type { PortInfoLike } from "../shared/display/deviceMatcher";
import { FatalSerialError, UnsupportedDisplayError } from "../shared/display/serialErrors";
import { FakeUsbDevice } from "../testContracts/fakeUsbDevice";
import {
  awakePort,
  foundDisplayOf,
  grantedPanels,
  seenDevices,
  panelOf,
  requestPanel,
  SERIAL_WRITE_TIMEOUT_MS,
  HidPort,
  UsbPort,
} from "./displayPorts";
import { WAKE_ATTEMPTS } from "../shared/display/panelWakeUp";
import { simulatedPorts } from "./simulatedPort";
import { state } from "./state";

const TURING = { usbVendorId: 0x1a86, usbProductId: 0x5722 };
const SLEEPING = { usbVendorId: 0x1a86, usbProductId: 0xca88, serialNumber: "CT88INCH" };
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
    const remove = vi.spyOn(usb, "removeEventListener");
    port.removeEventListener("disconnect", lost);
    port.removeEventListener("disconnect", lost);
    expect(remove).toHaveBeenCalledTimes(1);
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
    expect(panelOf(awake)).toEqual({ protocol: "revC", size: { width: 480, height: 1920 } });
    // Only that family has sizes that are remembered.
    expect(panelOf(other)).toEqual({ protocol: "revA" });
    state.displayModel = "turing-5";
    expect(panelOf(awake)).toEqual({ protocol: "revC", size: { width: 480, height: 800 } });
  });

  it("takes the display that is awake already, although the sleeping device is still there", async () => {
    const [sleeping, awake] = [serialPort(SLEEPING), serialPort(AWAKE)];
    stubDevices([sleeping, awake]);
    vi.useFakeTimers();
    expect(await awakePort(sleeping, sleep)).toBe(awake);
    expect(sleeping.open).toHaveBeenCalledExactlyOnceWith({ baudRate: 115200 });
    // The time limits of opening and closing are over, too.
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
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

describe("what the problem report says about the devices", () => {
  it("names every device with what is done with it, and leaves out ports without USB IDs", async () => {
    const used = serialPort(TURING);
    const spare = serialPort(TURING);
    const small = serialPort({ usbVendorId: 0x1a86, usbProductId: 0xfe0c, serialNumber: "AD1" });
    const other = serialPort({ usbVendorId: 1, usbProductId: 2 });
    const device = new FakeUsbDevice({ productId: 0x0088 });
    stubDevices([used, spare, small, other, serialPort({})], new FakeUsb(device));
    state.serialPort = used;
    const seen = await seenDevices();
    state.serialPort = null;
    expect(seen.map(({ way, verdict }) => [way, verdict])).toEqual([
      ["serial", "used"],
      ["serial", "available"],
      ["serial", "unsupported"],
      ["serial", "ignored"],
      ["usb", "available"],
    ]);
    expect(seen[0]!.ids).toEqual({ vendor: 0x1a86, product: 0x5722 });
    expect(used.open).not.toHaveBeenCalled();
  });

  it("describes a found display, and refuses a device that is no display", () => {
    expect(foundDisplayOf(serialPort(TURING))).toEqual({
      ids: { vendor: 0x1a86, product: 0x5722 },
      way: "serial",
      protocol: "revA",
    });
    expect(() => foundDisplayOf(serialPort({}))).toThrow(UnsupportedDisplayError);
    const [simulated] = simulatedPorts();
    stubDevices([]);
    expect(foundDisplayOf(simulated!)).toMatchObject({ ids: null, way: "simulated" });
  });
});

/** WebHID with some devices, which can be unplugged. */
class FakeHid extends EventTarget {
  readonly devices: unknown[];
  constructor(...devices: unknown[]) {
    super();
    this.devices = devices;
  }
  getDevices = async () => this.devices;
  unplug(device: unknown): void {
    this.dispatchEvent(Object.assign(new Event("disconnect"), { device }));
  }
}

const stubHid = (...devices: unknown[]) => {
  const hid = new FakeHid(...devices);
  vi.stubGlobal("navigator", { serial: { getPorts: async () => [] }, hid });
  return hid;
};

describe("HID displays", () => {
  it("lists the device once, the part that can be written to", async () => {
    const panel = new FakeTrofeo();
    const [silent, writable, second] = [panel.hid(false), panel.hid(), panel.hid()];
    // A report of a collection inside another one counts too.
    const nested = { ...panel.hid(false), collections: [{ children: [{ outputReports: [{}] }] }] };
    stubHid(silent, writable, second);
    const found = await grantedPanels();
    expect(found).toHaveLength(1);
    expect((found[0] as HidPort).device).toBe(writable);
    expect((await grantedPanels())[0]).toBe(found[0]);
    expect(await seenDevices()).toEqual([
      { ids: { vendor: 0x0416, product: 0x5302 }, way: "hid", verdict: "available" },
    ]);
    stubHid(nested);
    expect(await grantedPanels()).toHaveLength(1);
    stubHid(silent, { ...panel.hid(), productId: 1 }, { ...panel.hid(), collections: undefined });
    expect(await grantedPanels()).toHaveLength(0);
  });

  it("tells only the listener of the device that is gone", async () => {
    const device = new FakeTrofeo().hid();
    const hid = stubHid(device);
    const [port] = (await grantedPanels()) as [HidPort];
    const lost = vi.fn();
    port.addEventListener("disconnect", lost);
    hid.unplug(new FakeTrofeo().hid());
    hid.unplug(device);
    expect(lost).toHaveBeenCalledTimes(1);
    port.removeEventListener("disconnect", lost);
    port.removeEventListener("disconnect", lost);
    hid.unplug(device);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it("gives the device back when it is closed, also while it is still being opened", async () => {
    const device = new FakeTrofeo().hid();
    const port = new HidPort(device, { protocol: "trofeo", unsure: true });
    const link = await port.open();
    await port.close();
    expect(link.closed).toBe(true);
    expect(device.opened).toBe(false);
    await port.close();
    const opening = port.open();
    await port.close();
    await expect(opening).rejects.toThrow();
    expect(device.opened).toBe(false);
  });

  it("knows which display it is, from the collection it is found by", async () => {
    const thermaltake = new FakeTextPanel("thermaltake");
    stubHid(thermaltake.hid());
    const [port] = (await grantedPanels()) as [HidPort];
    expect(port.panel).toEqual({ protocol: "thermaltake" });
    expect(port.getInfo()).toEqual({
      usbVendorId: 0x264a,
      usbProductId: 0x2347,
      productName: thermaltake.kind.productName,
    });
  });

  it("takes the Cooler Master where one device offers both of its report IDs, in whatever collection", async () => {
    const panel = new FakeTextPanel("coolerMaster");
    // The reset collection comes first: `sendReport` takes the report's ID, so the entry with both is the one to use.
    const withResetFirst = [
      { outputReports: [{ reportId: 0x02 }] },
      { outputReports: [{ reportId: 0x1e }, { reportId: 0x1f }] },
    ];
    stubHid(panel.hid(withResetFirst));
    expect(await grantedPanels()).toHaveLength(1);
    // The two reports may sit in two collections of the same device.
    const twoCollections = [
      { outputReports: [{ reportId: 0x02 }, { reportId: 0x1e }] },
      { outputReports: [{ reportId: 0x1f }] },
    ];
    stubHid(panel.hid(twoCollections));
    expect(await grantedPanels()).toHaveLength(1);
    // The reports may sit in a collection inside another one.
    const nested = [{ children: [{ outputReports: [{ reportId: 0x1e }, { reportId: 0x1f }] }] }];
    stubHid(panel.hid(nested));
    expect(await grantedPanels()).toHaveLength(1);
  });

  it("leaves the Cooler Master out where its two report IDs are spread over two devices", async () => {
    const panel = new FakeTextPanel("coolerMaster");
    const first = panel.hid([{ outputReports: [{ reportId: 0x1e }] }]);
    const second = panel.hid([{ outputReports: [{ reportId: 0x1f }] }]);
    stubHid(first, second);
    expect(await grantedPanels()).toHaveLength(0);
  });

  it("takes AIGO only where the product names it", async () => {
    const panel = new FakeTextPanel("aigo");
    stubHid(panel.hid());
    expect(await grantedPanels()).toHaveLength(1);
    stubHid({ ...panel.hid(), productName: "Linux Gadget" });
    expect(await grantedPanels()).toHaveLength(0);
    stubHid({ ...panel.hid(), productName: undefined });
    expect(await grantedPanels()).toHaveLength(0);
  });

  it("takes the Corsair LCD caps only where the entry offers output report 02", async () => {
    const panel = new FakeCorsair(0x0c39);
    stubHid(panel.hid());
    expect(await grantedPanels()).toHaveLength(1);
    // Other devices of the maker sit behind other report IDs: the entry without report 02 is left out.
    stubHid(panel.hid([{ outputReports: [{ reportId: 0x07 }] }]), panel.hid([{ outputReports: [] }]));
    expect(await grantedPanels()).toHaveLength(0);
    // A report 02 in a collection inside another one counts too.
    stubHid(panel.hid([{ children: [{ outputReports: [{ reportId: 0x02 }] }] }]));
    expect(await grantedPanels()).toHaveLength(1);
    expect((await grantedPanels())[0]).toMatchObject({ panel: { protocol: "corsair" } });
    // The pump and fan controllers of the H150i and H100i RGB ELITE, the two caps without a second source, and a
    // keyboard of the maker are never listed and never opened, whatever they offer.
    stubHid(
      ...[0x0c37, 0x0c40, 0x0c53, 0x0c5b, 0x1b3e].map((productId) => ({
        vendorId: 0x1b1c,
        productId,
        collections: [{ outputReports: [{ reportId: 0x02 }] }],
      })),
    );
    expect(await grantedPanels()).toHaveLength(0);
    expect(await seenDevices()).toEqual([]);
  });
});

describe("HID displays, what is told apart", () => {
  it("marks the displays whose IDs are not theirs alone", async () => {
    stubHid(new FakeTrofeo().hid());
    expect((await grantedPanels())[0]).toMatchObject({ panel: { protocol: "trofeo", unsure: true } });
    stubHid(new FakeTextPanel("aigo").hid());
    expect((await grantedPanels())[0]).toMatchObject({ panel: { protocol: "aigo", unsure: true } });
    stubHid(new FakeCorsair(0x0c39).hid());
    expect((await grantedPanels())[0]).toHaveProperty("panel.model");
  });

  it("looks at both IDs of a device", async () => {
    stubHid({ ...new FakeTrofeo().hid(), vendorId: 1 });
    expect(await seenDevices()).toEqual([]);
  });

  it("does not list a Linux gadget that is no AIGO display at all", async () => {
    stubHid({ ...new FakeTextPanel("aigo").hid(), productName: "Linux Gadget" });
    expect(await seenDevices()).toEqual([]);
  });

  it("takes a Corsair cap whose report 02 sits in one of several collections", async () => {
    const other = { outputReports: [{ reportId: 0x07 }] };
    stubHid(new FakeCorsair(0x0c39).hid([other, { outputReports: [{ reportId: 0x02 }] }]));
    expect(await grantedPanels()).toHaveLength(1);
  });

  it("does not take another device that is unplugged for this one", async () => {
    const hid = stubHid(new FakeTrofeo().hid());
    const [port] = (await grantedPanels()) as [HidPort];
    const lost = vi.fn();
    port.addEventListener("disconnect", lost);
    hid.unplug(new FakeTrofeo().hid());
    expect(lost).not.toHaveBeenCalled();
    port.removeEventListener("disconnect", lost);
  });
});
