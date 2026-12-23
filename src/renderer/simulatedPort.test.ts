import { describe, expect, it, vi } from "vitest";
import type { PortInfoLike } from "../shared/display/deviceMatcher";
import {
  SIMULATED_DISPLAYS,
  simulatedDisplayOf,
  simulatedSerialNumber,
} from "../shared/display/simulatedDisplay";
import { simulatedPorts } from "./simulatedPort";

/**
 * The simulated port of one panel.
 * @param index the position in SIMULATED_DISPLAYS
 * @returns the port
 */
function portAt(index: number): SerialPort {
  return simulatedPorts()[index]!;
}

describe("simulatedPorts", () => {
  it("has one port per simulated panel, the same objects every time", () => {
    expect(simulatedPorts()).toHaveLength(SIMULATED_DISPLAYS.length);
    expect(simulatedPorts()).toBe(simulatedPorts());
  });

  it("reports the serial number that names its panel", () => {
    SIMULATED_DISPLAYS.forEach((display, index) => {
      expect((portAt(index).getInfo() as PortInfoLike).serialNumber).toBe(simulatedSerialNumber(display));
      expect(simulatedDisplayOf(portAt(index))).toBe(display);
    });
  });

  it("has no streams before it is opened and none after it is closed", async () => {
    const port = portAt(0);
    expect(port.writable).toBeNull();
    expect(port.readable).toBeNull();
    await port.open({ baudRate: 115200 });
    expect(port.writable).not.toBeNull();
    expect(port.readable).not.toBeNull();
    await port.close();
    expect(port.writable).toBeNull();
    expect(port.readable).toBeNull();
  });

  it("takes everything written to it", async () => {
    const port = portAt(1);
    await port.open({ baudRate: 115200 });
    const writer = port.writable!.getWriter();
    await expect(writer.write(new Uint8Array(1_000))).resolves.toBeUndefined();
    writer.releaseLock();
    await port.close();
  });

  it("hands out a new stream once the writer was closed, like a drain needs", async () => {
    const port = portAt(1);
    await port.open({ baudRate: 115200 });
    const first = port.writable!;
    await first.getWriter().close();
    const next = port.writable;
    expect(next).not.toBeNull();
    expect(next).not.toBe(first);
    await next!.getWriter().write(new Uint8Array(4));
    await port.close();
  });

  it("does not hand out a stream when the writer is closed after the port", async () => {
    const port = portAt(2);
    await port.open({ baudRate: 115200 });
    const stream = port.writable!;
    const writer = stream.getWriter();
    await port.close();
    await writer.close();
    expect(port.writable).toBeNull();
  });

  it("never delivers data and ends its reader when it is cancelled", async () => {
    const port = portAt(0);
    await port.open({ baudRate: 115200 });
    const reader = port.readable!.getReader();
    const pending = reader.read();
    await reader.cancel();
    await expect(pending).resolves.toMatchObject({ done: true });
    await port.close();
  });

  it("opens again after it was closed", async () => {
    const port = portAt(0);
    await port.open({ baudRate: 115200 });
    await port.close();
    await port.open({ baudRate: 115200 });
    expect(port.writable).not.toBeNull();
    expect(port.readable).not.toBeNull();
    await port.close();
  });

  it("takes and releases the disconnect listener of a session", () => {
    const port = portAt(0);
    const listener = vi.fn();
    expect(() => {
      port.addEventListener("disconnect", listener);
      port.removeEventListener("disconnect", listener);
    }).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("simulatedPorts of a freshly loaded module", () => {
  it("takes writes, hands out a new stream after a drain and works again after a close", async () => {
    // The ports are cached per module; a fresh module builds its own, so nothing depends on earlier tests.
    vi.resetModules();
    const fresh = await import("./simulatedPort");
    const port = fresh.simulatedPorts()[0]!;
    await port.open({ baudRate: 115200 });
    const first = port.writable!;
    expect(first).toBeInstanceOf(WritableStream);
    await first.getWriter().close();
    const second = port.writable!;
    expect(second).toBeInstanceOf(WritableStream);
    expect(second).not.toBe(first);
    await expect(second.getWriter().write(new Uint8Array(8))).resolves.toBeUndefined();
    await port.close();
    expect(port.writable).toBeNull();
  });
});
