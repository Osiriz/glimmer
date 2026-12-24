import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakePort } from "../../testContracts/fakePort";
import { createSerialDriver, createUsbDriver } from "./panelDrivers";
import type { SerialProtocol } from "./panelModels";
import { TURING_USB_MODELS } from "./usb/turingUsbModels";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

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

  it.each(["revA", "revC"] satisfies SerialProtocol[])("hands on the size that is known (%s)", (protocol) => {
    const size = { width: 480, height: 1920 };
    expect(createSerialDriver({ protocol, size }, new FakePort()).getPortraitSize()).toEqual(size);
  });
});

describe("createUsbDriver", () => {
  it("takes the size from the model", () => {
    const link = { write: async () => undefined, read: async () => null };
    const driver = createUsbDriver(TURING_USB_MODELS.get(0x0088)!, link);
    expect(driver.getPortraitSize()).toEqual({ width: 480, height: 1920 });
    expect(driver.capabilities.partial).toBe(false);
  });
});
