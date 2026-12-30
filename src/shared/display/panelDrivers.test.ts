import { HandshakeGate } from "./handshakeGate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakePort } from "../../testContracts/fakePort";
import { createSerialDriver, createHidDriver, createUsbDriver } from "./panelDrivers";
import type { SerialProtocol } from "./panelModels";
import { FakeBeadaPanel } from "../../testContracts/fakeBeadaPanel";
import { TURING_USB_MODELS } from "./usb/turingUsbModels";
import { UsbBulkLink } from "./usb/usbBulkLink";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const overhead = (protocol: SerialProtocol) =>
  createSerialDriver({ protocol }, new FakePort()).capabilities.rectOverheadBytes;

describe("createSerialDriver", () => {
  it("speaks another protocol for each kind of display, and drains every write", async () => {
    const commands = new Set<string>();
    const protocols: SerialProtocol[] = ["revA", "revB", "revC", "revD", "weAct"];
    for (const protocol of protocols) {
      const port = new FakePort();
      const sent = createSerialDriver({ protocol }, port).setBrightness(50);
      await vi.runAllTimersAsync();
      await sent;
      expect(port.drains).toBe(port.writes.length);
      commands.add([...port.take()].join());
    }
    expect(commands.size).toBe(protocols.length);
    expect(commands.has("")).toBe(false);
  });

  it.each([
    ["revA", { dimming: true, reset: true, partial: true }],
    // It only knows whether it dims once it was asked.
    ["revB", { dimming: false, reset: false, partial: true }],
    ["revC", { dimming: true, reset: false, partial: true }],
    ["revD", { dimming: true, reset: false, partial: true }],
    ["weAct", { dimming: true, reset: false, partial: true }],
  ] satisfies [SerialProtocol, object][])("says what a %s display can do", (protocol, abilities) => {
    expect(createSerialDriver({ protocol }, new FakePort()).capabilities).toMatchObject(abilities);
  });

  it("knows a simulated display as round, and no other of that protocol", () => {
    const size = { width: 480, height: 480 };
    const round = createSerialDriver({ protocol: "revA", size, round: true }, new FakePort());
    const plain = createSerialDriver({ protocol: "revA", size }, new FakePort());
    expect(round.capabilities).toEqual({ ...plain.capabilities, round: true });
    expect(plain.capabilities).not.toHaveProperty("round");
  });

  it.each(["revA", "revB", "revC", "revD", "weAct"] satisfies SerialProtocol[])(
    "sends no brightness outside of 0 to 100 (%s)",
    async (protocol) => {
      const port = new FakePort();
      const driver = createSerialDriver({ protocol }, port);
      for (const level of [-1, 101]) {
        await expect((async () => driver.setBrightness(level))()).rejects.toThrow(/brightness/i);
      }
      expect(port.writes).toEqual([]);
    },
  );

  it("counts what a rectangle costs besides its pixels", () => {
    // The command and 50 ms at the 160 bytes a panel takes per millisecond.
    expect(overhead("revB")).toBe(10 + 50 * 160);
    // The command, the end of the data and the question after it, a block of 250 bytes each.
    expect(overhead("revC")).toBe(750);
  });

  it.each(["revA", "revC"] satisfies SerialProtocol[])("hands on the size that is known (%s)", (protocol) => {
    const size = { width: 480, height: 1920 };
    expect(createSerialDriver({ protocol, size }, new FakePort()).getPortraitSize()).toEqual(size);
  });
});

describe("createUsbDriver", () => {
  it("takes the size from the model", () => {
    const link = { write: async () => undefined, read: async () => null, channel: () => null };
    const driver = createUsbDriver({ protocol: "turingUsb", model: TURING_USB_MODELS.get(0x0088)! }, link);
    expect(driver.getPortraitSize()).toEqual({ width: 480, height: 1920 });
    expect(driver.capabilities).toMatchObject({ dimming: true, reset: false, partial: false });
    expect(() => driver.setBrightness(101)).toThrow();
  });

  it("asks a BeadaPanel for its size", async () => {
    const link = await UsbBulkLink.open(new FakeBeadaPanel({ width: 1280, height: 480 }));
    const size = createUsbDriver({ protocol: "beadaPanel" }, link).initSize();
    await vi.runAllTimersAsync();
    expect(await size).toEqual({ width: 480, height: 1280 });
  });
});

describe("createHidDriver", () => {
  it("builds the driver of the Trofeo, which repeats its picture", () => {
    const driver = createHidDriver(
      { protocol: "trofeo", unsure: true },
      { closed: false } as never,
      new HandshakeGate(),
    );
    expect(driver.capabilities).toMatchObject({ pixelFormat: "rgba", dimming: true, resendMs: 500 });
    expect(driver.getPortraitSize()).toEqual({ width: 480, height: 1280 });
  });

  it.each([
    ["thermaltake", 540, 1110, 2000],
    ["coolerMaster", 480, 960, 2000],
    ["aigo", 462, 1920, 2500],
  ] as const)("builds the driver of the %s display", (protocol, width, height, resendMs) => {
    const driver = createHidDriver({ protocol }, { closed: false } as never, new HandshakeGate());
    expect(driver.getPortraitSize()).toEqual({ width, height });
    expect(driver.capabilities).toMatchObject({
      resendMs,
      reset: false,
      partial: false,
      pixelFormat: "rgba",
    });
  });

  it("builds the driver of the Corsair LCD caps, which repeat their picture", () => {
    const driver = createHidDriver(
      { protocol: "corsair", model: { usbProductId: 0x0c39, mode: 0x40 } },
      { closed: false } as never,
      new HandshakeGate(),
    );
    expect(driver.getPortraitSize()).toEqual({ width: 480, height: 480 });
    expect(driver.capabilities).toMatchObject({
      resendMs: 1000,
      reset: false,
      partial: false,
      pixelFormat: "rgba",
      round: true,
    });
  });
});
