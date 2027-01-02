const OFF = [0, 0, 0] as const;

/** The Corsair LCD caps in the server: the links, the link to the device and the lifecycle together, with a fake cap. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import { HandshakeGate } from "../../../src/shared/display/handshakeGate";
import { Orientation, type PanelDriver } from "../../../src/shared/display/panelDriver";
import type { UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { decodeJpeg } from "../../../src/testContracts/jpegDecoder";
import { FakeCorsair, type FakeCorsairProductId } from "../../../src/testContracts/fakeCorsair";
import { ConnectionLifecycle } from "../engine/connectionLifecycle";
import { createDisplayLinks } from "./displayLinks";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const IDS: readonly FakeCorsairProductId[] = [0x0c39, 0x0c33, 0x0c4e, 0x0c43, 0x0c42, 0x0c55, 0x0c57];

/**
 * A server with one of the caps on its USB bus.
 * @param productId which cap
 * @returns the parts, and the devices on the bus, which a test may change
 */
function setup(productId: FakeCorsairProductId = 0x0c39) {
  const panel = new FakeCorsair(productId);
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
    log: { info: () => undefined, warn: vi.fn() },
  });
  const log = { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
  const onConnected = vi.fn<(lcd: PanelDriver) => void>();
  const lifecycle = new ConnectionLifecycle({
    allowAgain: () => gate.allowAgain(),
    openLink: links.openLink,
    settings: () => ({ brightness: 60, orientation: Orientation.LANDSCAPE, ledColor: OFF }),
    resetOnStartup: false,
    onConnected,
    onDisconnected: async () => undefined,
    onState: vi.fn(),
    facts,
    log,
    random: () => 0,
  });
  return { panel, bus, facts, lifecycle, onConnected };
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

describe.each(IDS)("a Corsair LCD cap (%i) in the server", (productId) => {
  it("is started without any command, and shows as a HID display", async () => {
    const { panel, facts, lifecycle } = setup(productId);
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lifecycle.current).toBe("connected");
    expect(facts.snapshot().display).toMatchObject({ way: "hid", protocol: "corsair" });
    expect(facts.snapshot().seen).toEqual([expect.objectContaining({ way: "hid", verdict: "used" })]);
    await stop(lifecycle);
    // No greeting, no start command: the black of the stop is the only picture, with the byte 2 of the model.
    const modes: Readonly<Record<number, number>> = {
      0x0c39: 0x40,
      0x0c33: 0x40,
      0x0c4e: 0x01,
      0x0c43: 0x01,
      0x0c42: 0x00,
      0x0c55: 0x00,
      0x0c57: 0x00,
    };
    expect(panel.received[0]!.subarray(0, 3)).toEqual(Uint8Array.of(0x02, 0x05, modes[productId]!));
  });

  it("is found again after it was unplugged once", async () => {
    const { panel, bus, lifecycle } = setup(productId);
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lifecycle.current).toBe("connected");
    bus.length = 0;
    await vi.advanceTimersByTimeAsync(120_000);
    bus.push(panel.usb());
    panel.plugIn();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lifecycle.current).toBe("connected");
    await stop(lifecycle);
  });
});

// The picture is a real JPEG of 480x480, which is slow with coverage.
describe("a picture on a Corsair LCD cap in the server", { timeout: 60_000 }, () => {
  it("goes out after the connect, and black after it when the server stops", async () => {
    const { panel, lifecycle, onConnected } = setup();
    lifecycle.start();
    await vi.advanceTimersByTimeAsync(10_000);
    const lcd = onConnected.mock.calls[0]![0];
    const sending = lcd.displayPilImage(new Uint8Array(480 * 480 * 4).fill(255));
    await vi.advanceTimersByTimeAsync(1000);
    await sending;
    /**
     * The middle pixel of a picture the cap got.
     * @param index which picture
     * @returns its brightness, 0 to 255
     */
    const middle = (index: number) => decodeJpeg(panel.frames[index]!.jpeg).luma[240 * 480 + 240]!;
    // White, darkened by the brightness of 60 % in the settings: 255 * 0.6 ** (1 / 2.2) is 202.
    expect(panel.frames).toHaveLength(1);
    expect(middle(0)).toBeCloseTo(202, 0);
    await stop(lifecycle);
    expect(panel.frames).toHaveLength(2);
    expect(middle(1)).toBeLessThan(5);
  });
});

describe("the reports the server refuses to write", () => {
  it("writes nothing but the picture reports, and no feature report at all", async () => {
    const panel = new FakeCorsair(0x0c39);
    const device = panel.usb();
    // The feature reports of the sources go out as control transfers; the link has none of them.
    expect(Object.keys(device)).not.toContain("controlTransferOut");
    await expect(
      (
        device as unknown as { transferOut: (endpoint: number, data: Uint8Array) => Promise<unknown> }
      ).transferOut(1, Uint8Array.from([0x07, ...new Uint8Array(1023)])),
    ).rejects.toThrow();
    await expect(
      (
        device as unknown as { transferOut: (endpoint: number, data: Uint8Array) => Promise<unknown> }
      ).transferOut(1, Uint8Array.from([0x03, 0x0b, ...new Uint8Array(1022)])),
    ).rejects.toThrow();
    expect(panel.reports).toBe(0);
  });
});
