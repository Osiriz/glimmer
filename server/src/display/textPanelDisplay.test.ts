const OFF = [0, 0, 0] as const;

/** The three text panels in the server: the links, the link to the device and the lifecycle together, with a fake panel. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import { HandshakeGate, OTHER_DISPLAY } from "../../../src/shared/display/handshakeGate";
import { Orientation } from "../../../src/shared/display/panelDriver";
import type { UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { FakeTextPanel, type FakeTextPanelKind } from "../../../src/testContracts/fakeTextPanel";
import { FakeUsbDevice } from "../../../src/testContracts/fakeUsbDevice";
import { ConnectionLifecycle, type DisplayState } from "../engine/connectionLifecycle";
import { createDisplayLinks } from "./displayLinks";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const KINDS: readonly FakeTextPanelKind[] = ["thermaltake", "coolerMaster", "aigo"];

/** The protocol of each display, as the problem report names it. */
const PROTOCOL: Readonly<Record<FakeTextPanelKind, string>> = {
  thermaltake: "thermaltake",
  coolerMaster: "coolerMaster",
  aigo: "aigo",
};

/**
 * A server with one of the three text panels on its USB bus.
 * @param kind which display
 * @param behave how the panel behaves; the tests change it with `behave`
 * @returns the parts, and the devices on the bus, which a test may change
 */
function setup(kind: FakeTextPanelKind, behave: Parameters<FakeTextPanel["behave"]>[0] = {}) {
  const panel = new FakeTextPanel(kind, behave);
  const bus: UsbDeviceLike[] = [panel.usb()];
  const gate = new HandshakeGate();
  const facts = new ConnectionFacts(() => 0);
  const linkWarn = vi.fn();
  const links = createDisplayLinks({
    target: { kind: "auto" },
    rtscts: false,
    resetOnStartup: false,
    portFactory: () => {
      throw new Error("No serial port here.");
    },
    runProgram: async () => 0,
    sysfs: { list: () => [], readText: () => null, exists: () => false, realpath: () => null },
    usbDevices: async () => [...bus],
    model: () => "auto",
    gate,
    facts,
    pngFs: { writeFile: async () => undefined, rename: async () => undefined },
    simulatedFile: "",
    log: { info: () => undefined, warn: linkWarn },
  });
  const states: DisplayState[] = [];
  const log = { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
  const lifecycle = new ConnectionLifecycle({
    allowAgain: () => gate.allowAgain(),
    openLink: links.openLink,
    settings: () => ({ brightness: 60, orientation: Orientation.LANDSCAPE, ledColor: OFF }),
    resetOnStartup: false,
    onConnected: vi.fn(),
    onDisconnected: async () => undefined,
    onState: (state) => states.push(state),
    facts,
    log,
    random: () => 0,
  });
  return { panel, bus, gate, links, facts, lifecycle, states, log, linkWarn };
}

/**
 * Stop a lifecycle.
 * @param lifecycle the lifecycle
 */
async function stop(lifecycle: ConnectionLifecycle): Promise<void> {
  const stopped = lifecycle.stop();
  await vi.advanceTimersByTimeAsync(1000);
  await stopped;
}

describe.each(KINDS)("a %s display in the server", (kind) => {
  it("is started with the commands of its source, and shows as a HID display", async () => {
    const { panel, facts, lifecycle } = setup(kind);
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lifecycle.current).toBe("connected");
    expect(facts.snapshot().display).toMatchObject({ way: "hid", protocol: PROTOCOL[kind] });
    expect(facts.snapshot().seen).toEqual([expect.objectContaining({ way: "hid", verdict: "used" })]);
    expect(panel.sent.map(({ name }) => name)).toEqual(
      kind === "thermaltake"
        ? ["POST conn 1", "POST realtimeDisplay 1", "POST brightness 1"]
        : kind === "coolerMaster"
          ? ["POST realtimeDisplay 1"]
          : ["POST power 1", "POST conn 1", "STATE all 1", "POST realtimeDisplay 1"],
    );
    await stop(lifecycle);
    // The reports of the reports: the tests of the driver hold what every command says.
    expect(panel.frames).toHaveLength(kind === "coolerMaster" ? 1 : 0);
  });

  it("recovers from a connection that failed once", async () => {
    const { panel, lifecycle, states } = setup(kind, { deafFor: 99 });
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(30_000);
    if (kind === "coolerMaster") {
      // Its source goes on without any answer.
      expect(lifecycle.current).toBe("connected");
      await stop(lifecycle);
      return;
    }
    expect(lifecycle.current).toBe("notResponding");
    panel.behave({});
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lifecycle.current).toBe("connected");
    expect(states).toContain("notResponding");
    await stop(lifecycle);
  });
});

describe("the AIGO display in the server", () => {
  it("is taken although the identity is not sure, because its product names AIGO", async () => {
    const { panel, gate, facts, lifecycle } = setup("aigo");
    // Another display was in use before: AIGO is greeted anyway, its greeting cannot hurt it.
    gate.connected(OTHER_DISPLAY);
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lifecycle.current).toBe("connected");
    expect(panel.sent.map(({ name }) => name)).toContain("POST conn 1");
    expect(facts.snapshot().seen).toEqual([expect.objectContaining({ verdict: "used" })]);
    await stop(lifecycle);
  });
});

describe("a device with the IDs of AIGO that is no AIGO", () => {
  it("is left alone", async () => {
    const gadget = Object.assign(new FakeUsbDevice(), {
      vendorId: 0x1d6b,
      productId: 0x0103,
      productName: "Linux Gadget",
    });
    const bus: UsbDeviceLike[] = [gadget];
    const gate = new HandshakeGate();
    const facts = new ConnectionFacts(() => 0);
    const links = createDisplayLinks({
      target: { kind: "auto" },
      rtscts: false,
      resetOnStartup: false,
      portFactory: () => {
        throw new Error("No serial port here.");
      },
      runProgram: async () => 0,
      sysfs: { list: () => [], readText: () => null, exists: () => false, realpath: () => null },
      usbDevices: async () => [...bus],
      model: () => "auto",
      gate,
      facts,
      pngFs: { writeFile: async () => undefined, rename: async () => undefined },
      simulatedFile: "",
      log: { info: vi.fn(), warn: vi.fn() },
    });
    await expect(links.openLink(() => undefined)).rejects.toMatchObject({ name: "DeviceMissingError" });
    expect(gadget.opened).toBe(false);
    expect(facts.snapshot().seen).toEqual([expect.objectContaining({ verdict: "ignored" })]);
  });

  it("is taken where its product names AIGO", async () => {
    const panel = new FakeTextPanel("aigo");
    const bus: UsbDeviceLike[] = [panel.usb()];
    const gate = new HandshakeGate();
    const facts = new ConnectionFacts(() => 0);
    const links = createDisplayLinks({
      target: { kind: "auto" },
      rtscts: false,
      resetOnStartup: false,
      portFactory: () => {
        throw new Error("No serial port here.");
      },
      runProgram: async () => 0,
      sysfs: { list: () => [], readText: () => null, exists: () => false, realpath: () => null },
      usbDevices: async () => [...bus],
      model: () => "auto",
      gate,
      facts,
      pngFs: { writeFile: async () => undefined, rename: async () => undefined },
      simulatedFile: "",
      log: { info: vi.fn(), warn: vi.fn() },
    });
    const link = await links.openLink(() => undefined);
    const driver = link.createDriver();
    const started = driver.initSize();
    await vi.advanceTimersByTimeAsync(1000);
    await started;
    link.identified?.();
    expect(panel.sent.map(({ name }) => name)).toContain("POST conn 1");
    await link.close();
  });
});
