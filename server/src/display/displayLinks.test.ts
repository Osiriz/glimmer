import { HandshakeGate } from "../../../src/shared/display/handshakeGate";
import { describe, expect, it, vi } from "vitest";
import { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import { TURING_3_5_SIZE as PANEL_SIZE } from "../../../src/shared/display/panelDriver";
import { UnrecognisedDisplayError, UnsupportedDisplayError } from "../../../src/shared/display/serialErrors";
import type { DisplayModel } from "../../../src/shared/display/displayModels";
import { WAKE_ATTEMPTS } from "../../../src/shared/display/panelWakeUp";
import { FakeBeadaPanel } from "../../../src/testContracts/fakeBeadaPanel";
import { FakeTrofeo } from "../../../src/testContracts/fakeTrofeo";
import { TROFEO_KEY } from "../../../src/shared/display/usb/trofeo";
import { FakeUsbDevice } from "../../../src/testContracts/fakeUsbDevice";
import { createDisplayLinks } from "./displayLinks";
import type { DisplayLinksOptions } from "./displayLinks";
import type { NodePort, NodePortOptions, PortCallback } from "./nodeSerialLink";
import { DeviceMissingError } from "./serialErrorMap";
import type { SysfsReader } from "./sysfsPorts";

/** A port that opens, writes and closes at once. */
class InstantPort implements NodePort {
  isOpen = false;
  readonly written: Buffer[] = [];
  readonly options: NodePortOptions;
  constructor(options: NodePortOptions) {
    this.options = options;
  }
  open(callback: PortCallback): void {
    this.isOpen = true;
    callback(null);
  }
  write(data: Buffer, callback: PortCallback): boolean {
    this.written.push(data);
    callback(null);
    return true;
  }
  drain(callback: PortCallback): void {
    callback(null);
  }
  close(callback: PortCallback): void {
    this.isOpen = false;
    callback(null);
  }
  on(): this {
    return this;
  }
}

/** The port of a sleeping panel: the device vanishes as soon as it is opened. */
class VanishingPort extends InstantPort {
  private gone: ((data: never) => void) | undefined;
  override open(callback: PortCallback): void {
    super.open(callback);
    this.gone?.(new Error("disconnected") as never);
  }
  override on(event?: string, listener?: (data: never) => void): this {
    if (event === "close") this.gone = listener;
    return this;
  }
}

interface Device {
  readonly tty: string;
  readonly vendor: string;
  readonly product: string;
  readonly serial?: string;
  /** Whether the container has its device node. */
  readonly node: boolean;
}

const PANEL: Device = {
  tty: "ttyACM0",
  vendor: "1a86",
  product: "5722",
  serial: "USB35INCHIPSV2",
  node: true,
};
const ADAPTER: Device = { tty: "ttyUSB0", vendor: "0403", product: "6001", node: true };

/**
 * A sysfs with the given devices; the list can change while a test runs.
 * @param devices the devices
 * @returns the reader
 */
function sysfs(devices: Device[]): SysfsReader {
  const find = (tty: string): Device | undefined => devices.find((device) => device.tty === tty);
  return {
    readText: (file) => {
      const match = /^\/sys\/class\/tty\/(\w+)\/device\/\.\.\/(\w+)$/.exec(file);
      const device = match ? find(match[1]!) : undefined;
      if (!device || !match) return null;
      return (
        { idVendor: device.vendor, idProduct: device.product, serial: device.serial ?? null }[match[2]!] ??
        null
      );
    },
    list: (folder) => (folder === "/sys/class/tty" ? devices.map((device) => device.tty) : []),
    exists: (file) => {
      if (file.startsWith("/sys/class/tty/")) return find(file.slice("/sys/class/tty/".length)) !== undefined;
      return devices.some((device) => device.node && `/dev/${device.tty}` === file);
    },
    realpath: () => null,
  };
}

/**
 * Options over the given devices.
 * @param devices the devices in sysfs
 * @param overrides options that differ
 * @returns the options, the ports opened and the log
 */
function setup(
  devices: Device[],
  overrides: { [K in keyof DisplayLinksOptions]?: DisplayLinksOptions[K] | undefined } = {},
) {
  const ports: InstantPort[] = [];
  const base: DisplayLinksOptions = {
    target: { kind: "serial", path: "/dev/ttyACM0" },
    rtscts: true,
    resetOnStartup: true,
    runProgram: vi.fn(async () => 0),
    portFactory: (portOptions) => {
      const asleep = devices.some(
        (device) => `/dev/${device.tty}` === portOptions.path && device.product === "ca21",
      );
      const port = new (asleep ? VanishingPort : InstantPort)(portOptions);
      ports.push(port);
      return port;
    },
    sysfs: sysfs(devices),
    pngFs: { writeFile: vi.fn(async () => undefined), rename: vi.fn(async () => undefined) },
    simulatedFile: "/data/simulated.png",
    usbDevices: async () => [],
    model: () => "auto",
    gate: new HandshakeGate(),
    log: { info: vi.fn(), warn: vi.fn() },
    sleep: async () => undefined,
  };
  // An option set to undefined is taken away (its default applies).
  const options = { ...base, ...overrides } as DisplayLinksOptions;
  return { links: createDisplayLinks(options), options, ports };
}

describe("a device path", () => {
  it("opens the port with lock and flow control, and says nothing when it is the panel", async () => {
    const { links, options, ports } = setup([PANEL, ADAPTER]);
    expect(links.description).toBe("/dev/ttyACM0");
    expect(links.resetOnStartup).toBe(true);
    links.start();
    const link = await links.openLink(() => undefined);
    await link.createDriver().screenOn();
    expect(ports[0]!.written).toHaveLength(1);
    expect(ports[0]!.options).toMatchObject({ path: "/dev/ttyACM0", rtscts: true, lock: true });
    expect(options.log.warn).not.toHaveBeenCalled();
    await link.close();
    expect(ports[0]!.isOpen).toBe(false);
    await links.close();
  });

  it("speaks the protocol the identity tells, and says once which display it is", async () => {
    const { links, options, ports } = setup([{ ...PANEL, serial: "2017-2-25" }]);
    await links.openLink(() => undefined);
    const link = await links.openLink(() => undefined);
    await link.createDriver().setBrightness(100);
    // Revision B: ten bytes with the command at both ends.
    expect([...ports[1]!.written[0]!]).toEqual([0xce, 0, 0, 0, 0, 0, 0, 0, 0, 0xce]);
    expect(options.log.info).toHaveBeenCalledTimes(1);
  });

  it("uses the model of the settings where the identity leaves it open", async () => {
    let model: DisplayModel = "xuanfang-3.5";
    const { links, ports } = setup([PANEL], { model: () => model });
    await (await links.openLink(() => undefined)).createDriver().setBrightness(100);
    expect(ports[0]!.written[0]).toHaveLength(10);
    // A choice of another family cannot be right.
    model = "turing-8.8";
    await (await links.openLink(() => undefined)).createDriver().setBrightness(100);
    expect(ports[1]!.written[0]).toHaveLength(6);
  });

  it("does not open a display that is too small, nor a USB display through a serial port", async () => {
    const small = setup([{ ...PANEL, product: "fe0c", serial: "AD0123" }]);
    await expect(small.links.openLink(() => undefined)).rejects.toBeInstanceOf(UnsupportedDisplayError);
    const odd = setup([{ ...PANEL, vendor: "1cbe", product: "0088" }]);
    await expect(odd.links.openLink(() => undefined)).rejects.toBeInstanceOf(UnsupportedDisplayError);
    expect([...small.ports, ...odd.ports]).toHaveLength(0);
  });

  it("warns once when the path is another device, and says where the panel is", async () => {
    const devices = [ADAPTER, { ...PANEL, tty: "ttyACM1" }];
    const { links, options } = setup(devices, { target: { kind: "serial", path: "/dev/ttyUSB0" } });
    await links.openLink(() => undefined);
    await links.openLink(() => undefined);
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(options.log.warn).mock.calls[0]![0]).toContain("/dev/ttyACM1");
    // It names the configured path too.
    expect(vi.mocked(options.log.warn).mock.calls[0]![0]).toContain("/dev/ttyUSB0");
  });

  it("says when the panel is visible under a name the container cannot open, and when it is not visible", async () => {
    const hidden = setup([ADAPTER, { ...PANEL, tty: "ttyACM1", node: false }], {
      target: { kind: "serial", path: "/dev/ttyUSB0" },
    });
    await hidden.links.openLink(() => undefined);
    expect(vi.mocked(hidden.options.log.warn).mock.calls[0]![0]).toContain("cannot open");

    const none = setup([ADAPTER], { target: { kind: "serial", path: "/dev/ttyUSB0" } });
    await none.links.openLink(() => undefined);
    expect(none.options.log.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(none.options.log.warn).mock.calls[0]![0]).toContain("/dev/ttyUSB0");
  });

  it("warns again after the path was the panel in between", async () => {
    const devices: Device[] = [{ ...ADAPTER, tty: "ttyACM0" }];
    const { links, options } = setup(devices);
    await links.openLink(() => undefined);
    devices[0] = PANEL;
    await links.openLink(() => undefined);
    devices[0] = { ...ADAPTER, tty: "ttyACM0" };
    await links.openLink(() => undefined);
    expect(options.log.warn).toHaveBeenCalledTimes(2);
  });
});

describe("exclusive mode", () => {
  it("reserves the opened port, and warns once while that fails", async () => {
    const codes = [0, 3, 3, 0, 3];
    const { links, options } = setup([PANEL], { runProgram: vi.fn(async () => codes.shift()!) });
    for (let i = 0; i < 5; i++) await links.openLink(() => undefined);
    expect(vi.mocked(options.runProgram).mock.calls[0]![1]).toContain("/dev/ttyACM0");
    expect(options.log.warn).toHaveBeenCalledTimes(2);
    // The warning carries the reason (the exit code of the helper).
    expect(vi.mocked(options.log.warn).mock.calls[0]![0]).toContain("3");
  });

  it("does not run for the simulated display", async () => {
    const { links, options } = setup([], {
      target: { kind: "simulated", inches: "3.5", size: { width: 320, height: 480 } },
    });
    await links.openLink(() => undefined);
    expect(options.runProgram).not.toHaveBeenCalled();
  });
});

describe("watching the reset", () => {
  it("reports a panel that left sysfs, and one that stayed for the whole check", async () => {
    const devices = [PANEL];
    const { links } = setup(devices);
    await links.openLink(() => undefined);
    let checks = 0;
    const leaving = setup(devices, {
      sleep: async () => {
        if (++checks === 3) devices.length = 0;
      },
    });
    await leaving.links.openLink(() => undefined);
    await expect(leaving.links.watchReset!()).resolves.toBe(true);

    devices.push(PANEL);
    await expect(links.watchReset!()).resolves.toBe(false);
  });

  it("trusts the reset when the path is no known tty", async () => {
    const { links } = setup([PANEL], { target: { kind: "serial", path: "/dev/serial/by-id/usb-panel" } });
    await expect(links.watchReset!()).resolves.toBe(true);
    await links.openLink(() => undefined);
    await expect(links.watchReset!()).resolves.toBe(true);
  });

  it("does not look into sysfs for a path without a tty, however sysfs answers", async () => {
    const sleep = vi.fn(async () => undefined);
    const base = sysfs([PANEL]);
    const { links } = setup([PANEL], {
      target: { kind: "serial", path: "/dev/serial/by-id/usb-panel" },
      sysfs: { ...base, exists: () => true },
      sleep,
    });
    await expect(links.watchReset!()).resolves.toBe(true);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("looks every 100 ms for 3 s, and not at all once the panel has left", async () => {
    const sleep = vi.fn(async () => undefined);
    const stays = setup([PANEL], { sleep });
    await stays.links.openLink(() => undefined);
    await expect(stays.links.watchReset!()).resolves.toBe(false);
    expect(sleep).toHaveBeenCalledTimes(30);
    expect(new Set(sleep.mock.calls.map((call) => (call as unknown[])[0]))).toEqual(new Set([100]));

    const devices = [PANEL];
    const gone = setup(devices, { sleep });
    await gone.links.openLink(() => undefined);
    devices.length = 0;
    sleep.mockClear();
    await expect(gone.links.watchReset!()).resolves.toBe(true);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("really waits 3 s for a panel that stays, with the default sleep", async () => {
    vi.useFakeTimers();
    try {
      const { links } = setup([PANEL], { sleep: undefined });
      await links.openLink(() => undefined);
      let outcome: boolean | undefined;
      void links.watchReset!().then((value) => (outcome = value));
      await vi.advanceTimersByTimeAsync(2999);
      expect(outcome).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(outcome).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits with the real timer by default", async () => {
    const devices = [PANEL];
    const { links } = setup(devices, { sleep: undefined });
    await links.openLink(() => undefined);
    const watching = links.watchReset!();
    devices.length = 0;
    await expect(watching).resolves.toBe(true);
  });
});

describe("auto", () => {
  it("opens the panel found in sysfs, and reports a missing one", async () => {
    const devices = [ADAPTER, { ...PANEL, tty: "ttyACM3" }];
    const { links, ports } = setup(devices, { target: { kind: "auto" } });
    expect(links.description).toContain("auto");
    await links.openLink(() => undefined);
    expect(ports[0]!.options.path).toBe("/dev/ttyACM3");
    devices.pop();
    const missing = links.openLink(() => undefined);
    await expect(missing).rejects.toBeInstanceOf(DeviceMissingError);
    await expect(missing).rejects.toThrow(/sysfs/i);
  });
});

describe("a USB display", () => {
  const auto = { target: { kind: "auto" } } as const;

  it("is found and opened with auto, also without any serial device", async () => {
    const device = new FakeUsbDevice();
    const { links, options, ports } = setup([], { ...auto, usbDevices: async () => [device] });
    const link = await links.openLink(() => undefined);
    expect(device.opened).toBe(true);
    expect(ports).toHaveLength(0);
    expect(link.createDriver().getPortraitSize()).toEqual({ width: 480, height: 1920 });
    expect(options.log.info).toHaveBeenCalledTimes(1);
    await link.close();
  });

  it("finds a BeadaPanel, which names its size when it is asked", async () => {
    const device = new FakeBeadaPanel({ width: 1280, height: 480 });
    const { links } = setup([], { ...auto, usbDevices: async () => [device] });
    const link = await links.openLink(() => undefined);
    vi.useFakeTimers();
    try {
      const size = link.createDriver().initSize();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await size).toEqual({ width: 480, height: 1280 });
    } finally {
      vi.useRealTimers();
    }
    await link.close();
    expect(device.opened).toBe(false);
  });

  it("does not stand in the way of the port of a serial display, which is on the USB bus too", async () => {
    const bus = Object.assign(new FakeUsbDevice(), { vendorId: 0x1a86, productId: 0x5722 });
    const { links, ports } = setup([PANEL], { ...auto, usbDevices: async () => [bus] });
    await links.openLink(() => undefined);
    expect(ports).toHaveLength(1);
    expect(bus.opened).toBe(false);
  });
});

describe("a panel that sleeps", () => {
  const ASLEEP: Device = { ...PANEL, product: "ca21", serial: "CT88INCH" };
  const AWAKE: Device = { ...PANEL, tty: "ttyACM1", vendor: "1d6b", product: "0106", serial: "20080411" };

  it("is woken up, found under its new name and keeps the size it named", async () => {
    const devices = [ASLEEP];
    const waits: number[] = [];
    const wait = async (ms: number): Promise<void> => {
      waits.push(ms);
      if (waits.length === 2) devices[0] = AWAKE;
    };
    const { links, ports } = setup(devices, { target: { kind: "auto" } });
    const onLost = vi.fn();
    const link = await links.openLink(onLost, wait);
    expect(onLost).not.toHaveBeenCalled();
    expect(ports.map((port) => port.options.path)).toEqual(["/dev/ttyACM0", "/dev/ttyACM0", "/dev/ttyACM1"]);
    // A sleeping panel is only knocked at, without flow control.
    expect(ports.map((port) => port.options.rtscts)).toEqual([false, false, true]);
    // The ports it was woken through are closed again.
    expect(ports.map((port) => port.isOpen)).toEqual([false, false, true]);
    expect(link.createDriver().getPortraitSize()).toEqual({ width: 480, height: 1920 });

    // Still awake at the next connection: the size is not forgotten.
    const again = await links.openLink(() => undefined, wait);
    expect(again.createDriver().getPortraitSize()).toEqual({ width: 480, height: 1920 });
  });

  it("is found at once when it is awake already and its sleeping device is still there", async () => {
    const { links, ports } = setup([ASLEEP, AWAKE], { target: { kind: "auto" } });
    const link = await links.openLink(
      () => undefined,
      async () => undefined,
    );
    expect(ports.map((port) => port.options.path)).toEqual(["/dev/ttyACM0", "/dev/ttyACM1"]);
    expect(link.createDriver().getPortraitSize()).toEqual({ width: 480, height: 1920 });
  });

  it("is reported when it does not wake up, with what the container needs", async () => {
    const { links, ports } = setup([ASLEEP]);
    const opening = links.openLink(() => undefined);
    await expect(opening).rejects.toBeInstanceOf(DeviceMissingError);
    await expect(opening).rejects.toThrow("DISPLAY_PATH=auto");
    expect(ports).toHaveLength(WAKE_ATTEMPTS);
  });
});

describe("the simulated display", () => {
  const target = { kind: "simulated", inches: "3.5", size: { width: 320, height: 480 } } as const;

  it("keeps one panel for every connection, never resets and writes its picture as PNG", async () => {
    const { links, options } = setup([], { target });
    expect(links.resetOnStartup).toBe(false);
    expect(links.watchReset).toBeUndefined();
    expect(links.description).toContain("/data/simulated.png");
    links.start();
    const first = await links.openLink(() => undefined);
    await first.createDriver().screenOn();
    await first.close();
    expect(await links.openLink(() => undefined)).toBe(first);
    await links.close();
    expect(options.pngFs.writeFile).toHaveBeenCalled();
  });

  it("starts the PNG writer on start()", async () => {
    vi.useFakeTimers();
    try {
      const { links, options } = setup([], { target });
      links.start();
      const link = await links.openLink(() => undefined);
      const shown = link.createDriver().screenOn();
      await vi.advanceTimersByTimeAsync(1000);
      await shown;
      expect(options.pngFs.writeFile).toHaveBeenCalledTimes(1);
      await links.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it("logs a picture that could not be written", async () => {
    const { links, options } = setup([], {
      target,
      pngFs: { writeFile: async () => Promise.reject("disk full"), rename: async () => undefined },
    });
    links.start();
    const link = await links.openLink(() => undefined);
    await link.createDriver().screenOn();
    await links.close();
    expect(vi.mocked(options.log.warn).mock.calls[0]![0]).toContain("disk full");

    const second = setup([], {
      target,
      pngFs: { writeFile: async () => Promise.reject(new Error("read-only")), rename: async () => undefined },
    });
    second.links.start();
    const again = await second.links.openLink(() => undefined);
    await again.createDriver().screenOn();
    await second.links.close();
    expect(vi.mocked(second.options.log.warn).mock.calls[0]![0]).toContain("read-only");
  });
});

/**
 * A record with a fixed clock.
 * @returns the record
 */
function record(): ConnectionFacts {
  return new ConnectionFacts(() => 1);
}

describe("what the problem report records", () => {
  it("records the display and the devices of a configured path", async () => {
    const facts = record();
    const { links } = setup([PANEL, ADAPTER], { facts });
    await (await links.openLink(() => undefined)).close();
    expect(facts.snapshot()).toMatchObject({
      display: { ids: { vendor: 0x1a86, product: 0x5722 }, way: "serial", protocol: "revA" },
      seen: [{ verdict: "used" }, { verdict: "ignored" }],
    });
  });

  it("records a device sysfs does not know only once it is open, and no IDs for it", async () => {
    const facts = record();
    const { links } = setup([], { facts });
    await (await links.openLink(() => undefined)).close();
    expect(facts.snapshot().display).toMatchObject({ ids: null, way: "serial", protocol: "revA" });
  });

  it("records the devices with auto, also when none is a display, and a USB display", async () => {
    const facts = record();
    const other = new FakeUsbDevice({ productId: 0x0005 });
    const none = setup([ADAPTER], { facts, target: { kind: "auto" }, usbDevices: async () => [other] });
    await expect(none.links.openLink(() => undefined)).rejects.toBeInstanceOf(DeviceMissingError);
    // The ignored devices come last.
    expect(facts.snapshot().seen.map(({ way, verdict }) => [way, verdict])).toEqual([
      ["usb", "unsupported"],
      ["serial", "ignored"],
    ]);

    const device = new FakeUsbDevice({ productId: 0x0088 });
    const found = setup([], { facts, target: { kind: "auto" }, usbDevices: async () => [device] });
    await (await found.links.openLink(() => undefined)).close();
    expect(facts.snapshot()).toMatchObject({
      display: { way: "usb", protocol: "turingUsb" },
      seen: [{ way: "usb", verdict: "used" }],
    });
  });

  it("finds the serial displays when the USB devices cannot be listed", async () => {
    const facts = record();
    const { links } = setup([PANEL], {
      facts,
      target: { kind: "auto" },
      usbDevices: () => Promise.reject(new Error("no USB")),
    });
    await (await links.openLink(() => undefined)).close();
    expect(facts.snapshot().seen).toHaveLength(1);
  });

  it("records the simulated display", async () => {
    const facts = record();
    const { links } = setup([], { facts, target: { kind: "simulated", inches: "3.5", size: PANEL_SIZE } });
    await links.openLink(() => undefined);
    expect(facts.snapshot().display).toMatchObject({ ids: null, way: "simulated" });
  });

  it("connects although the devices cannot be noted", async () => {
    const facts = record();
    vi.spyOn(facts, "seen").mockImplementation(() => {
      throw new Error("odd");
    });
    const { links, options } = setup([PANEL], { facts });
    await (await links.openLink(() => undefined)).close();
    expect(options.log.info).toHaveBeenCalledWith(expect.stringContaining("could not be noted"));
  });
});

describe("what the problem report records of a display that cannot be used", () => {
  const SMALL: Device = { ...PANEL, product: "fe0c", serial: "AD0123" };

  it("records a sleeping panel before it is woken up", async () => {
    const facts = record();
    const { links } = setup([{ ...PANEL, product: "ca21", serial: "CT88INCH" }], { facts });
    await expect(links.openLink(() => undefined)).rejects.toBeInstanceOf(DeviceMissingError);
    expect(facts.snapshot().display).toMatchObject({ protocol: "revC", ids: { product: 0xca21 } });
  });

  it("records an unsupported display of a configured path, in place of an earlier one", async () => {
    const facts = record();
    facts.found({ ids: null, way: "serial", protocol: "revA" });
    const { links } = setup([SMALL], { facts });
    await expect(links.openLink(() => undefined)).rejects.toBeInstanceOf(UnsupportedDisplayError);
    expect(facts.snapshot().display).toMatchObject({ protocol: null, ids: { product: 0xfe0c } });
  });
});

describe("what auto opens", () => {
  it("leaves a panel without a device node alone", async () => {
    const { links, ports } = setup([{ ...PANEL, node: false }], { target: { kind: "auto" } });
    await expect(links.openLink(() => undefined)).rejects.toBeInstanceOf(DeviceMissingError);
    expect(ports).toHaveLength(0);
  });
});

describe("what the gate learns of a serial display that answered", () => {
  it.each([
    ["a panel sysfs names", [PANEL]],
    ["a device sysfs does not know", []],
  ])("counts %s as another display in use than the Trofeo Vision", async (_name, devices) => {
    const { links, options } = setup(devices);
    const link = await links.openLink(() => undefined);
    link.identified?.();
    expect(options.gate.otherInUse(TROFEO_KEY)).toBe(true);
    await link.close();
  });
});

/** @returns options with a Trofeo Vision on the bus that the gate has blocked */
const blocked = () => {
  const gate = new HandshakeGate();
  gate.failed(TROFEO_KEY);
  const device = new FakeTrofeo().usb();
  return { target: { kind: "auto" } as const, gate, usbDevices: async () => [device] };
};

describe("a blocked Trofeo Vision", () => {
  it("is reported as unrecognised, also without a record for the problem report", async () => {
    const { links } = setup([], blocked());
    await expect(links.openLink(() => undefined)).rejects.toBeInstanceOf(UnrecognisedDisplayError);
  });

  it("is named in the problem report", async () => {
    const facts = record();
    const { links } = setup([], { ...blocked(), facts });
    await expect(links.openLink(() => undefined)).rejects.toBeInstanceOf(UnrecognisedDisplayError);
    expect(facts.snapshot().display).toMatchObject({ way: "hid", protocol: "trofeo" });
  });
});

describe("the simulated display in the problem report", () => {
  it("speaks the protocol of the 3.5 inch panel", async () => {
    const facts = record();
    const { links } = setup([], { facts, target: { kind: "simulated", inches: "3.5", size: PANEL_SIZE } });
    await links.openLink(() => undefined);
    expect(facts.snapshot().display).toMatchObject({ protocol: "revA" });
  });
});

describe("a configured path that is another device", () => {
  it("is not announced as a found display", async () => {
    const { links, options } = setup([ADAPTER], { target: { kind: "serial", path: "/dev/ttyUSB0" } });
    await links.openLink(() => undefined);
    expect(options.log.info).not.toHaveBeenCalled();
  });
});
