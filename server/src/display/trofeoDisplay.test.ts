const OFF = [0, 0, 0] as const;

/** The Trofeo Vision in the server: the links, the link to the device and the lifecycle together, with a fake panel. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import { HandshakeGate, OTHER_DISPLAY } from "../../../src/shared/display/handshakeGate";
import { Orientation } from "../../../src/shared/display/panelDriver";
import type { UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { TROFEO_KEY } from "../../../src/shared/display/usb/trofeo";
import { FakeTrofeo, type FakeTrofeoOptions } from "../../../src/testContracts/fakeTrofeo";
import { FakeUsbDevice } from "../../../src/testContracts/fakeUsbDevice";
import { ConnectionLifecycle, type DisplayState } from "../engine/connectionLifecycle";
import { createDisplayLinks } from "./displayLinks";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/**
 * A server with a Trofeo Vision on its USB bus.
 * @param options how the panel behaves
 * @returns the parts, and the devices on the bus, which a test may change
 */
function setup(options: FakeTrofeoOptions = {}) {
  const panel = new FakeTrofeo(options);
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

describe("a Trofeo Vision in the server", () => {
  it("is greeted, shows as a HID display and goes black on stop", async () => {
    const { panel, facts, lifecycle } = setup();
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lifecycle.current).toBe("connected");
    expect(facts.snapshot().display).toMatchObject({ way: "hid", protocol: "trofeo" });
    expect(facts.snapshot().seen).toEqual([expect.objectContaining({ way: "hid", verdict: "used" })]);
    await stop(lifecycle);
    expect(panel.frames).toHaveLength(1);
  });

  it("gets three greetings and then none, over every retry and enumeration, until the model changes", async () => {
    const { panel, bus, lifecycle, facts, log } = setup({ deafFor: 3 });
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lifecycle.current).toBe("unrecognised");
    bus[0] = panel.usb();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(panel.greetings).toBe(3);
    expect(facts.snapshot().connection.lastFailure?.code).toBe("unrecognised");
    expect(log.warn).toHaveBeenCalledTimes(1);
    await stop(lifecycle);
  });

  it("is asked again once the gate allows it and the model changes", async () => {
    const { panel, gate, lifecycle } = setup({ deafFor: 3 });
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(30_000);
    gate.allowAgain();
    lifecycle.changeModel();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(panel.greetings).toBe(4);
    expect(lifecycle.current).toBe("connected");
    await stop(lifecycle);
  });

  it("leaves a blocked display closed, but still finds another one", async () => {
    const { panel, bus, gate, links } = setup();
    gate.failed(TROFEO_KEY);
    const opened = vi.spyOn(bus[0]!, "open");
    await expect(links.openLink(() => undefined)).rejects.toMatchObject({ name: "UnrecognisedDisplayError" });
    expect(opened).not.toHaveBeenCalled();
    bus.push(new FakeUsbDevice());
    const link = await links.openLink(() => undefined);
    expect(link.cancel).toBeUndefined();
    expect(panel.blocks).toBe(0);
    await link.close();
  });

  it("does not take the place of another display that was in use, and says so once", async () => {
    const { panel, bus, gate, lifecycle, linkWarn } = setup();
    gate.connected(OTHER_DISPLAY);
    expect(bus).toHaveLength(1);
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(panel.blocks).toBe(0);
    expect(lifecycle.current).toBe("missing");
    expect(linkWarn).toHaveBeenCalledTimes(1);
    // Picking a model lifts it.
    gate.allowAgain();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lifecycle.current).toBe("connected");
    expect(panel.greetings).toBe(1);
    await stop(lifecycle);
  });

  it("is not greeted while the display in use is away for its reset", async () => {
    const { bus, links, gate, panel } = setup();
    bus.unshift(new FakeUsbDevice());
    const link = await links.openLink(() => undefined);
    link.identified?.();
    await link.close();
    bus.shift();
    await expect(links.openLink(() => undefined)).rejects.toMatchObject({ name: "DeviceMissingError" });
    expect(panel.blocks).toBe(0);
    gate.allowAgain();
    const own = await links.openLink(() => undefined);
    own.identified?.();
    expect(gate.otherInUse(TROFEO_KEY)).toBe(false);
    await own.close();
  });

  it("asks again at once when a model was picked while the greeting ran", async () => {
    const { panel, gate, lifecycle, states, log } = setup({ deafFor: 3 });
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(panel.greetings).toBeGreaterThan(0);
    gate.allowAgain();
    lifecycle.changeModel();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lifecycle.current).toBe("connected");
    expect(panel.greetings).toBe(4);
    expect(states).not.toContain("unrecognised");
    expect(log.warn).not.toHaveBeenCalled();
    await stop(lifecycle);
  });

  it("is retried after an earlier success", async () => {
    const { panel, bus, lifecycle } = setup();
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(10_000);
    panel.behave({ deafFor: 99 });
    bus.length = 0;
    await vi.advanceTimersByTimeAsync(5000);
    bus.push(panel.usb());
    await vi.advanceTimersByTimeAsync(120_000);
    expect(panel.greetings).toBeGreaterThan(7);
    expect(lifecycle.current).toBe("notResponding");
    await stop(lifecycle);
  });

  it.each([
    ["listens", 1000, 0],
    ["waits for a reply", 3500, 1],
  ])("ends a stop while it %s, and sends nothing after it", async (_name, after, blocks) => {
    const { panel, lifecycle } = setup({ deafFor: 99 });
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(after);
    await stop(lifecycle);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(panel.blocks).toBe(blocks);
    expect(lifecycle.current).toBe("stopped");
  });

  it("stops also when the device cannot be given back", async () => {
    const { panel, bus, lifecycle } = setup({ deafFor: 99 });
    bus[0]!.close = async () => Promise.reject(new Error("gone"));
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(1000);
    await stop(lifecycle);
    expect(panel.blocks).toBe(0);
  });

  it("is not greeted when the stop comes while it is opened", async () => {
    const { panel, lifecycle } = setup();
    lifecycle.start();
    await lifecycle.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(panel.blocks).toBe(0);
  });
});
