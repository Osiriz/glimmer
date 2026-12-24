import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FatalSerialError } from "../../../src/shared/display/serialErrors";
import { BAUD_RATE, NodeSerialLink } from "./nodeSerialLink";
import type { NodePort, NodePortOptions } from "./nodeSerialLink";
import { DeviceMissingError, PortLockedError } from "./serialErrorMap";
import { SERIAL_WRITER_CONTRACT } from "../../../src/testContracts/serialWriterContract";

type Callback = (error: Error | null | undefined) => void;

/** A port factory that fails like node-serialport for a missing device. */
function throwingFactory(): never {
  throw new Error("Error: No such file or directory, cannot open /dev/ttyACM9");
}

/** A port whose operations wait for an answer from the test. */
class FakePort implements NodePort {
  isOpen = false;
  readonly calls: { op: string; data?: Buffer; callback: Callback }[] = [];
  readonly listeners: Record<string, ((arg?: unknown) => void)[]> = {};

  open(callback: Callback): void {
    this.calls.push({ op: "open", callback });
  }

  write(data: Buffer, callback: Callback): boolean {
    this.calls.push({ op: "write", data, callback });
    return true;
  }

  drain(callback: Callback): void {
    this.calls.push({ op: "drain", callback });
  }

  close(callback: Callback): void {
    this.calls.push({ op: "close", callback });
  }

  on(event: string, listener: (arg: never) => void): this {
    (this.listeners[event] ??= []).push(listener as (arg?: unknown) => void);
    return this;
  }

  emit(event: string, arg?: unknown): void {
    for (const listener of this.listeners[event] ?? []) listener(arg);
  }

  /**
   * Answer the last call of an operation.
   * @param op the operation
   * @param error the error to report, none for success
   */
  answer(op: string, error: Error | null = null): void {
    const call = this.calls.toReversed().find((entry) => entry.op === op);
    if (op === "open" && !error) this.isOpen = true;
    if (op === "close" && !error) this.isOpen = false;
    call?.callback(error);
  }
}

let port: FakePort;
let created: NodePortOptions[];
const onLost = vi.fn();
const factory = (options: NodePortOptions): FakePort => {
  created.push(options);
  return port;
};

/**
 * Open a link and answer the open.
 * @param rtscts the flow control
 * @returns the link
 */
async function openLink(rtscts = true): Promise<NodeSerialLink> {
  const opening = NodeSerialLink.open(factory, { path: "/dev/ttyACM0", rtscts, onLost });
  port.answer("open");
  return opening;
}

beforeEach(() => {
  vi.useFakeTimers();
  port = new FakePort();
  created = [];
  onLost.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("listen", () => {
  it("hands over what the panel sends until it is ended", async () => {
    const link = await openLink();
    const onData = vi.fn();
    port.emit("data", Buffer.from([9]));
    const end = link.listen(onData);
    port.emit("data", Buffer.from([2, 2]));
    end();
    port.emit("data", Buffer.from([3]));
    expect(onData.mock.calls).toEqual([[Buffer.from([2, 2])]]);
  });
});

describe("the serial writer (contract shared with the app)", () => {
  it.each(SERIAL_WRITER_CONTRACT)("$name", async ({ check }) => {
    const writer = await openLink();
    const received: number[] = [];
    let stalled = false;
    vi.spyOn(port, "write").mockImplementation((data, callback) => {
      // node-serialport never calls back while the device holds the flow control.
      if (stalled) return true;
      received.push(...data);
      callback(null);
      return true;
    });
    vi.spyOn(port, "drain").mockImplementation((callback) => callback(null));
    await check({
      writer,
      received: () => received,
      stall: () => {
        stalled = true;
      },
      unplug: () => {
        port.isOpen = false;
        port.emit("close", Object.assign(new Error("bad file descriptor"), { disconnected: true }));
      },
      advance: (ms) => vi.advanceTimersByTimeAsync(ms),
    });
  });
});

describe("opening", () => {
  it("opens the path at 115200 baud with an exclusive lock and the chosen flow control", async () => {
    const link = await openLink(false);
    expect(created).toEqual([
      { path: "/dev/ttyACM0", baudRate: BAUD_RATE, rtscts: false, lock: true, autoOpen: false },
    ]);
    expect(link.isOpen).toBe(true);
  });

  it("maps the reason an open failed", async () => {
    const opening = NodeSerialLink.open(factory, { path: "/dev/ttyACM0", rtscts: true, onLost });
    port.answer("open", new Error("Error Resource temporarily unavailable Cannot lock port"));
    await expect(opening).rejects.toBeInstanceOf(PortLockedError);
  });

  it("maps an error the constructor throws", async () => {
    await expect(
      NodeSerialLink.open(throwingFactory, { path: "/dev/ttyACM9", rtscts: true, onLost }),
    ).rejects.toBeInstanceOf(DeviceMissingError);
  });

  it("gives up an open that never calls back", async () => {
    const opening = NodeSerialLink.open(factory, {
      path: "/dev/ttyACM0",
      rtscts: true,
      onLost,
      timeoutMs: 100,
    });
    const outcome = expect(opening).rejects.toBeInstanceOf(FatalSerialError);
    await vi.advanceTimersByTimeAsync(100);
    await outcome;
  });
});

describe("writing", () => {
  it("writes the bytes as a Buffer view and resolves when the binding accepted them", async () => {
    const link = await openLink();
    const data = new Uint8Array([1, 2, 3, 4]).subarray(1, 3);
    const writing = link.write(data);
    port.answer("write");
    await expect(writing).resolves.toBeUndefined();
    expect([...port.calls.find((call) => call.op === "write")!.data!]).toEqual([2, 3]);
  });

  it("drains and maps a failed write or drain", async () => {
    const link = await openLink();
    const draining = link.drain();
    port.answer("drain");
    await expect(draining).resolves.toBeUndefined();
    const writing = link.write(new Uint8Array(1));
    port.answer("write", Object.assign(new Error("EIO: i/o error, write"), { code: "EIO" }));
    await expect(writing).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("gives up a write or a drain that never calls back (a port closed meanwhile)", async () => {
    const link = await openLink();
    const writing = expect(link.write(new Uint8Array(1))).rejects.toThrow("timed out");
    const draining = expect(link.drain()).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(5000);
    await writing;
    await draining;
  });

  it("names the operation that timed out, so the log tells an open, a write and a drain apart", async () => {
    const opening = NodeSerialLink.open(factory, {
      path: "/dev/ttyACM0",
      rtscts: true,
      onLost,
      timeoutMs: 50,
    });
    const openOutcome = expect(opening).rejects.toThrow(/open/i);
    await vi.advanceTimersByTimeAsync(50);
    await openOutcome;

    const link = await openLink();
    const writing = expect(link.write(new Uint8Array(1))).rejects.toThrow(/write/i);
    const draining = expect(link.drain()).rejects.toThrow(/drain/i);
    await vi.advanceTimersByTimeAsync(5000);
    await writing;
    await draining;
  });

  it("ignores a callback that arrives after the time limit", async () => {
    const link = await openLink();
    const writing = link.write(new Uint8Array(1));
    const outcome = expect(writing).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(5000);
    port.answer("write");
    await outcome;
  });

  it("leaves no time limit running once an operation has answered", async () => {
    const link = await openLink();
    expect(vi.getTimerCount()).toBe(0);
    const writing = link.write(new Uint8Array(1));
    expect(vi.getTimerCount()).toBe(1);
    port.answer("write");
    await writing;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refuses to write or drain when the port is not open, without touching the binding", async () => {
    const link = await openLink();
    port.isOpen = false;
    await expect(link.write(new Uint8Array(1))).rejects.toBeInstanceOf(FatalSerialError);
    await expect(link.drain()).rejects.toBeInstanceOf(FatalSerialError);
    await expect(link.write(new Uint8Array(1))).rejects.toThrow(/not open/i);
    await expect(link.drain()).rejects.toThrow(/not open/i);
    expect(port.calls.filter((call) => call.op !== "open")).toEqual([]);
  });
});

describe("losing the port", () => {
  it("reports an unplug once, mapped, and refuses writes afterwards", async () => {
    const link = await openLink();
    port.emit("error", Object.assign(new Error("EIO: i/o error, write"), { code: "EIO" }));
    port.emit("close", Object.assign(new Error("EIO: i/o error, write"), { disconnected: true }));
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onLost.mock.calls[0]![0]).toBeInstanceOf(FatalSerialError);
    expect(link.isOpen).toBe(false);
    await expect(link.write(new Uint8Array(1))).rejects.toBeInstanceOf(FatalSerialError);
  });

  it("reports a close without an error as a loss too", async () => {
    await openLink();
    port.emit("close");
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onLost.mock.calls[0]![0].message).toMatch(/closed/i);
  });

  it("reports an error event without a close, mapped", async () => {
    await openLink();
    port.emit("error", Object.assign(new Error("No such device or address"), { code: "ENXIO" }));
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onLost.mock.calls[0]![0]).toBeInstanceOf(DeviceMissingError);
  });

  it("maps the error a close event carries instead of replacing it", async () => {
    await openLink();
    port.emit("close", Object.assign(new Error("No such device or address"), { disconnected: true }));
    expect(onLost.mock.calls[0]![0]).toBeInstanceOf(DeviceMissingError);
  });

  it("does not report its own close", async () => {
    const link = await openLink();
    const closing = link.close();
    port.answer("close");
    port.emit("close");
    await closing;
    expect(onLost).not.toHaveBeenCalled();
    expect(link.isOpen).toBe(false);
  });
});

describe("closing", () => {
  it("closes once and ignores a failing or hanging close", async () => {
    const link = await openLink();
    const closing = link.close();
    await link.close();
    port.answer("close", new Error("gone"));
    await expect(closing).resolves.toBeUndefined();
    expect(port.calls.filter((call) => call.op === "close")).toHaveLength(1);

    port = new FakePort();
    const hanging = await openLink();
    const outcome = hanging.close();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(outcome).resolves.toBeUndefined();
  });

  it("does not call the binding to close a port that is no longer open", async () => {
    const link = await openLink();
    port.isOpen = false;
    await link.close();
    expect(port.calls.filter((call) => call.op === "close")).toEqual([]);
  });
});
