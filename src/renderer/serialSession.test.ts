import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./scene", () => ({ transferFrame: vi.fn(), setDisplaySize: vi.fn(), setCapabilities: vi.fn() }));
vi.mock("./settings", () => ({ updateMeta: vi.fn() }));

import { TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { Cmd } from "../shared/display/drivers/lcdRevA";
import { SIMULATED_DISPLAYS, simulatedSerialNumber } from "../shared/display/simulatedDisplay";
import { BAUDRATE } from "./constants";
import { outage } from "./connectionOutage";
import { logger } from "./elements";
import { setCapabilities, setDisplaySize, transferFrame } from "./scene";
import {
  FatalSerialError,
  PortOpenError,
  UnsupportedDisplayError,
  UsbOpenError,
} from "../shared/display/serialErrors";
import { FakeBeadaPanel } from "../testContracts/fakeBeadaPanel";
import { FakeUsbDevice } from "../testContracts/fakeUsbDevice";
import { HidPort, UsbPort } from "./displayPorts";
import { FakeTrofeo } from "../testContracts/fakeTrofeo";
import { connectionFacts } from "./connectionFacts";
import { attachDisconnectListener, closeSession, createSerialWriter, openSession } from "./serialSession";
import { SERIAL_WRITE_TIMEOUT_MS } from "./displayPorts";
import { updateMeta } from "./settings";
import { sessionStreams } from "./serialSession";
import { state } from "./state";
import { SERIAL_WRITER_CONTRACT } from "../testContracts/serialWriterContract";

interface FakePortOptions {
  /** The first N open() calls reject because the port is still open (InvalidStateError). */
  alreadyOpen?: number;
  /** open() never settles (a driver that does not answer). */
  openHangs?: boolean;
  /** The first N open() calls reject (hardware flow control unsupported). */
  readonly failOpens?: number;
  readonly withoutWritable?: boolean;
  readonly withoutReadable?: boolean;
  /** The port hands out no new writable after the first one was closed. */
  readonly noWritableAfterClose?: boolean;
  /** The USB serial number the port reports. */
  readonly serialNumber?: string;
  /** The byte the panel repeats as the answer to HELLO (default: 1, a 3.5"); null: it stays silent. */
  readonly answer?: number | null;
}

/**
 * A Web Serial port on real streams: what the app writes ends up in `written`,
 * what the "device" sends is pushed with `send()`.
 * @param options which parts of the port are missing or failing
 * @returns the port and the handles a test needs
 */
function fakePort(options: FakePortOptions = {}) {
  const written: Uint8Array[] = [];
  let stalled = false;
  let writable: WritableStream<Uint8Array> | null = null;
  let writableController: WritableStreamDefaultController | null = null;
  const newWritable = (): WritableStream<Uint8Array> =>
    new WritableStream<Uint8Array>({
      start(controller) {
        writableController = controller;
      },
      write(chunk) {
        // A stalled panel (flow control held) never takes the data: the write never settles.
        if (stalled) return new Promise<void>(() => undefined);
        written.push(chunk);
        const answer = options.answer === undefined ? 1 : options.answer;
        if (answer !== null && chunk.every((byte) => byte === Cmd.HELLO)) {
          readableController?.enqueue(new Uint8Array(6).fill(answer));
        }
        return undefined;
      },
      close() {
        // Like the real port after a drain: a closed writer is replaced by a fresh stream (or by none).
        writable = options.noWritableAfterClose ? null : newWritable();
      },
    });
  writable = newWritable();
  let readableController: ReadableStreamDefaultController<Uint8Array> | null = null;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      readableController = controller;
    },
  });
  let opensLeftToFail = options.failOpens ?? 0;
  let opensStillOpen = options.alreadyOpen ?? 0;
  const target = new EventTarget();
  const port = {
    open: vi.fn((): Promise<void> => {
      if (options.openHangs) return new Promise<void>(() => undefined);
      if (opensStillOpen > 0) {
        opensStillOpen--;
        return Promise.reject(new DOMException("The port is already open.", "InvalidStateError"));
      }
      if (opensLeftToFail > 0) {
        opensLeftToFail--;
        return Promise.reject(new Error("no hardware flow control"));
      }
      return Promise.resolve();
    }),
    close: vi.fn(() => Promise.resolve()),
    addEventListener: vi.fn(target.addEventListener.bind(target)),
    removeEventListener: vi.fn(target.removeEventListener.bind(target)),
    getInfo: () => ({
      usbVendorId: 0x1a86,
      usbProductId: 0x5722,
      ...(options.serialNumber === undefined ? {} : { serialNumber: options.serialNumber }),
    }),
    get writable() {
      return options.withoutWritable ? null : writable;
    },
    get readable() {
      return options.withoutReadable ? null : readable;
    },
  };
  return {
    port: port as unknown as SerialPort,
    mocks: port,
    written,
    send: (data: Uint8Array) => readableController?.enqueue(data),
    errorReadable: (reason: Error) => readableController?.error(reason),
    // What Chromium does to the stream of a device that is gone.
    loseDevice: () =>
      writableController?.error(new DOMException("The device has been lost.", "NetworkError")),
    unplug: () => target.dispatchEvent(new Event("disconnect")),
    stall: () => {
      stalled = true;
    },
  };
}

/** Let the reader loop and pending promises run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Forget the session of the previous test. */
function resetSession(): void {
  outage.clear();
  Object.assign(state, { lcd: null, serialPort: null, sendLoop: null });
  Object.assign(sessionStreams, { reader: null, writer: null });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetSession();
});

afterEach(() => {
  resetSession();
});

describe("the serial writer (contract shared with the server)", () => {
  it.each(SERIAL_WRITER_CONTRACT)("$name", async ({ check }) => {
    vi.useFakeTimers();
    try {
      const { port, written, stall, loseDevice } = fakePort();
      await check({
        writer: createSerialWriter(port),
        received: () => written.flatMap((chunk) => [...chunk]),
        stall,
        unplug: loseDevice,
        advance: (ms) => vi.advanceTimersByTimeAsync(ms),
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("openSession", () => {
  it("opens with hardware flow control and publishes the session", async () => {
    const { port, mocks } = fakePort();
    const lcd = await openSession(port, vi.fn());
    expect(mocks.open).toHaveBeenCalledTimes(1);
    expect(mocks.open.mock.calls[0]).toEqual([expect.objectContaining({ flowControl: "hardware" })]);
    expect(state.serialPort).toBe(port);
    expect(state.lcd).toBe(lcd);
    expect(sessionStreams.writer).not.toBeNull();
    expect(sessionStreams.reader).not.toBeNull();
    expect(state.sendLoop).not.toBeNull();
    expect(lcd.getDrainWrites?.()).toBe(true);
  });

  it("warns about an answer to the size request that it did not expect", async () => {
    const { port } = fakePort({ answer: 9 });
    await openSession(port, vi.fn());
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(/unexpected answer .*09 09 09 09 09 09.* \[.*step greeting\]$/),
    );
  }, 10_000);

  it("hands the size the panel reported to the scene", async () => {
    const { port } = fakePort();
    await openSession(port, vi.fn());
    expect(setDisplaySize).toHaveBeenCalledTimes(1);
    expect(setDisplaySize).toHaveBeenCalledWith(TURING_3_5_SIZE);
  });

  it("shows the resolution of the new size, after the scene has it", async () => {
    const { port } = fakePort();
    await openSession(port, vi.fn());
    expect(updateMeta).toHaveBeenCalledTimes(1);
    expect(vi.mocked(setDisplaySize).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(updateMeta).mock.invocationCallOrder[0]!,
    );
  });

  it.each(SIMULATED_DISPLAYS.map((display) => [display]))(
    "gives a simulated display the size of its panel (%#)",
    async (display) => {
      const { port } = fakePort({ serialNumber: simulatedSerialNumber(display) });
      const lcd = await openSession(port, vi.fn());
      expect(setDisplaySize).toHaveBeenCalledWith(display.size);
      await lcd.setOrientation(0);
      expect(lcd.getWidth()).toBe(display.size.width);
      expect(lcd.getHeight()).toBe(display.size.height);
      expect(lcd.capabilities.round).toBe(display.round);
    },
  );

  it("takes over the size the panel names", async () => {
    const { port } = fakePort({ answer: 2 });
    const lcd = await openSession(port, vi.fn());
    expect(setDisplaySize).toHaveBeenCalledWith({ width: 480, height: 800 });
    expect(lcd.getPortraitSize()).toEqual({ width: 480, height: 800 });
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it("is the 3.5 inch panel when the display stays silent", async () => {
    const { port } = fakePort({ answer: null });
    await openSession(port, vi.fn());
    expect(setDisplaySize).toHaveBeenCalledWith(TURING_3_5_SIZE);
  });

  it("does not ask a simulated display", async () => {
    const { port, written } = fakePort({ serialNumber: simulatedSerialNumber(SIMULATED_DISPLAYS[1]!) });
    await openSession(port, vi.fn());
    expect(written).toHaveLength(0);
  });

  it("treats a real port with another serial number as the 3.5 inch panel", async () => {
    const { port } = fakePort({ serialNumber: "USB35INCHIPSV2" });
    await openSession(port, vi.fn());
    expect(setDisplaySize).toHaveBeenCalledWith(TURING_3_5_SIZE);
  });

  it("falls back to no flow control when the driver refuses it", async () => {
    const { port, mocks } = fakePort({ failOpens: 1 });
    await openSession(port, vi.fn());
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(mocks.open.mock.calls[1]).toEqual([
      expect.not.objectContaining({ flowControl: expect.anything() }),
    ]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("gives up on an open that never answers, without a second attempt", async () => {
    vi.useFakeTimers();
    try {
      const { port, mocks } = fakePort({ openHangs: true });
      const opening = expect(openSession(port, vi.fn())).rejects.toBeInstanceOf(FatalSerialError);
      await vi.advanceTimersByTimeAsync(SERIAL_WRITE_TIMEOUT_MS);
      await opening;
      expect(mocks.open).toHaveBeenCalledTimes(1);
      expect(state.serialPort).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes a port that is still open from the last connection and opens it again", async () => {
    const { port, mocks } = fakePort({ alreadyOpen: 1 });
    await openSession(port, vi.fn());
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(mocks.open.mock.calls[1]).toEqual([expect.objectContaining({ flowControl: "hardware" })]);
    expect(state.serialPort).toBe(port);
  });

  it("closes nothing when the port cannot be opened for another reason", async () => {
    const { port, mocks } = fakePort({ failOpens: 2 });
    const failure = await rejection(openSession(port, vi.fn()));
    expect(failure).toBeInstanceOf(PortOpenError);
    expect(String(failure)).toContain("no hardware flow control");
    // With and without flow control, but no third attempt after a close.
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(mocks.close).not.toHaveBeenCalled();
    expect(state.serialPort).toBeNull();
  });

  it("fails when a port that is still open cannot be closed", async () => {
    const { port, mocks } = fakePort({ alreadyOpen: 1 });
    mocks.close.mockRejectedValueOnce(new Error("locked"));
    await expect(openSession(port, vi.fn())).rejects.toThrow("locked");
    expect(mocks.open).toHaveBeenCalledTimes(1);
    expect(state.serialPort).toBeNull();
  });

  it("fails when the port cannot be opened at all", async () => {
    const { port } = fakePort({ failOpens: 2 });
    await expect(openSession(port, vi.fn())).rejects.toThrow();
    expect(state.serialPort).toBeNull();
  });

  it("fails when the port has no writable stream", async () => {
    const { port } = fakePort({ withoutWritable: true });
    await expect(openSession(port, vi.fn())).rejects.toThrow();
    expect(state.lcd).toBeNull();
  });

  it("works without a readable stream", async () => {
    const { port } = fakePort({ withoutReadable: true });
    await openSession(port, vi.fn());
    expect(sessionStreams.reader).toBeNull();
    expect(state.lcd).not.toBeNull();
  });

  it("writes the LCD commands to the port and drains each write", async () => {
    const { port, written } = fakePort();
    const lcd = await openSession(port, vi.fn());
    const writerBefore = sessionStreams.writer;
    await lcd.setOrientation(0);
    expect(written.length).toBeGreaterThan(0);
    expect(sessionStreams.writer).not.toBe(writerBefore);
  });

  it("fails when the port hands out no new stream after the first drain (the size request)", async () => {
    const { port } = fakePort({ noWritableAfterClose: true });
    await expect(openSession(port, vi.fn())).rejects.toThrow();
    expect(state.lcd).toBeNull();
  });

  it("discards what the display sends and only counts the bytes", async () => {
    const { port, send } = fakePort();
    await openSession(port, vi.fn());
    send(new Uint8Array([1, 2, 3]));
    send(new Uint8Array(0));
    await settle();
    expect(logger.debug).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logger.debug).mock.calls[0]?.[0]).toContain("3");
  });

  it("ends the reader loop quietly when the stream errors", async () => {
    const { port, errorReadable } = fakePort();
    await openSession(port, vi.fn());
    errorReadable(new Error("aborted"));
    await settle();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("ends the reader loop when the stream is closed", async () => {
    const { port } = fakePort();
    await openSession(port, vi.fn());
    await sessionStreams.reader?.cancel();
    await settle();
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it("reports a fatal send error as a connection loss", async () => {
    const { port } = fakePort();
    const onLoss = vi.fn();
    vi.mocked(transferFrame).mockRejectedValueOnce(
      Object.assign(new Error("gone"), { name: "NetworkError" }),
    );
    await openSession(port, onLoss);
    state.sendLoop?.submit(new Uint8Array(4));
    await settle();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(onLoss).toHaveBeenCalledTimes(1);
    expect(vi.mocked(onLoss).mock.calls[0]?.[0]).toContain("gone");
  });

  it("warns about the first retry of a series only", async () => {
    vi.useFakeTimers();
    try {
      const { port } = fakePort();
      vi.mocked(transferFrame)
        .mockRejectedValueOnce(new Error("stalled"))
        .mockRejectedValueOnce(new Error("stalled again"));
      const opening = openSession(port, vi.fn());
      await vi.advanceTimersByTimeAsync(1000);
      await opening;
      vi.mocked(logger.warn).mockClear();
      state.sendLoop?.submit(new Uint8Array(4));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(vi.mocked(logger.warn).mock.calls[0]?.[0]).toMatch(/stalled$/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("attachDisconnectListener", () => {
  it("calls back when the USB device disappears", () => {
    const { port, unplug } = fakePort();
    const onDisconnect = vi.fn();
    attachDisconnectListener(port, onDisconnect);
    unplug();
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });

  it("replaces the listener of an earlier attach on the same port", () => {
    const { port, unplug } = fakePort();
    const first = vi.fn();
    const second = vi.fn();
    attachDisconnectListener(port, first);
    attachDisconnectListener(port, second);
    unplug();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("closeSession", () => {
  it("does nothing without a session", async () => {
    const onError = vi.fn();
    await closeSession(onError);
    expect(onError).not.toHaveBeenCalled();
    expect(state.lcd).toBeNull();
  });

  it("stops the send loop, releases reader and writer, closes the port", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    const loop = state.sendLoop;
    const stop = vi.spyOn(loop!, "stop");
    const onError = vi.fn();
    await closeSession(onError);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(state).toMatchObject({
      sendLoop: null,
      serialPort: null,
      lcd: null,
    });
    expect(sessionStreams).toMatchObject({
      reader: null,
      writer: null,
    });
  });

  it("releases reader and writer before it closes the port (a locked port refuses to close)", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    const order: string[] = [];
    const reader = sessionStreams.reader!;
    const writer = sessionStreams.writer!;
    const cancel = reader.cancel.bind(reader);
    const close = writer.close.bind(writer);
    vi.spyOn(reader, "cancel").mockImplementation((reason) => {
      order.push("reader");
      return cancel(reason);
    });
    vi.spyOn(writer, "close").mockImplementation(() => {
      order.push("writer");
      return close();
    });
    mocks.close.mockImplementation(() => {
      order.push("port");
      return Promise.resolve();
    });
    await closeSession(vi.fn());
    expect(order).toEqual(["reader", "writer", "port"]);
  });

  it("detaches the USB listener before closing, so a disconnect the close causes does not look like a loss", async () => {
    const { port, mocks, unplug } = fakePort();
    await openSession(port, vi.fn());
    const onDisconnect = vi.fn();
    attachDisconnectListener(port, onDisconnect);
    mocks.close.mockImplementation(() => {
      unplug();
      return Promise.resolve();
    });
    await closeSession(vi.fn());
    unplug();
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it("still closes the port when removing the listener fails", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    attachDisconnectListener(port, vi.fn());
    mocks.removeEventListener.mockImplementation(() => {
      throw new Error("detached");
    });
    await closeSession(vi.fn());
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });

  it("works for a port without an attached listener", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    await closeSession(vi.fn());
    expect(mocks.removeEventListener).not.toHaveBeenCalled();
  });

  it("reports each failing step and carries on", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    vi.spyOn(sessionStreams.reader!, "cancel").mockRejectedValue(new Error("reader"));
    vi.spyOn(sessionStreams.writer!, "close").mockRejectedValue(new Error("writer"));
    vi.spyOn(sessionStreams.writer!, "abort").mockRejectedValue(new Error("abort"));
    mocks.close.mockRejectedValue(new Error("port"));
    const onError = vi.fn();
    await closeSession(onError);
    expect(onError.mock.calls.map((call) => call[0])).toEqual([
      "Closing reader",
      "Closing writer",
      "Closing port",
    ]);
    expect(state.serialPort).toBeNull();
    expect(state.lcd).toBeNull();
  });
});

/**
 * The error a promise rejects with.
 * @param promise the promise expected to reject
 * @returns the error, or undefined when it resolved
 */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("how the port is opened", () => {
  it("asks for the baud rate, a 1 MiB buffer and hardware flow control", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    expect(mocks.open.mock.calls[0]).toEqual([
      { baudRate: BAUDRATE, bufferSize: 1024 * 1024, flowControl: "hardware" },
    ]);
  });

  it("asks for the same baud rate and buffer when it falls back to no flow control", async () => {
    const { port, mocks } = fakePort({ failOpens: 1 });
    await openSession(port, vi.fn());
    expect(mocks.open.mock.calls[1]).toEqual([{ baudRate: BAUDRATE, bufferSize: 1024 * 1024 }]);
  });
});

describe("a port without streams", () => {
  it("reports a missing writable as a plain error with a message", async () => {
    const { port } = fakePort({ withoutWritable: true });
    const error = await rejection(openSession(port, vi.fn()));
    expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
    expect((error as Error).message).not.toBe("");
  });

  it("reports a missing writable after a drain as a plain error with a message", async () => {
    const { port } = fakePort({ noWritableAfterClose: true });
    const error = await rejection(openSession(port, vi.fn()));
    expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
    expect((error as Error).message).not.toBe("");
  });
});

describe("closing twice", () => {
  it("removes the USB listener only once", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    attachDisconnectListener(port, vi.fn());
    await closeSession(vi.fn());
    expect(mocks.removeEventListener).toHaveBeenCalledTimes(1);
    state.serialPort = port;
    await closeSession(vi.fn());
    expect(mocks.removeEventListener).toHaveBeenCalledTimes(1);
  });
});

describe("a send that fails for a moment", () => {
  it("warns once for a series of retries", async () => {
    vi.useFakeTimers();
    try {
      vi.clearAllMocks();
      resetSession();
      vi.mocked(transferFrame)
        .mockRejectedValueOnce(new Error("busy"))
        .mockRejectedValueOnce(new Error("busy"))
        .mockResolvedValue(true);
      const onLoss = vi.fn();
      await openSession(fakePort().port, onLoss);
      state.sendLoop?.submit(new Uint8Array(4));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(transferFrame).toHaveBeenCalledTimes(3);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(onLoss).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a stalled panel", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fails a write that does not finish in time as a fatal error", async () => {
    const { port, stall } = fakePort();
    const lcd = await openSession(port, vi.fn());
    stall();
    vi.useFakeTimers();
    const result = rejection(lcd.setOrientation(0));
    await vi.advanceTimersByTimeAsync(SERIAL_WRITE_TIMEOUT_MS);
    expect(await result).toBeInstanceOf(FatalSerialError);
  });

  it("reports the stalled send as a connection loss", async () => {
    const { port, stall } = fakePort();
    const onLoss = vi.fn();
    await openSession(port, onLoss);
    stall();
    vi.useFakeTimers();
    vi.mocked(transferFrame).mockImplementationOnce(() => state.lcd!.setOrientation(0).then(() => true));
    state.sendLoop?.submit(new Uint8Array(4));
    await vi.advanceTimersByTimeAsync(SERIAL_WRITE_TIMEOUT_MS);
    expect(onLoss).toHaveBeenCalledTimes(1);
  });

  it("aborts a writer that cannot close and still closes the port", async () => {
    const { port, mocks, stall } = fakePort();
    const lcd = await openSession(port, vi.fn());
    stall();
    void rejection(lcd.setOrientation(0));
    const abort = vi.spyOn(sessionStreams.writer!, "abort");
    // Like Chromium: a port whose stream is locked refuses to close.
    mocks.close.mockImplementation(() =>
      mocks.writable?.locked ? Promise.reject(new TypeError("locked")) : Promise.resolve(),
    );
    const onError = vi.fn();
    vi.useFakeTimers();
    const closing = closeSession(onError);
    await vi.advanceTimersByTimeAsync(SERIAL_WRITE_TIMEOUT_MS);
    await closing;
    expect(onError.mock.calls.map((call) => call[0])).toEqual(["Closing writer"]);
    expect(abort).toHaveBeenCalledTimes(1);
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(sessionStreams.writer).toBeNull();
  });

  it("gives up on a port that does not close in time", async () => {
    const { port, mocks } = fakePort();
    await openSession(port, vi.fn());
    mocks.close.mockReturnValue(new Promise<void>(() => undefined));
    const onError = vi.fn();
    vi.useFakeTimers();
    const closing = closeSession(onError);
    await vi.advanceTimersByTimeAsync(SERIAL_WRITE_TIMEOUT_MS);
    await closing;
    expect(onError.mock.calls.map((call) => call[0])).toEqual(["Closing port"]);
    expect(state.serialPort).toBeNull();
  });
});

describe("openSession with other displays", () => {
  it("asks a XuanFang panel in its own protocol and hands on that it cannot be dimmed", async () => {
    const { port, written, send } = fakePort({ serialNumber: "2017-2-25", answer: null });
    const opening = openSession(port, vi.fn());
    await vi.waitFor(() => expect(written).not.toHaveLength(0));
    // HELLO comes back with the variant (A01) behind it.
    send(Uint8Array.of(...written[0]!.subarray(0, 6), 0x0a, 0x01, 0, 0xca));
    const lcd = await opening;
    expect(lcd.capabilities.dimming).toBe(false);
    expect(setCapabilities).toHaveBeenCalledWith(lcd.capabilities);
    expect(setDisplaySize).toHaveBeenCalledWith(TURING_3_5_SIZE);
  });

  it("refuses a port that is no display before it opens it", async () => {
    const { port, mocks } = fakePort();
    mocks.getInfo = () => ({ usbVendorId: 1, usbProductId: 2 });
    await expect(openSession(port, vi.fn())).rejects.toBeInstanceOf(UnsupportedDisplayError);
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it("refuses a serial port with the IDs of a USB display, and the other way round", async () => {
    const { port, mocks } = fakePort();
    mocks.getInfo = () => ({ usbVendorId: 0x1cbe, usbProductId: 0x0088 });
    await expect(openSession(port, vi.fn())).rejects.toBeInstanceOf(UnsupportedDisplayError);
    const device = new FakeUsbDevice({ productId: 0x5722 });
    Object.defineProperty(device, "vendorId", { value: 0x1a86 });
    await expect(openSession(new UsbPort(device), vi.fn())).rejects.toBeInstanceOf(UnsupportedDisplayError);
    expect(device.opened).toBe(false);
  });

  it("opens a USB display, sends to it and closes it again", async () => {
    const device = new FakeUsbDevice({ productId: 0x0088, answer: () => Uint8Array.of(10) });
    const port = new UsbPort(device);
    const lcd = await openSession(port, vi.fn());
    expect(state).toMatchObject({ lcd, serialPort: port });
    expect(setDisplaySize).toHaveBeenCalledWith({ width: 480, height: 1920 });
    expect(device.sent).toHaveLength(1);
    await closeSession(vi.fn());
    expect(device.opened).toBe(false);
    expect(state.serialPort).toBeNull();
  });

  it("asks a BeadaPanel for its size and leaves it dark, without an open stream", async () => {
    vi.useFakeTimers();
    try {
      const device = new FakeBeadaPanel({ width: 1280, height: 480 });
      const opening = openSession(new UsbPort(device), vi.fn());
      await vi.runAllTimersAsync();
      const lcd = await opening;
      expect(setDisplaySize).toHaveBeenCalledWith({ width: 480, height: 1280 });
      await lcd.displayPilImage(new Uint8Array(480 * 1280 * 2));
      await lcd.screenOff();
      await closeSession(vi.fn());
      expect(device).toMatchObject({ opened: false, backlight: 0, tags: [5, 6] });
      expect(device.pictures).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("greets a HID display, and closes it so that nothing is sent any more", async () => {
    vi.useFakeTimers();
    try {
      const panel = new FakeTrofeo();
      const device = panel.hid();
      const opening = openSession(new HidPort(device, { protocol: "trofeo", unsure: true }), vi.fn());
      await vi.runAllTimersAsync();
      const lcd = await opening;
      expect(setDisplaySize).toHaveBeenCalledWith({ width: 480, height: 1280 });
      await closeSession(vi.fn());
      expect(device.opened).toBe(false);
      await expect(lcd.screenOff()).rejects.toBeInstanceOf(FatalSerialError);
      expect(panel.frames).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells a HID display that cannot be opened, and refuses one with other IDs", async () => {
    const device = new FakeTrofeo().hid();
    device.open = async () => {
      throw new DOMException("Access denied.", "NotAllowedError");
    };
    await expect(
      openSession(new HidPort(device, { protocol: "trofeo", unsure: true }), vi.fn()),
    ).rejects.toBeInstanceOf(PortOpenError);
    vi.useFakeTimers();
    try {
      device.open = () => new Promise(() => undefined);
      const opening = expect(
        openSession(new HidPort(device, { protocol: "trofeo", unsure: true }), vi.fn()),
      ).rejects.toBeInstanceOf(FatalSerialError);
      await vi.advanceTimersByTimeAsync(SERIAL_WRITE_TIMEOUT_MS);
      await opening;
    } finally {
      vi.useRealTimers();
    }
    const other = { ...new FakeTrofeo().hid(), vendorId: 0x1a86, productId: 0x5722 };
    await expect(
      openSession(new HidPort(other, { protocol: "trofeo", unsure: true }), vi.fn()),
    ).rejects.toBeInstanceOf(UnsupportedDisplayError);
  });

  it("tells a USB display that cannot be opened from one that does not answer", async () => {
    const device = new FakeUsbDevice();
    device.open = async () => {
      throw new DOMException("Access denied.", "SecurityError");
    };
    await expect(openSession(new UsbPort(device), vi.fn())).rejects.toBeInstanceOf(UsbOpenError);
    vi.useFakeTimers();
    try {
      device.open = () => new Promise(() => undefined);
      const opening = expect(openSession(new UsbPort(device), vi.fn())).rejects.toBeInstanceOf(
        FatalSerialError,
      );
      await vi.advanceTimersByTimeAsync(SERIAL_WRITE_TIMEOUT_MS);
      await opening;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("what the session records for the problem report", () => {
  it("records the step, the size and the retries", async () => {
    vi.useFakeTimers();
    try {
      connectionFacts.found({ ids: null, way: "serial", protocol: "revA" });
      connectionFacts.step("running");
      await expect(openSession(fakePort({ failOpens: 2 }).port, vi.fn())).rejects.toThrow();
      connectionFacts.failed("portUnavailable");
      expect(connectionFacts.snapshot().connection.lastFailure).toMatchObject({ step: "open" });

      const retried = connectionFacts.snapshot().pictures.retried;
      vi.mocked(transferFrame).mockRejectedValueOnce(new Error("busy")).mockResolvedValue(true);
      const opening = openSession(fakePort().port, vi.fn());
      await vi.advanceTimersByTimeAsync(1000);
      await opening;
      expect(connectionFacts.snapshot().display).toMatchObject({ width: 320, height: 480 });
      state.sendLoop?.submit(new Uint8Array(4));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(connectionFacts.snapshot().pictures.retried).toBe(retried + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([null, "refused"])("still tries without flow control when the refusal is %j", async (refusal) => {
    const { port, mocks } = fakePort();
    mocks.open.mockRejectedValueOnce(refusal);
    await openSession(port, vi.fn());
    expect(mocks.open).toHaveBeenCalledTimes(2);
  });
});
