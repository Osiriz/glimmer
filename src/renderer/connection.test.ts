import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { FakeControlClass } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    disabled = false;
    options: unknown[] = [];
    dataset: Record<string, string> = {};
    replaceChildren = vi.fn();
  }
  return { FakeControlClass: FakeControl };
});

vi.mock("./elements", () => ({
  brightnessFixedNote: new FakeControlClass(),
  deviceNotesElement: new FakeControlClass(),
  telemetryLink: new FakeControlClass(),
  brightnessRange: new FakeControlClass(),
  ledRow: new FakeControlClass(),
  btnConnect: new FakeControlClass(),
  btnOrient: new FakeControlClass(),
  retentionBtn: new FakeControlClass(),
  connectBtnLabel: new FakeControlClass(),
  connectionBadge: new FakeControlClass(),
  connectionText: new FakeControlClass(),
  liveBadge: new FakeControlClass(),
  portSelect: new FakeControlClass(),
  screenViewport: new FakeControlClass(),
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./scene", () => ({ renderDiff: vi.fn(), resetPixelDiff: vi.fn() }));
vi.mock("./applyOrientation", () => ({ applyOrientation: vi.fn() }));
vi.mock("./savedContent", () => ({ startSavedContent: vi.fn() }));
vi.mock("./loop", () => ({ startAnimation: vi.fn() }));
vi.mock("./leds", () => ({ applyLeds: vi.fn(async () => undefined) }));
vi.mock("./serialSession", () => ({
  attachDisconnectListener: vi.fn(),
  closeSession: vi.fn(),
  openSession: vi.fn(),
}));
vi.mock("../shared/display/initSequence", () => ({ runInitSequence: vi.fn() }));
vi.mock("../sources/mediaplayer/options/priority", () => ({ applyMediaplayerPriority: vi.fn() }));

import { applyOrientation } from "./applyOrientation";
import { connectionFacts } from "./connectionFacts";
import { ConnectionFacts } from "../shared/diagnostics/connectionFacts";
import { FakeTextPanel } from "../testContracts/fakeTextPanel";
import { handshakeGate } from "./handshakeGate";
import { HandshakeGate, OTHER_DISPLAY } from "../shared/display/handshakeGate";
import { TROFEO_KEY } from "../shared/display/usb/trofeo";
import { SendLoop } from "../shared/display/sendLoop";
import { HidPort } from "./displayPorts";
import { FakeTrofeo } from "../testContracts/fakeTrofeo";
import { renderDiff, resetPixelDiff } from "./scene";
import { connect, disconnect, portList, reconnectWithModel } from "./connection";
import { FakeUsbDevice } from "../testContracts/fakeUsbDevice";
import { connection, ConnectionMachine } from "./connectionMachine";
import { outage } from "./connectionOutage";
import * as elements from "./elements";
import { runInitSequence } from "../shared/display/initSequence";
import { startAnimation } from "./loop";
import { reconnectTimer } from "./reconnectTimer";
import { startSavedContent } from "./savedContent";
import { applyMediaplayerPriority } from "../sources/mediaplayer/options/priority";
import { attachDisconnectListener, closeSession, openSession } from "./serialSession";
import { state } from "./state";
import { DEFAULT_CAPABILITIES, Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { RECONNECT_MAX_DELAY_MS } from "../shared/display/reconnectPolicy";
import {
  FatalSerialError,
  PortOpenError,
  UnrecognisedDisplayError,
  UnsupportedDisplayError,
} from "../shared/display/serialErrors";
import { t } from "../shared/i18n/translate";
import { BRIGHTNESS_MAX } from "../shared/settings";
import { describePort } from "../shared/display/deviceMatcher";
import { matchPanel, TURING_IDS } from "../shared/display/panelModels";
import { SIMULATED_DISPLAYS } from "../shared/display/simulatedDisplay";
import { simulatedPorts } from "./simulatedPort";

/**
 * How often a connection was tried.
 * @returns the number of openSession calls so far
 */
const openAttempts = (): number => vi.mocked(openSession).mock.calls.length;

const el = elements as unknown as Record<string, InstanceType<typeof FakeControlClass>>;

/**
 * A granted Turing port (only what the connection logic reads).
 * @returns the fake port
 */
function turingPort() {
  return { getInfo: () => TURING_IDS } as unknown as SerialPort;
}

/**
 * A granted Turing port with its own USB serial number (the stable identity of a port).
 * @param serialNumber the serial number
 * @returns the fake port
 */
function portWithSerial(serialNumber: string) {
  return {
    getInfo: () => ({ ...TURING_IDS, serialNumber }),
  } as unknown as SerialPort;
}

/**
 * Install a fake Web Serial API.
 * @param granted the ports `getPorts()` returns
 * @param chosen the port the chooser returns (or an error it rejects with)
 * @returns the serial fake
 */
function stubSerial(granted: SerialPort[], chosen?: SerialPort | Error) {
  const serial = {
    getPorts: vi.fn(() => Promise.resolve(granted)),
    requestPort: vi.fn(() =>
      chosen instanceof Error ? Promise.reject(chosen) : Promise.resolve(chosen ?? turingPort()),
    ),
  };
  vi.stubGlobal("navigator", { serial });
  vi.stubGlobal("document", { createElement: () => ({}) });
  return serial;
}

/** The WeAct 0.96", which is too small. */
const WEACT_SMALL = {
  getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0xfe0c, serialNumber: "AD0123" }),
} as unknown as SerialPort;

/** What the mocked session teardown does to the state, like the real closeSession does. */
function fakeCloseSession(): void {
  vi.mocked(closeSession).mockImplementation(() => {
    state.lcd = null;
    state.serialPort = null;
    return Promise.resolve();
  });
}

/** What the mocked session setup publishes, like the real openSession does. */
function fakeSession(): void {
  vi.mocked(openSession).mockImplementation((port) => {
    const lcd = { fake: "lcd", capabilities: state.capabilities } as never;
    state.serialPort = port;
    state.lcd = lcd;
    return Promise.resolve(lcd);
  });
  // The init sequence returns the LCD of the session it ended with.
  vi.mocked(runInitSequence).mockImplementation(() => Promise.resolve(state.lcd as never));
}

/** Reset the shared state to a fresh start before every test. */
function resetState(): void {
  portList.stopPolling();
  // Everything but its way to connect, which is the real one.
  Object.assign(portList, { available: [], refreshing: false, missingApiLogged: false });
  reconnectTimer.cancel();
  Object.assign(connection, new ConnectionMachine());
  Object.assign(handshakeGate, new HandshakeGate());
  outage.clear();
  Object.assign(state, {
    lcd: null,
    serialPort: null,
    settingsApplied: false,
    screenMode: "test",
    activeView: null,
    sendLoop: null,
    simulatedDisplaysEnabled: false,
    displaySize: TURING_3_5_SIZE,
    capabilities: DEFAULT_CAPABILITIES,
    displayModel: "auto",
    currentOrientation: Orientation.PORTRAIT,
  });
}

/**
 * A display on plain USB, and no serial port.
 * @param productId the product ID
 * @returns the fake serial API
 */
function stubUsbDisplay(productId: number) {
  const serial = stubSerial([]);
  const getDevices = vi.fn(async () => [new FakeUsbDevice({ productId })]);
  vi.stubGlobal("navigator", { serial, usb: { getDevices } });
  return { serial, getDevices };
}

/** @returns the notes as the window shows them, null while there are none */
const shownNotes = (): string | null => {
  const { hidden, textContent } = el["deviceNotesElement"] as unknown as HTMLElement;
  return hidden ? null : textContent;
};

/** The connection is up, as after a successful connect. */
function markConnected(): void {
  connection.established(connection.beginConnect()!, "test port");
}

/**
 * Some retries have failed since the last success.
 * @param count how many
 */
function failedRetries(count: number): void {
  for (let i = 0; i < count; i++) connection.retryScheduled();
}

/**
 * Whether the next automatic retry would send a RESET (call it last: it starts that attempt).
 * @returns false when one was sent since the last success
 */
function nextRetryResets(): boolean {
  connection.retryScheduled();
  return connection.beginConnect()!.resetFirst;
}

/**
 * A promise that the test settles by hand.
 * @returns the promise and the function that resolves it
 */
function heldPromise() {
  const held: { release?: () => void } = {};
  const promise = new Promise<void>((done) => {
    held.release = done;
  });
  return { promise, resolve: () => held.release?.() };
}

/**
 * Wait for a disconnect, including its pause after the screen was turned off (needs fake timers).
 * @param running the promise of the disconnect
 */
async function settled(running: Promise<unknown>): Promise<void> {
  await vi.advanceTimersByTimeAsync(50);
  await running;
}

/**
 * A live session on the shared state.
 * @returns the fakes that record what disconnect() does to it
 */
function liveSession() {
  const lcd = {
    screenOff: vi.fn(() => Promise.resolve()),
    displayPilImage: vi.fn(() => Promise.resolve()),
  };
  const sendLoop = { flush: vi.fn(() => Promise.resolve()), stop: vi.fn() };
  state.lcd = lcd as never;
  state.sendLoop = sendLoop as never;
  state.serialPort = {} as never;
  markConnected();
  connection.resetSent();
  reconnectTimer.start(60_000, () => undefined);
  return { lcd, sendLoop };
}

// First, before any test made an attempt.
it("connects nothing when a model is picked before the first attempt", async () => {
  stubSerial([turingPort()]);
  // The model with which a display that did not identify itself is tried again.
  state.displayModel = "trofeo-6.86";
  await reconnectWithModel();
  expect(connection.wanted).toBe(false);
  expect(openSession).not.toHaveBeenCalled();
  state.displayModel = "auto";
  vi.unstubAllGlobals();
});

describe("connect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    // refreshPorts() selects the first granted port as soon as one exists.
    el["portSelect"]!.value = "0";
    el["brightnessRange"]!.value = "15";
    fakeCloseSession();
    fakeSession();
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("does nothing without the Web Serial API and reports it only once", async () => {
    vi.stubGlobal("navigator", {});
    await connect();
    await connect();
    expect(openSession).not.toHaveBeenCalled();
    expect(connection.isConnecting).toBe(false);
    expect(connection.wanted).toBe(false);
    expect(vi.mocked(elements.logger.error)).toHaveBeenCalledTimes(1);
  });

  it("ignores a second connect while one is running", async () => {
    stubSerial([turingPort()]);
    connection.beginConnect();
    await connect();
    expect(openSession).not.toHaveBeenCalled();
  });

  it("waits for the device instead of opening the chooser without a user gesture", async () => {
    const serial = stubSerial([]);
    await connect();
    expect(serial.requestPort).not.toHaveBeenCalled();
    expect(openSession).not.toHaveBeenCalled();
    expect(connection.isConnecting).toBe(false);
    expect(portList.isPolling).toBe(true);
    expect(reconnectTimer.isPending).toBe(false);
  });

  it("opens the chooser on a user gesture when no port is granted", async () => {
    const port = turingPort();
    const serial = stubSerial([], port);
    await connect({ viaUserGesture: true });
    expect(serial.requestPort).toHaveBeenCalledTimes(1);
    expect(openSession).toHaveBeenCalledWith(port, expect.any(Function));
  });

  it("refuses a display it does not support without trying again, and keeps looking for a supported one", async () => {
    stubSerial([], WEACT_SMALL);
    await connect({ viaUserGesture: true });
    expect(openSession).not.toHaveBeenCalled();
    expect(connection.wanted).toBe(false);
    expect(reconnectTimer.isPending).toBe(false);
    expect(portList.isPolling).toBe(true);
  });

  it("connects to the selected granted port and enters the connected state", async () => {
    const ports = [turingPort(), turingPort()];
    stubSerial(ports);
    el["portSelect"]!.value = "1";
    failedRetries(3);
    await connect();
    expect(openSession).toHaveBeenCalledWith(ports[1], expect.any(Function));
    expect(attachDisconnectListener).toHaveBeenCalledTimes(1);
    expect(startAnimation).toHaveBeenCalledTimes(1);
    expect(connection.isConnecting).toBe(false);
    expect(connection.phase).toMatchObject({ kind: "connected", portDesc: describePort(ports[1]!) });
    expect(connection.wanted).toBe(true);
    expect(connection.reconnectAttempts).toBe(0);
    expect(el["connectionBadge"]!.dataset["state"]).toBe("connected");
    // A connect started by the user stops the port polling.
    expect(portList.isPolling).toBe(false);
  });

  it("starts with a hardware RESET only once per loss episode", async () => {
    stubSerial([turingPort()]);
    failedRetries(1);
    await connect();
    const options = vi.mocked(runInitSequence).mock.calls[0]?.[1];
    expect(options?.resetFirst).toBe(true);
    // The success clears the marker, so the next loss may reset once more.
    connection.ended();
    expect(nextRetryResets()).toBe(true);
  });

  it("does not RESET on a fresh user connect", async () => {
    stubSerial([turingPort()]);
    await connect();
    expect(vi.mocked(runInitSequence).mock.calls[0]?.[1].resetFirst).toBe(false);
  });

  it("caps the brightness it initializes the panel with", async () => {
    stubSerial([turingPort()]);
    el["brightnessRange"]!.value = "100";
    await connect();
    expect(vi.mocked(runInitSequence).mock.calls[0]?.[1].brightness()).toBe(BRIGHTNESS_MAX);
  });

  it("initializes the panel with a brightness that was picked while it was connecting", async () => {
    stubSerial([turingPort()]);
    let sent: number | undefined;
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, { brightness }) => {
      el["brightnessRange"]!.value = "40";
      sent = brightness();
      return state.lcd as never;
    });
    await connect();
    expect(sent).toBe(40);
  });

  it("lets the Media Player priority look at the display once it is connected and its content started", async () => {
    stubSerial([turingPort()]);
    await connect();
    expect(applyMediaplayerPriority).toHaveBeenCalledTimes(1);
    const started = vi.mocked(startSavedContent).mock.invocationCallOrder[0]!;
    expect(vi.mocked(applyMediaplayerPriority).mock.invocationCallOrder[0]).toBeGreaterThan(started);
  });

  describe("failure", () => {
    it("cleans up and retries with backoff", async () => {
      stubSerial([turingPort()]);
      vi.mocked(openSession).mockRejectedValueOnce(new Error("busy"));
      await connect();
      expect(closeSession).toHaveBeenCalledTimes(1);
      expect(connection.isConnecting).toBe(false);
      expect(connection.wanted).toBe(true);
      expect(connection.reconnectAttempts).toBe(1);
      expect(reconnectTimer.isPending).toBe(true);
      expect(el["connectionBadge"]!.dataset["state"]).toBe("error");

      await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
      expect(openSession).toHaveBeenCalledTimes(2);
      expect(state.lcd).not.toBeNull();
      // The retry after a failure starts with a RESET.
      expect(vi.mocked(runInitSequence).mock.calls[0]?.[1].resetFirst).toBe(true);
    });

    it("doubles the wait after every failed attempt while the device stays away, up to the cap", async () => {
      const random = vi.spyOn(Math, "random").mockReturnValue(0.5); // jitter factor exactly 1
      try {
        stubSerial([turingPort()]);
        vi.mocked(openSession).mockRejectedValue(new Error("gone"));
        await connect();
        expect(openAttempts()).toBe(1);
        for (const wait of [1000, 2000, 4000, 8000, RECONNECT_MAX_DELAY_MS, RECONNECT_MAX_DELAY_MS]) {
          const before = openAttempts();
          await vi.advanceTimersByTimeAsync(wait - 1);
          expect(openAttempts()).toBe(before);
          await vi.advanceTimersByTimeAsync(1);
          expect(openAttempts()).toBe(before + 1);
        }
        expect(connection.reconnectAttempts).toBe(7);
      } finally {
        random.mockRestore();
      }
    });

    it("hands control back to the user when the chooser was dismissed", async () => {
      const dismissed = Object.assign(new Error("No port selected"), { name: "NotFoundError" });
      stubSerial([], dismissed);
      failedRetries(2);
      await connect({ viaUserGesture: true });
      expect(connection.wanted).toBe(false);
      expect(connection.reconnectAttempts).toBe(0);
      expect(reconnectTimer.isPending).toBe(false);
      expect(portList.isPolling).toBe(true);
      expect(el["connectionBadge"]!.dataset["state"]).toBe("idle");
    });

    it("does not call a dismissed chooser a failure in the log", async () => {
      stubSerial([], Object.assign(new Error("No port selected"), { name: "NotFoundError" }));
      await connect({ viaUserGesture: true });
      expect(elements.logger.error).not.toHaveBeenCalled();
      expect(elements.logger.warn).not.toHaveBeenCalled();
    });

    it("logs the same failure once, and once more when the display is back", async () => {
      stubSerial([turingPort()]);
      vi.mocked(openSession).mockRejectedValue(new PortOpenError(new Error("busy")));
      vi.mocked(closeSession).mockImplementation((onError) => {
        onError("Closing port", new Error("gone"));
        state.lcd = null;
        state.serialPort = null;
        return Promise.resolve();
      });
      await connect();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(openAttempts()).toBeGreaterThan(3);
      expect(elements.logger.error).toHaveBeenCalledTimes(1);
      expect(elements.logger.warn).toHaveBeenCalledTimes(1);
      expect(elements.logger.notice).not.toHaveBeenCalled();
      fakeSession();
      await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
      expect(connection.phase.kind).toBe("connected");
      expect(elements.logger.notice).toHaveBeenCalledTimes(1);
    });

    it("reports a missing device once until it is there", async () => {
      const serial = stubSerial([]);
      await connect();
      await connect();
      expect(elements.logger.warn).toHaveBeenCalledTimes(1);
      serial.getPorts.mockResolvedValue([turingPort()]);
      await connect();
      expect(connection.phase.kind).toBe("connected");
      expect(elements.logger.notice).toHaveBeenCalledTimes(1);
    });

    it("reports the end of an outage that began with a lost link", async () => {
      stubSerial([turingPort()]);
      await connect();
      expect(elements.logger.notice).not.toHaveBeenCalled();
      vi.mocked(openSession).mock.calls[0]?.[1]("unplugged");
      await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
      expect(connection.phase.kind).toBe("connected");
      expect(elements.logger.warn).toHaveBeenCalledTimes(1);
      expect(elements.logger.warn).toHaveBeenCalledWith(expect.stringContaining("unplugged"));
      expect(elements.logger.notice).toHaveBeenCalledTimes(1);
    });

    it("notes a RESET for the report about the outage", async () => {
      const resetSent = vi.spyOn(outage, "resetSent");
      stubSerial([turingPort()]);
      await connect();
      expect(resetSent).not.toHaveBeenCalled();
      connection.ended();
      failedRetries(1);
      await connect();
      expect(resetSent).toHaveBeenCalledTimes(1);
      resetSent.mockRestore();
    });

    it.each([
      [
        "dismissed the chooser",
        async () => {
          stubSerial([], Object.assign(new Error("No port selected"), { name: "NotFoundError" }));
          await connect({ viaUserGesture: true });
        },
      ],
      [
        "disconnected",
        async () => {
          liveSession();
          await settled(disconnect());
        },
      ],
      [
        "picked a display that is not supported",
        async () => {
          stubSerial([], WEACT_SMALL);
          await connect({ viaUserGesture: true });
        },
      ],
    ])("forgets the outage once the user %s", async (_name, giveUp) => {
      stubSerial([turingPort()]);
      vi.mocked(openSession).mockRejectedValueOnce(new Error("busy"));
      await connect();
      expect(elements.logger.error).toHaveBeenCalledTimes(1);
      await giveUp();
      stubSerial([turingPort()]);
      await connect({ viaUserGesture: true });
      expect(connection.phase.kind).toBe("connected");
      expect(elements.logger.notice).not.toHaveBeenCalled();
    });

    it("tells a blocked port, a silent panel and other failures apart", async () => {
      const shown: string[] = [];
      for (const error of [new PortOpenError("x"), new FatalSerialError("x"), new Error("x")]) {
        stubSerial([turingPort()]);
        vi.mocked(openSession).mockRejectedValueOnce(error);
        await connect();
        shown.push(el["connectionText"]!.textContent);
        resetState();
      }
      expect(new Set(shown).size).toBe(3);
    });

    it("treats a session that ended during initialization as a failed attempt", async () => {
      stubSerial([turingPort()]);
      vi.mocked(runInitSequence).mockImplementation(() => {
        state.lcd = null;
        return Promise.resolve({} as never);
      });
      await connect();
      expect(attachDisconnectListener).not.toHaveBeenCalled();
      expect(reconnectTimer.isPending).toBe(true);
    });

    it("warns about each step of closing that fails, not only the first", async () => {
      stubSerial([turingPort()]);
      vi.mocked(openSession).mockRejectedValueOnce(new Error("busy"));
      vi.mocked(closeSession).mockImplementationOnce((onError) => {
        onError("Closing port", new Error("gone"));
        onError("Releasing writer", new Error("gone"));
        return Promise.resolve();
      });
      await connect();
      expect(elements.logger.warn).toHaveBeenCalledTimes(2);
    });
  });

  describe("connection loss", () => {
    it("tears the session down and schedules a reconnect", async () => {
      const serial = stubSerial([turingPort()]);
      await connect();
      // The unplugged device is gone; a port that was still listed would be reconnected at once.
      serial.getPorts.mockResolvedValue([]);
      const onLoss = vi.mocked(openSession).mock.calls[0]?.[1];
      expect(onLoss).toBeDefined();
      onLoss?.("test");
      await vi.advanceTimersByTimeAsync(0);
      expect(closeSession).toHaveBeenCalledTimes(1);
      // Reconnecting: like connecting, but the button stays usable.
      expect(el["connectionBadge"]!.dataset["state"]).toBe("connecting");
      expect(el["btnConnect"]!.disabled).toBe(false);
      expect(reconnectTimer.isPending).toBe(true);
    });

    it("does not promise a reconnect while the computer goes to sleep", async () => {
      stubSerial([turingPort()]);
      await connect();
      connection.fellAsleep();
      vi.mocked(openSession).mock.calls[0]?.[1]("test");
      await vi.advanceTimersByTimeAsync(0);
      expect(el["connectionBadge"]!.dataset["state"]).toBe("idle");
    });

    it("ignores a loss while a connect attempt owns the session", async () => {
      stubSerial([turingPort()]);
      await connect();
      const onLoss = vi.mocked(openSession).mock.calls[0]?.[1];
      connection.ended();
      connection.beginConnect();
      onLoss?.("test");
      await vi.advanceTimersByTimeAsync(0);
      expect(closeSession).not.toHaveBeenCalled();
    });

    it("lets a disconnect during the loss teardown wait for it instead of closing twice, and not reconnect", async () => {
      stubSerial([turingPort()]);
      await connect();
      const held = heldPromise();
      vi.mocked(closeSession).mockImplementationOnce(async () => {
        await held.promise;
        state.lcd = null;
        state.serialPort = null;
      });
      const onLoss = vi.mocked(openSession).mock.calls[0]?.[1];
      onLoss?.("test");
      await vi.advanceTimersByTimeAsync(0);
      const user = disconnect();
      held.resolve();
      await user;
      expect(closeSession).toHaveBeenCalledTimes(1);
      expect(connection.wanted).toBe(false);
      expect(reconnectTimer.isPending).toBe(false);
      expect(nextRetryResets()).toBe(true);
    });

    it("does not reconnect when the disconnect comes while the loss has only the port left to close", async () => {
      stubSerial([turingPort()]);
      await connect();
      const held = heldPromise();
      vi.mocked(closeSession).mockImplementationOnce(() => {
        state.lcd = null;
        state.serialPort = null;
        return held.promise;
      });
      vi.mocked(openSession).mock.calls[0]?.[1]("test");
      await vi.advanceTimersByTimeAsync(0);
      const user = disconnect();
      held.resolve();
      await user;
      expect(connection.wanted).toBe(false);
      expect(reconnectTimer.isPending).toBe(false);
    });

    it.each(["lcd", "serialPort"] as const)(
      "still closes a session of which only the %s is left after the loss teardown",
      async (left) => {
        stubSerial([turingPort()]);
        await connect();
        const held = heldPromise();
        vi.mocked(closeSession).mockImplementationOnce(() => {
          state[left === "lcd" ? "serialPort" : "lcd"] = null;
          state.sendLoop = null;
          return held.promise;
        });
        vi.mocked(openSession).mock.calls[0]?.[1]("test");
        await vi.advanceTimersByTimeAsync(0);
        const user = disconnect();
        held.resolve();
        await user;
        expect(closeSession).toHaveBeenCalledTimes(2);
      },
    );

    it("keeps the reconnect intent of a suspend that waited for a loss teardown", async () => {
      const serial = stubSerial([turingPort()]);
      await connect();
      // The unplugged device is gone; a port that was still listed would be reconnected at once.
      serial.getPorts.mockResolvedValue([]);
      const held = heldPromise();
      vi.mocked(closeSession).mockImplementationOnce(async () => {
        await held.promise;
        state.lcd = null;
        state.serialPort = null;
      });
      connection.resetSent();
      const onLoss = vi.mocked(openSession).mock.calls[0]?.[1];
      onLoss?.("test");
      await vi.advanceTimersByTimeAsync(0);
      const suspend = disconnect({ keepWantConnected: true });
      held.resolve();
      await suspend;
      expect(closeSession).toHaveBeenCalledTimes(1);
      expect(connection.wanted).toBe(true);
      expect(nextRetryResets()).toBe(false);
    });

    it("still tears down what a loss teardown left behind when a disconnect waited for it", async () => {
      stubSerial([turingPort()]);
      await connect();
      const held = heldPromise();
      // The loss teardown ends without clearing the session (a new session came up meanwhile).
      vi.mocked(closeSession).mockImplementationOnce(() => held.promise);
      const onLoss = vi.mocked(openSession).mock.calls[0]?.[1];
      onLoss?.("test");
      await vi.advanceTimersByTimeAsync(0);
      const user = disconnect({ keepWantConnected: true });
      held.resolve();
      await user;
      expect(closeSession).toHaveBeenCalledTimes(2);
    });

    it("does not reconnect after the user disconnected", async () => {
      stubSerial([turingPort()]);
      await connect();
      const onLoss = vi.mocked(openSession).mock.calls[0]?.[1];
      await disconnect();
      onLoss?.("test");
      await vi.advanceTimersByTimeAsync(0);
      expect(closeSession).toHaveBeenCalledTimes(1);
      expect(reconnectTimer.isPending).toBe(false);
    });
  });
});

describe("the automatic connect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    fakeCloseSession();
    fakeSession();
    state.settingsApplied = true;
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("connects to the display the list found", async () => {
    const port = turingPort();
    stubSerial([port]);
    el["portSelect"]!.value = "";
    await portList.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(openSession).mock.calls.map(([opened]) => opened)).toEqual([port]);
  });

  it("is tried once, even when the connect fails", async () => {
    stubSerial([turingPort()]);
    vi.mocked(openSession).mockRejectedValue(new Error("busy"));
    await portList.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.phase.kind).toBe("idle");
    expect(connection.claimAutoStart()).toBe(false);
  });
});

describe("more connect paths", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["portSelect"]!.value = "0";
    el["brightnessRange"]!.value = "15";
    fakeCloseSession();
    fakeSession();
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reopens the session on the port that reappears after the RESET", async () => {
    const before = portWithSerial("A");
    const after = portWithSerial("A");
    const serial = stubSerial([before]);
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
      serial.getPorts.mockResolvedValue([after]);
      await deps.reopenSession();
      return state.lcd as never;
    });
    await connect();
    expect(openSession).toHaveBeenCalledTimes(2);
    expect(vi.mocked(openSession).mock.calls[1]?.[0]).toBe(after);
    expect(connection.isConnecting).toBe(false);
  });

  it("gives up when the panel does not reappear after the RESET", async () => {
    const serial = stubSerial([portWithSerial("A")]);
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
      serial.getPorts.mockResolvedValue([]);
      await deps.reopenSession();
      return state.lcd as never;
    });
    const attempt = connect();
    // The wait for the panel is 10 s; the retry is scheduled right after it gives up.
    await vi.advanceTimersByTimeAsync(10_000);
    await attempt;
    expect(elements.logger.error).toHaveBeenCalledWith(expect.stringContaining("(10 s)"));
    expect(closeSession).toHaveBeenCalled();
    expect(connection.reconnectAttempts).toBe(1);
    expect(reconnectTimer.isPending).toBe(true);
  });

  it("applies the selected orientation inside the init sequence, without a frame", async () => {
    stubSerial([turingPort()]);
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
      await deps.applyOrientation();
      return state.lcd as never;
    });
    await connect();
    expect(applyOrientation).toHaveBeenCalledWith(false);
  });

  it("polls instead of retrying when a retry timer appeared during the attempt", async () => {
    const serial = stubSerial([turingPort()]);
    serial.getPorts.mockResolvedValueOnce([turingPort()]).mockResolvedValue([]);
    vi.mocked(runInitSequence).mockImplementation(() => {
      reconnectTimer.start(60_000, () => undefined);
      return Promise.reject(new Error("link dropped"));
    });
    await connect();
    expect(connection.reconnectAttempts).toBe(0);
    expect(portList.isPolling).toBe(true);
  });

  it("treats the USB disconnect event of the port as a connection loss", async () => {
    const serial = stubSerial([turingPort()]);
    await connect();
    serial.getPorts.mockResolvedValue([]);
    const onDisconnect = vi.mocked(attachDisconnectListener).mock.calls[0]?.[1];
    onDisconnect?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(reconnectTimer.isPending).toBe(true);
  });

  it("replaces a pending retry when a new loss schedules another", async () => {
    const serial = stubSerial([turingPort()]);
    await connect();
    serial.getPorts.mockResolvedValue([]);
    const stale = vi.fn();
    reconnectTimer.start(500, stale);
    vi.mocked(openSession).mock.calls[0]?.[1]("test");
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(reconnectTimer.isPending).toBe(true);
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
    expect(stale).not.toHaveBeenCalled();
  });

  it("cancels a pending retry when a connect starts", async () => {
    stubSerial([turingPort()]);
    const stale = vi.fn();
    reconnectTimer.start(100, stale);
    await connect();
    await vi.advanceTimersByTimeAsync(1000);
    expect(stale).not.toHaveBeenCalled();
    expect(reconnectTimer.isPending).toBe(false);
  });

  it("gives the init sequence a way to close the session and to log", async () => {
    stubSerial([turingPort()]);
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
      deps.log("note");
      await deps.closeSession();
      state.lcd = { fake: "lcd" } as never;
      state.serialPort = turingPort();
      return state.lcd as never;
    });
    await connect();
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(elements.logger.info).toHaveBeenCalledWith("note");
  });

  it("does not schedule a retry when the user disconnects during the teardown", async () => {
    stubSerial([turingPort()]);
    await connect();
    vi.mocked(closeSession).mockImplementationOnce(() => {
      state.lcd = null;
      state.serialPort = null;
      connection.stopWanting();
      return Promise.resolve();
    });
    vi.mocked(openSession).mock.calls[0]?.[1]("test");
    await vi.advanceTimersByTimeAsync(0);
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(reconnectTimer.isPending).toBe(false);
  });

  it.each(["", "5", "abc"])("does not open a port when the selection is %j", async (value) => {
    stubSerial([turingPort()]);
    el["portSelect"]!.value = value;
    await connect();
    expect(openSession).not.toHaveBeenCalled();
  });

  it("does not reconnect when the user disconnected before the retry fired", async () => {
    stubSerial([turingPort()]);
    vi.mocked(openSession).mockRejectedValueOnce(new Error("busy"));
    await connect();
    connection.stopWanting();
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
    expect(openSession).toHaveBeenCalledTimes(1);
  });
});

describe("simulated displays (development builds)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["portSelect"]!.value = "";
    el["portSelect"]!.options = [];
    el["brightnessRange"]!.value = "15";
    fakeCloseSession();
    fakeSession();
    state.simulatedDisplaysEnabled = true;
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(SIMULATED_DISPLAYS.map((display, index) => [index, display] as const))(
    "connects the simulated display %i that is picked and says so",
    async (index, display) => {
      stubSerial([]);
      el["portSelect"]!.value = String(index);
      await connect();
      expect(vi.mocked(openSession).mock.calls[0]?.[0]).toBe(simulatedPorts()[index]);
      const portDesc = describePort(simulatedPorts()[index]!);
      expect(connection.phase).toMatchObject({ kind: "connected", portDesc });
      expect(portDesc).toContain(display.inches);
    },
  );

  it("never starts with a RESET: a simulated display has nothing to reset", async () => {
    stubSerial([]);
    failedRetries(2);
    el["portSelect"]!.value = "1";
    await connect();
    expect(vi.mocked(runInitSequence).mock.calls[0]?.[1].resetFirst).toBe(false);
  });

  it("does not connect a simulated display in a packaged build, whatever the dropdown says", async () => {
    state.simulatedDisplaysEnabled = false;
    stubSerial([]);
    el["portSelect"]!.value = "1";
    await connect();
    expect(openSession).not.toHaveBeenCalled();
  });
});

describe("disconnect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    vi.mocked(closeSession).mockResolvedValue(undefined);
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
  });

  it("does nothing without a session", async () => {
    await settled(disconnect());
    expect(closeSession).not.toHaveBeenCalled();
  });

  it("turns the screen off, closes the session and cancels the reconnect", async () => {
    const { lcd, sendLoop } = liveSession();
    await settled(disconnect());
    expect(sendLoop.flush).toHaveBeenCalledTimes(1);
    expect(lcd.screenOff).toHaveBeenCalledTimes(1);
    expect(lcd.displayPilImage).not.toHaveBeenCalled();
    expect(sendLoop.flush.mock.invocationCallOrder[0]).toBeLessThan(
      lcd.screenOff.mock.invocationCallOrder[0]!,
    );
    expect(sendLoop.stop).toHaveBeenCalledTimes(1);
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(connection.wanted).toBe(false);
    expect(reconnectTimer.isPending).toBe(false);
    expect(connection.phase.kind).toBe("idle");
    expect(el["connectionBadge"]!.dataset["state"]).toBe("idle");
    expect(nextRetryResets()).toBe(true);
  });

  it("closes the port only after the pause that follows turning the screen off", async () => {
    const { lcd } = liveSession();
    const running = disconnect();
    await vi.advanceTimersByTimeAsync(49);
    expect(lcd.screenOff).toHaveBeenCalledTimes(1);
    expect(closeSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await running;
    expect(closeSession).toHaveBeenCalledTimes(1);
  });

  it("keeps the reconnect intent when asked to (system suspend)", async () => {
    liveSession();
    await settled(disconnect({ keepWantConnected: true }));
    expect(connection.wanted).toBe(true);
    expect(reconnectTimer.isPending).toBe(true);
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(nextRetryResets()).toBe(false);
  });

  it("does not open the port again before the computer sleeps, though the port poll still finds it", async () => {
    const serial = stubSerial([turingPort()]);
    fakeCloseSession();
    fakeSession();
    liveSession();
    connection.fellAsleep();
    await settled(disconnect({ keepWantConnected: true }));
    serial.getPorts.mockClear();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(serial.getPorts).toHaveBeenCalled();
    expect(openSession).not.toHaveBeenCalled();
    connection.wokeUp();
    await vi.advanceTimersByTimeAsync(3000);
    expect(openSession).toHaveBeenCalledTimes(1);
  });

  it("closes the session even when the screen could not be turned off", async () => {
    const { lcd } = liveSession();
    lcd.screenOff.mockRejectedValueOnce(new Error("usb gone"));
    await settled(disconnect());
    expect(elements.logger.warn).toHaveBeenCalledTimes(1);
    expect(closeSession).toHaveBeenCalledTimes(1);
  });

  it("logs every close failure the session reports", async () => {
    liveSession();
    vi.mocked(closeSession).mockImplementation((onError) => {
      onError?.("Closing port", new Error("gone"));
      return Promise.resolve();
    });
    await settled(disconnect());
    expect(elements.logger.warn).toHaveBeenCalledTimes(1);
  });

  it("does not drop a send loop that a concurrent reconnect installed meanwhile", async () => {
    const { sendLoop } = liveSession();
    const replacement = { flush: vi.fn(), stop: vi.fn() };
    sendLoop.flush.mockImplementationOnce(() => {
      state.sendLoop = replacement as never;
      return Promise.resolve();
    });
    await settled(disconnect());
    expect(state.sendLoop).toBe(replacement);
  });

  it("closes a half-open session that has a port but no LCD or send loop", async () => {
    state.serialPort = {} as never;
    await settled(disconnect());
    expect(closeSession).toHaveBeenCalledTimes(1);
  });

  it("does not turn the screen off when the LCD is already gone", async () => {
    const { sendLoop } = liveSession();
    state.lcd = null;
    await settled(disconnect());
    expect(sendLoop.stop).toHaveBeenCalledTimes(1);
    expect(closeSession).toHaveBeenCalledTimes(1);
  });

  it("lets a second call join the running teardown instead of turning off and closing twice", async () => {
    const { lcd, sendLoop } = liveSession();
    const command = heldPromise();
    lcd.screenOff.mockReturnValueOnce(command.promise);

    const first = disconnect();
    await vi.advanceTimersByTimeAsync(0);
    const second = disconnect();
    command.resolve();
    await settled(Promise.all([first, second]));

    expect(lcd.screenOff).toHaveBeenCalledTimes(1);
    expect(sendLoop.stop).toHaveBeenCalledTimes(1);
    expect(closeSession).toHaveBeenCalledTimes(1);
  });

  it("keeps the intent of a user disconnect that joins a suspend teardown", async () => {
    const { lcd } = liveSession();
    const command = heldPromise();
    lcd.screenOff.mockReturnValueOnce(command.promise);

    const suspend = disconnect({ keepWantConnected: true });
    await vi.advanceTimersByTimeAsync(0);
    const user = disconnect();
    command.resolve();
    await settled(Promise.all([suspend, user]));

    expect(connection.wanted).toBe(false);
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(nextRetryResets()).toBe(true);
  });

  it("takes back the wish for a connection while a suspend is closing the session", async () => {
    // Bug this catches: the display and its port are gone already, but the teardown still runs. A disconnect that finds
    // nothing to close and returns would let the app connect again after the wake-up.
    liveSession();
    const closing = heldPromise();
    vi.mocked(closeSession).mockImplementationOnce(() => {
      state.lcd = null;
      state.serialPort = null;
      return closing.promise;
    });
    const suspend = disconnect({ keepWantConnected: true });
    await vi.advanceTimersByTimeAsync(50);
    expect(state.serialPort).toBeNull();
    const user = disconnect();
    closing.resolve();
    await Promise.all([suspend, user]);
    expect(connection.wanted).toBe(false);
  });

  it("tears down again after the previous teardown has finished", async () => {
    liveSession();
    await settled(disconnect());
    liveSession();
    await settled(disconnect());
    expect(closeSession).toHaveBeenCalledTimes(2);
  });
});

/**
 * A granted serial port that is not a Turing panel.
 * @returns the fake port
 */
function foreignPort() {
  return { getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x0001 }) } as unknown as SerialPort;
}

describe("connection state details", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["portSelect"]!.value = "0";
    el["portSelect"]!.options = [];
    el["brightnessRange"]!.value = "15";
    el["btnOrient"]!.disabled = true;
    fakeCloseSession();
    fakeSession();
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("connection view", () => {
    it("enables the orientation button while connected and disables it again after the disconnect", async () => {
      stubSerial([turingPort()]);
      await connect();
      expect(el["btnOrient"]!.disabled).toBe(false);
      expect(el["retentionBtn"]!.disabled).toBe(false);
      await disconnect();
      expect(el["btnOrient"]!.disabled).toBe(true);
      expect(el["retentionBtn"]!.disabled).toBe(true);
    });

    it("starts the port polling when the connection returns to idle", async () => {
      const serial = stubSerial([turingPort()]);
      await connect();
      expect(portList.isPolling).toBe(false);
      await disconnect();
      expect(portList.isPolling).toBe(true);
      expect(serial.getPorts).toHaveBeenCalled();
    });

    it("stops the port polling when the connection is established", async () => {
      stubSerial([turingPort()]);
      vi.mocked(runInitSequence).mockImplementation(() => {
        // Something started the polling while the attempt was running.
        const { lcd } = state;
        state.lcd = null;
        portList.startPolling();
        state.lcd = lcd;
        return Promise.resolve(state.lcd as never);
      });
      await connect();
      expect(portList.isPolling).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("stops a running port poll as soon as a connect attempt begins", async () => {
      stubSerial([turingPort()]);
      portList.startPolling();
      await vi.advanceTimersByTimeAsync(0);
      expect(portList.isPolling).toBe(true);
      let pollingDuringInit: boolean | null = null;
      vi.mocked(runInitSequence).mockImplementation(() => {
        pollingDuringInit = portList.isPolling;
        return Promise.resolve(state.lcd as never);
      });
      await connect();
      expect(pollingDuringInit).toBe(false);
      // The interval is cleared, not only forgotten.
      expect(vi.getTimerCount()).toBe(0);
    });

    it("marks the attempt as running so a second connect is ignored", async () => {
      stubSerial([turingPort()]);
      const first = connect();
      const second = connect();
      await Promise.all([first, second]);
      expect(openSession).toHaveBeenCalledTimes(1);
    });
  });

  describe("choosing the port", () => {
    it("ignores a port that is not a Turing panel", async () => {
      const turing = portWithSerial("A");
      stubSerial([foreignPort(), turing]);
      await connect();
      expect(vi.mocked(openSession).mock.calls[0]?.[0]).toBe(turing);
    });

    it("opens no port without a selection, even when several are granted", async () => {
      stubSerial([portWithSerial("A"), portWithSerial("B")]);
      el["portSelect"]!.value = "";
      await connect();
      expect(openSession).not.toHaveBeenCalled();
    });

    it("lets the chooser only offer devices that can be a display", async () => {
      const serial = stubSerial([]);
      await connect({ viaUserGesture: true });
      const [{ filters }] = serial.requestPort.mock.calls[0] as unknown as [{ filters: SerialPortFilter[] }];
      expect(filters).toContainEqual(TURING_IDS);
      for (const ids of filters) {
        expect(matchPanel({ getInfo: () => ids as { usbVendorId: number } })).not.toBeNull();
      }
    });

    it("looks only at Turing ports when the panel re-enumerates after the RESET", async () => {
      const serial = stubSerial([portWithSerial("A")]);
      const after = portWithSerial("B");
      vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
        serial.getPorts.mockResolvedValue([foreignPort(), after]);
        await deps.reopenSession();
        return state.lcd as never;
      });
      await connect();
      expect(vi.mocked(openSession).mock.calls[1]?.[0]).toBe(after);
    });
  });

  describe("displays with other abilities", () => {
    it("sends no RESET to a display that has none, and does not count one either", async () => {
      stubSerial([turingPort()]);
      state.capabilities = { ...DEFAULT_CAPABILITIES, reset: false };
      failedRetries(1);
      vi.mocked(runInitSequence).mockRejectedValue(new Error("link dropped"));
      await connect();
      expect(vi.mocked(runInitSequence).mock.calls[0]?.[1]).toMatchObject({ resetFirst: false });
      expect(nextRetryResets()).toBe(true);
    });

    it("locks the brightness and says why only while the display cannot be dimmed", async () => {
      stubSerial([turingPort()]);
      state.capabilities = { ...DEFAULT_CAPABILITIES, dimming: false };
      await connect();
      expect(el["brightnessRange"]).toMatchObject({ disabled: true });
      expect(el["brightnessFixedNote"]).toMatchObject({ hidden: false });
      state.capabilities = DEFAULT_CAPABILITIES;
      await reconnectWithModel();
      expect(el["brightnessRange"]).toMatchObject({ disabled: false });
      expect(el["brightnessFixedNote"]).toMatchObject({ hidden: true });
    });

    const SOFTWARE = t("device.note.makerSoftware");
    const ROUND = t("device.note.round");

    it("shows no note, and no empty line, for a display without one", async () => {
      stubSerial([turingPort()]);
      await connect();
      expect(connection.phase.kind).toBe("connected");
      expect(el["deviceNotesElement"]).toMatchObject({ hidden: true });
    });

    it("shows the notes of a connected display, and none after a disconnect", async () => {
      stubUsbDisplay(0xa021);
      state.capabilities = { ...DEFAULT_CAPABILITIES, round: true };
      await connect();
      expect(shownNotes()).toBe(`${SOFTWARE} ${ROUND}`);
      await disconnect();
      expect(shownNotes()).toBeNull();
    });

    it("says to close the maker's software while the display cannot be opened", async () => {
      vi.useFakeTimers();
      stubUsbDisplay(0xa021);
      state.capabilities = { ...DEFAULT_CAPABILITIES, round: true };
      vi.mocked(openSession).mockRejectedValue(new Error("held by another program"));
      await connect();
      expect(el["connectionBadge"]!.dataset["state"]).toBe("error");
      expect(shownNotes()).toBe(SOFTWARE);
    });

    it("keeps that note while it reconnects after a loss", async () => {
      vi.useFakeTimers();
      const { getDevices } = stubUsbDisplay(0xa021);
      state.capabilities = { ...DEFAULT_CAPABILITIES, round: true };
      await connect();
      getDevices.mockResolvedValue([]);
      vi.mocked(openSession).mock.calls[0]?.[1]("unplugged");
      await vi.advanceTimersByTimeAsync(0);
      expect(el["connectionBadge"]!.dataset["state"]).toBe("connecting");
      expect(shownNotes()).toBe(SOFTWARE);
    });

    it("does not keep the note of a display that was disconnected", async () => {
      vi.useFakeTimers();
      const { getDevices } = stubUsbDisplay(0xa021);
      await connect();
      await disconnect();
      getDevices.mockResolvedValue([]);
      await connect();
      expect(shownNotes()).toBeNull();
    });

    it("shows the baud rate of a serial port, and USB for a display without one", async () => {
      stubSerial([turingPort()]);
      await connect();
      expect(el["telemetryLink"]!["textContent"]).toContain("115200");
      await disconnect();
      const serial = stubSerial([]);
      vi.stubGlobal("navigator", { serial, usb: { getDevices: async () => [new FakeUsbDevice()] } });
      await connect();
      expect(openSession).toHaveBeenCalledTimes(2);
      expect(el["telemetryLink"]!["textContent"]).not.toContain("115200");
    });

    it("never tries a display again by itself that did not identify itself", async () => {
      vi.useFakeTimers();
      stubSerial([turingPort()]);
      const allow = vi.spyOn(handshakeGate, "allowAgain");
      vi.mocked(openSession).mockRejectedValue(new UnrecognisedDisplayError());
      await connect();
      expect(connection.wanted).toBe(false);
      expect(allow).not.toHaveBeenCalled();
      // Neither a wait nor another model leads to a new attempt.
      await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS * 2);
      await reconnectWithModel();
      expect(openAttempts()).toBe(1);
      // Picking its model does, and so does the Connect button.
      state.displayModel = "trofeo-6.86";
      await reconnectWithModel();
      expect(openAttempts()).toBe(2);
      await connect({ viaUserGesture: true });
      expect(openAttempts()).toBe(3);
      expect(allow).toHaveBeenCalledTimes(1);
      allow.mockRestore();
    });

    it("connects again with another model, but not without a connection", async () => {
      stubSerial([turingPort()]);
      await reconnectWithModel();
      expect(openSession).not.toHaveBeenCalled();
      await connect();
      await reconnectWithModel();
      expect(openAttempts()).toBe(2);
      expect(connection.phase.kind).toBe("connected");
      expect(vi.mocked(runInitSequence).mock.calls[1]?.[1]).toMatchObject({ resetFirst: false });
    });

    it("tries another model at once while it waits for the next retry", async () => {
      vi.useFakeTimers();
      stubSerial([turingPort()]);
      vi.mocked(openSession).mockRejectedValueOnce(new Error("no answer"));
      await connect();
      expect(connection.phase.kind).toBe("idle");
      await reconnectWithModel();
      expect(connection.phase.kind).toBe("connected");
      expect(vi.getTimerCount()).toBe(0);
    });

    it("connects again when another model was picked while it was connecting", async () => {
      stubSerial([turingPort()]);
      vi.mocked(runInitSequence).mockImplementationOnce(async () => {
        state.displayModel = "xuanfang-3.5";
        return state.lcd as never;
      });
      await connect();
      expect(openAttempts()).toBe(2);
      expect(connection.phase.kind).toBe("connected");
    });

    it("opens a sleeping display where it wakes up", async () => {
      vi.useFakeTimers();
      const awake = { getInfo: () => ({ usbVendorId: 0x1d6b, usbProductId: 0x0106 }) } as never;
      const present: never[] = [];
      const sleeping = {
        getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0xca21 }),
        open: async () => undefined,
        close: async () => void (present[0] = awake),
      } as never;
      present[0] = sleeping;
      stubSerial(present);
      el["portSelect"]!.value = "0";
      const connecting = connect();
      // Still the first attempt, not a retry that finds the display awake.
      await vi.advanceTimersByTimeAsync(1500);
      expect(connection.isConnecting || connection.phase.kind === "connected").toBe(true);
      await vi.advanceTimersByTimeAsync(3500);
      await connecting;
      expect(vi.mocked(openSession).mock.calls.map(([opened]) => opened)).toEqual([awake]);
      // Awake it is another device, and the report names that one.
      expect(connectionFacts.snapshot().display).toMatchObject({ ids: { vendor: 0x1d6b, product: 0x0106 } });
    });

    it("ends the wake-up at once when the computer goes to sleep meanwhile", async () => {
      vi.useFakeTimers();
      const open = vi.fn(async () => undefined);
      stubSerial([
        {
          getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0xca21 }),
          open,
          close: async () => undefined,
        } as never,
      ]);
      const connecting = connect();
      await vi.advanceTimersByTimeAsync(1500);
      const knocks = open.mock.calls.length;
      expect(connection.isConnecting).toBe(true);
      connection.fellAsleep();
      await disconnect({ keepWantConnected: true });
      expect(connection.phase.kind).toBe("idle");
      await vi.advanceTimersByTimeAsync(5000);
      await connecting;
      expect(open).toHaveBeenCalledTimes(knocks);
      expect(openSession).not.toHaveBeenCalled();
      expect(connection.wanted).toBe(true);
    });

    it("closes a port that opened only after the user had disconnected", async () => {
      stubSerial([turingPort()]);
      let opened: () => void = vi.fn();
      vi.mocked(openSession).mockImplementation(async (port) => {
        await new Promise<void>((resolve) => (opened = resolve));
        state.serialPort = port;
        return { capabilities: DEFAULT_CAPABILITIES } as never;
      });
      const connecting = connect();
      await vi.waitFor(() => expect(openSession).toHaveBeenCalled());
      await disconnect();
      vi.mocked(closeSession).mockClear();
      opened();
      await connecting;
      expect(closeSession).toHaveBeenCalledTimes(1);
      expect(runInitSequence).not.toHaveBeenCalled();
      expect(connection.wanted).toBe(false);
    });

    it("waits for the panel that was reset, not for another display that is connected too", async () => {
      vi.useFakeTimers();
      const panel = portWithSerial("USB35INCHIPSV2");
      const other = { getInfo: () => ({ usbVendorId: 0x454d, usbProductId: 0x4e41 }) } as never;
      const present: SerialPort[] = [panel, other];
      stubSerial(present);
      failedRetries(1);
      vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
        present.shift();
        setTimeout(() => present.unshift(panel), 2000);
        return deps.reopenSession() as never;
      });
      const connecting = connect();
      await vi.advanceTimersByTimeAsync(4000);
      await connecting;
      expect(vi.mocked(openSession).mock.calls.map(([port]) => port)).toEqual([panel, panel]);
    });
  });

  describe("connect attempt", () => {
    it("remembers a RESET that was sent, so a failed init does not repeat it", async () => {
      stubSerial([turingPort()]);
      failedRetries(1);
      vi.mocked(runInitSequence).mockRejectedValue(new Error("link dropped"));
      await connect();
      expect(nextRetryResets()).toBe(false);
    });

    it("does not mark a RESET when none was sent", async () => {
      stubSerial([turingPort()]);
      vi.mocked(runInitSequence).mockRejectedValue(new Error("link dropped"));
      await connect();
      expect(nextRetryResets()).toBe(true);
    });

    it("does not submit a frame from the orientation step of the init sequence", async () => {
      stubSerial([turingPort()]);
      let framesDuringInit = -1;
      vi.mocked(openSession).mockImplementation((port) => {
        const lcd = { setOrientation: vi.fn(() => Promise.resolve()) } as never;
        state.serialPort = port;
        state.lcd = lcd;
        return Promise.resolve(lcd);
      });
      vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
        await deps.applyOrientation();
        framesDuringInit = vi.mocked(renderDiff).mock.calls.length;
        return state.lcd as never;
      });
      await connect();
      expect(framesDuringInit).toBe(0);
    });

    it("primes the pixel diff and sends the first frame once connected", async () => {
      stubSerial([turingPort()]);
      await connect();
      expect(resetPixelDiff).toHaveBeenCalledTimes(1);
      expect(renderDiff).toHaveBeenCalledTimes(1);
    });

    it("is idle again after a failed attempt", async () => {
      stubSerial([turingPort()]);
      vi.mocked(openSession).mockRejectedValueOnce(new Error("busy"));
      await connect();
      expect(connection.phase.kind).toBe("idle");
    });

    it("clears the RESET marker when the user dismissed the chooser", async () => {
      const dismissed = Object.assign(new Error("No port selected"), { name: "NotFoundError" });
      stubSerial([], dismissed);
      connection.resetSent();
      await connect({ viaUserGesture: true });
      expect(nextRetryResets()).toBe(true);
    });

    it("does not reconnect on the retry timer once a session exists", async () => {
      stubSerial([turingPort()]);
      vi.mocked(openSession).mockRejectedValueOnce(new Error("busy"));
      await connect();
      expect(reconnectTimer.isPending).toBe(true);
      markConnected();
      await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
      expect(openSession).toHaveBeenCalledTimes(1);
    });
  });

  describe("an attempt that a disconnect ended", () => {
    it("leaves the closing to the disconnect and schedules no retry", async () => {
      const serial = stubSerial([turingPort()]);
      const held = heldPromise();
      vi.mocked(runInitSequence).mockImplementation(async () => {
        await held.promise;
        throw new Error("writer closed");
      });
      const attempt = connect();
      await vi.advanceTimersByTimeAsync(0);
      serial.getPorts.mockResolvedValue([]);
      await disconnect({ keepWantConnected: true });
      held.resolve();
      await attempt;
      expect(closeSession).toHaveBeenCalledTimes(1);
      expect(reconnectTimer.isPending).toBe(false);
      expect(connection.shouldReconnect).toBe(true);
      expect(el["connectionBadge"]!.dataset["state"]).toBe("idle");
      expect(elements.logger.error).not.toHaveBeenCalled();
    });

    it("does not touch the session of the attempt after it", async () => {
      stubSerial([turingPort()]);
      const held = heldPromise();
      vi.mocked(runInitSequence).mockImplementationOnce(async () => {
        await held.promise;
        throw new Error("writer closed");
      });
      const first = connect();
      await vi.advanceTimersByTimeAsync(0);
      await disconnect({ keepWantConnected: true });
      // The port poll finds the device again and connects.
      await vi.advanceTimersByTimeAsync(0);
      expect(connection.phase.kind).toBe("connected");
      held.resolve();
      await first;
      expect(connection.phase.kind).toBe("connected");
      expect(closeSession).toHaveBeenCalledTimes(1);
      expect(connectionFacts.snapshot().connection.state).toBe("connected");
    });

    it("leaves an open session of the attempt after it alone when its own port opens late", async () => {
      stubSerial([turingPort()]);
      let openedLate: () => void = vi.fn();
      vi.mocked(openSession).mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => (openedLate = resolve));
        return { capabilities: DEFAULT_CAPABILITIES } as never;
      });
      const first = connect();
      await vi.advanceTimersByTimeAsync(0);
      await disconnect({ keepWantConnected: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(connection.phase.kind).toBe("connected");
      vi.mocked(closeSession).mockClear();
      openedLate();
      await first;
      expect(closeSession).not.toHaveBeenCalled();
      expect(connection.phase.kind).toBe("connected");
    });

    it("does not open the port again after the RESET", async () => {
      const serial = stubSerial([portWithSerial("A")]);
      const held = heldPromise();
      vi.mocked(runInitSequence).mockImplementationOnce(async (_lcd, _options, deps) => {
        await held.promise;
        await deps.reopenSession();
        return state.lcd as never;
      });
      const attempt = connect();
      await vi.advanceTimersByTimeAsync(0);
      serial.getPorts.mockResolvedValue([]);
      await disconnect();
      serial.getPorts.mockResolvedValue([portWithSerial("A")]);
      held.resolve();
      await attempt;
      expect(openSession).toHaveBeenCalledTimes(1);
      expect(connection.phase.kind).toBe("idle");
    });

    it("lets a disconnect that comes while a failed attempt cleans up decide what is next", async () => {
      stubSerial([]);
      el["portSelect"]!.value = "";
      vi.mocked(openSession).mockImplementation((port) => {
        state.serialPort = port;
        return Promise.reject(new Error("busy"));
      });
      const held = heldPromise();
      vi.mocked(closeSession).mockImplementationOnce(() => held.promise);
      const attempt = connect({ viaUserGesture: true });
      await vi.advanceTimersByTimeAsync(0);
      await disconnect();
      held.resolve();
      await attempt;
      expect(reconnectTimer.isPending).toBe(false);
      expect(connection.wanted).toBe(false);
      expect(el["connectionBadge"]!.dataset["state"]).toBe("idle");
    });
  });

  describe("connection loss", () => {
    it("is closing during the teardown and idle after it", async () => {
      const serial = stubSerial([turingPort()]);
      await connect();
      // The unplugged device is gone; a port that was still listed would be reconnected at once.
      serial.getPorts.mockResolvedValue([]);
      expect(connection.phase.kind).toBe("connected");
      const flagDuringClose: boolean[] = [];
      vi.mocked(closeSession).mockImplementationOnce(() => {
        flagDuringClose.push(connection.isClosing);
        state.lcd = null;
        state.serialPort = null;
        return Promise.resolve();
      });
      vi.mocked(openSession).mock.calls[0]?.[1]("test");
      await vi.advanceTimersByTimeAsync(0);
      expect(flagDuringClose).toEqual([true]);
      expect(connection.phase.kind).toBe("idle");
    });
  });

  describe("disconnect", () => {
    it("cancels the pending retry timer", async () => {
      const stale = vi.fn();
      stubSerial([]);
      liveSession();
      reconnectTimer.start(100, stale);
      await settled(disconnect());
      await vi.advanceTimersByTimeAsync(1000);
      expect(stale).not.toHaveBeenCalled();
    });

    it("restarts the port polling from scratch", async () => {
      const serial = stubSerial([]);
      portList.startPolling();
      await vi.advanceTimersByTimeAsync(0);
      liveSession();
      serial.getPorts.mockClear();
      await settled(disconnect());
      expect(serial.getPorts).toHaveBeenCalledTimes(1);
    });

    it("blocks new frames while the screen is turned off", async () => {
      stubSerial([]);
      const { sendLoop } = liveSession();
      const flagDuringFlush: boolean[] = [];
      sendLoop.flush.mockImplementationOnce(() => {
        flagDuringFlush.push(connection.isClosing);
        return Promise.resolve();
      });
      await settled(disconnect());
      expect(flagDuringFlush).toEqual([true]);
    });

    it("does not report a failure when the LCD is already gone", async () => {
      stubSerial([]);
      liveSession();
      state.lcd = null;
      await settled(disconnect());
      expect(elements.logger.warn).not.toHaveBeenCalled();
    });

    it("forgets the send loop and is idle", async () => {
      stubSerial([]);
      liveSession();
      await settled(disconnect());
      expect(state.sendLoop).toBeNull();
      expect(connection.phase.kind).toBe("idle");
    });
  });
});

describe("what the problem report records", () => {
  it("follows a connect, a loss and the reconnect", async () => {
    vi.useFakeTimers();
    stubSerial([turingPort()]);
    const before = connectionFacts.snapshot().connection;
    await connect();
    expect(connectionFacts.snapshot()).toMatchObject({
      display: { protocol: "revA", way: "serial", ids: { vendor: 0x1a86, product: 0x5722 } },
      connection: { state: "connected", connectedSince: expect.any(Number) },
    });

    vi.mocked(attachDisconnectListener).mock.calls.at(-1)![1]();
    expect(connectionFacts.snapshot().connection).toMatchObject({ state: "lost", losses: before.losses + 1 });
    expect(elements.logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(/Connection lost .* \[revA, USB 1a86:5722, step firstFrame\]$/),
    );
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
    expect(connectionFacts.snapshot().connection).toMatchObject({
      state: "connected",
      reconnects: before.reconnects + 1,
    });

    await settled(disconnect());
    expect(connectionFacts.snapshot().connection.state).toBe("idle");
  });

  it("records why and at which step a connect failed", async () => {
    stubSerial([turingPort()]);
    vi.mocked(openSession).mockRejectedValueOnce(new PortOpenError(new Error("busy")));
    await connect();
    expect(connectionFacts.snapshot().connection).toMatchObject({
      state: "failed",
      lastFailure: { code: "portUnavailable", step: "open" },
    });
    expect(elements.logger.error).toHaveBeenCalledWith(
      expect.stringContaining("[revA, USB 1a86:5722, step open]"),
    );
  });

  it("names an unsupported display instead of an older one", async () => {
    connectionFacts.found({ ids: null, way: "serial", protocol: "revA" });
    stubSerial([WEACT_SMALL]);
    await connect({ viaUserGesture: true });
    expect(connectionFacts.snapshot().display).toMatchObject({
      protocol: null,
      ids: { vendor: 0x1a86, product: 0xfe0c },
    });
    expect(connectionFacts.label()).toBe("unsupported, USB 1a86:fe0c, step open");
  });

  it("reports an unsupported display even when the devices cannot be listed again", async () => {
    connectionFacts.found({ ids: null, way: "serial", protocol: "revA" });
    const serial = stubSerial([]);
    vi.spyOn(portList, "choose").mockImplementationOnce(() => {
      serial.getPorts.mockRejectedValue(new Error("gone"));
      return Promise.reject(new UnsupportedDisplayError());
    });
    await connect({ viaUserGesture: true });
    expect(connectionFacts.snapshot().connection.lastFailure).toMatchObject({ code: "unsupported" });
    vi.restoreAllMocks();
  });

  it("ends the record of an attempt that a suspend ended, unless a newer one runs", async () => {
    vi.useFakeTimers();
    resetState();
    const serial = stubSerial([turingPort()]);
    let release: () => void = vi.fn();
    vi.spyOn(portList, "choose").mockImplementationOnce(async () => {
      await new Promise<void>((done) => (release = done));
      return turingPort();
    });
    const attempt = connect();
    serial.getPorts.mockResolvedValue([]);
    await disconnect({ keepWantConnected: true });
    release();
    await attempt;
    expect(connectionFacts.snapshot().connection.state).toBe("idle");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("does not take the step of an earlier connection for a chooser that fails", async () => {
    connectionFacts.connected();
    stubSerial([], new Error("broken"));
    await connect({ viaUserGesture: true });
    expect(connectionFacts.snapshot().connection.lastFailure).toMatchObject({ step: "open" });
  });
});

/**
 * The user's serial display and a HID device with the IDs of the Trofeo Vision.
 * @returns the connected serial ports, which a test may change
 */
function twoDisplays(): SerialPort[] {
  const granted = [turingPort()];
  const serial = stubSerial(granted);
  const device = new FakeTrofeo().hid();
  vi.stubGlobal("navigator", { serial, hid: { getDevices: async () => [device] } });
  return granted;
}

/** @returns the ports that were opened, "hid" for the HID display */
const opened = () =>
  vi.mocked(openSession).mock.calls.map(([port]) => (port instanceof HidPort ? "hid" : "serial"));

/**
 * Connect the serial display, then lose it.
 * @param granted the connected serial ports
 * @returns the lost one
 */
async function useAndUnplug(granted: SerialPort[]): Promise<SerialPort> {
  await connect();
  const own = granted.pop()!;
  await disconnect({ keepWantConnected: true });
  portList.stopPolling();
  return own;
}

describe("a HID display beside the display in use", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["portSelect"]!.value = "0";
    el["portSelect"]!.options = [];
    el["brightnessRange"]!.value = "15";
    state.settingsApplied = true;
    fakeCloseSession();
    fakeSession();
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("connects by itself while no other display was in use", async () => {
    const granted = twoDisplays();
    granted.pop();
    await portList.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(opened()).toEqual(["hid"]);
  });

  it("does not take the place of the other one while that is gone, and stays listed", async () => {
    const granted = twoDisplays();
    const own = await useAndUnplug(granted);
    await connect();
    await vi.advanceTimersByTimeAsync(3000);
    expect(opened()).toEqual(["serial"]);
    expect(el["portSelect"]!.replaceChildren).toHaveBeenLastCalledWith(expect.anything());
    expect(connection.wanted).toBe(true);
    granted.push(own);
    await vi.advanceTimersByTimeAsync(3000);
    expect(opened()).toEqual(["serial", "serial"]);
  });

  it("is left out by an automatic attempt also when the dropdown names it, which then names the used one", async () => {
    twoDisplays();
    await connect();
    await disconnect({ keepWantConnected: true });
    portList.stopPolling();
    el["portSelect"]!.value = "1";
    await connect();
    expect(opened()).toEqual(["serial", "serial"]);
    expect(el["portSelect"]!.value).toBe("0");
  });

  it("is used when the user picks it and clicks Connect", async () => {
    twoDisplays();
    await connect();
    await disconnect();
    // The port poll has listed the displays.
    await vi.advanceTimersByTimeAsync(0);
    el["portSelect"]!.value = "1";
    await connect({ viaUserGesture: true });
    expect(opened()).toEqual(["serial", "hid"]);
  });

  it("keeps the wish when the user's attempt is not recognised, and greets it no second time", async () => {
    const granted = twoDisplays();
    const own = await useAndUnplug(granted);
    vi.mocked(openSession).mockImplementationOnce(() => {
      handshakeGate.failed(TROFEO_KEY);
      return Promise.reject(new UnrecognisedDisplayError());
    });
    el["portSelect"]!.value = "0";
    await connect({ viaUserGesture: true });
    expect(connection.wanted).toBe(true);
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
    expect(opened()).toEqual(["serial", "hid"]);
    granted.push(own);
    await vi.advanceTimersByTimeAsync(3000);
    expect(opened()).toEqual(["serial", "hid", "serial"]);
  });

  it("is left out when it is blocked, also with nothing else in use", async () => {
    const granted = twoDisplays();
    granted.pop();
    handshakeGate.failed(TROFEO_KEY);
    await portList.refresh();
    await connect();
    expect(openSession).not.toHaveBeenCalled();
  });

  it("does not count a simulated display as the display in use", async () => {
    stubSerial([]);
    state.simulatedDisplaysEnabled = true;
    await portList.refresh();
    el["portSelect"]!.value = "0";
    await connect();
    expect(connection.phase.kind).toBe("connected");
    expect(handshakeGate.otherInUse(TROFEO_KEY)).toBe(false);
  });

  it("tries once more when a model was picked while the greeting ran", async () => {
    const granted = twoDisplays();
    granted.pop();
    vi.mocked(openSession).mockImplementationOnce(() => {
      // What the dropdown does: the pick, which lifts the block before the greeting has failed.
      state.displayModel = "trofeo-6.86";
      handshakeGate.allowAgain();
      handshakeGate.failed(TROFEO_KEY);
      return Promise.reject(new UnrecognisedDisplayError());
    });
    await connect();
    expect(opened()).toEqual(["hid", "hid"]);
    expect(connection.phase.kind).toBe("connected");
    expect(handshakeGate.isBlocked(TROFEO_KEY)).toBe(false);
  });

  it("does not repeat the picture while the screen is turned off", async () => {
    twoDisplays();
    await connect();
    const send = vi.fn(async () => undefined);
    const loop = new SendLoop(async () => true, { idle: { afterMs: 100, send } });
    loop.submit(new Uint8Array(1));
    await vi.advanceTimersByTimeAsync(0);
    state.sendLoop = loop;
    state.lcd = { screenOff: () => new Promise<void>((done) => setTimeout(done, 500)) } as never;
    const running = disconnect();
    await vi.advanceTimersByTimeAsync(1000);
    await running;
    expect(send).not.toHaveBeenCalled();
  });

  it("names another display to the gate", async () => {
    stubSerial([turingPort()]);
    await connect();
    expect(handshakeGate.otherInUse(TROFEO_KEY)).toBe(true);
    expect(handshakeGate.otherInUse(OTHER_DISPLAY)).toBe(false);
  });
});

/**
 * One HID display and no serial port.
 * @param device the HID device
 */
function stubHidOnly(device: object): void {
  vi.stubGlobal("navigator", {
    serial: { getPorts: async () => [] },
    hid: { getDevices: async () => [device] },
  });
}

describe("what the problem report records of a failed attempt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    Object.assign(connectionFacts, new ConnectionFacts(() => 0));
    el["portSelect"]!.value = "0";
    el["portSelect"]!.options = [];
    el["brightnessRange"]!.value = "15";
    state.settingsApplied = true;
    fakeCloseSession();
    fakeSession();
  });

  afterEach(() => {
    resetState();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("names the display that is being opened", async () => {
    stubSerial([turingPort()]);
    connectionFacts.found({ ids: null, way: "serial", protocol: null });
    vi.mocked(openSession).mockRejectedValueOnce(new PortOpenError(new Error("busy")));
    await connect();
    expect(connectionFacts.snapshot().display).toMatchObject({ protocol: "revA" });
  });

  it("names the step after the RESET at which the attempt ended", async () => {
    const serial = stubSerial([portWithSerial("A")]);
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
      serial.getPorts.mockResolvedValue([]);
      await deps.reopenSession();
      return state.lcd as never;
    });
    const attempt = connect();
    await vi.advanceTimersByTimeAsync(10_000);
    await attempt;
    expect(connectionFacts.snapshot().connection.lastFailure).toMatchObject({ step: "open" });
  });

  it("names the initialization when the session that was reopened fails there", async () => {
    stubSerial([portWithSerial("A")]);
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
      await deps.reopenSession();
      throw new Error("no answer");
    });
    await connect();
    expect(connectionFacts.snapshot().connection.lastFailure).toMatchObject({ step: "init" });
  });

  it("says nothing about the display once the connection is given up", async () => {
    connectionFacts.found({ ids: { vendor: 0x1b1c, product: 0x0c39 }, way: "hid", protocol: "corsair" });
    stubSerial([], Object.assign(new Error("none"), { name: "NotFoundError" }));
    await connect({ viaUserGesture: true });
    expect(connection.phase.kind).toBe("idle");
    expect(shownNotes()).toBeNull();
  });

  it("records no attempt when the user closed the chooser", async () => {
    stubSerial([], Object.assign(new Error("none"), { name: "NotFoundError" }));
    await connect({ viaUserGesture: true });
    expect(connectionFacts.snapshot().connection.state).toBe("idle");
  });

  it("names the unsupported device among the others, only when that was the failure", async () => {
    const other = { getInfo: () => ({ usbVendorId: 1, usbProductId: 2 }) } as unknown as SerialPort;
    stubSerial([other, WEACT_SMALL]);
    vi.spyOn(portList, "choose").mockRejectedValueOnce(new Error("broken"));
    await connect({ viaUserGesture: true });
    expect(connectionFacts.snapshot().display).toBeNull();
    vi.spyOn(portList, "choose").mockRejectedValueOnce(new UnsupportedDisplayError());
    await connect({ viaUserGesture: true });
    expect(connectionFacts.snapshot().display).toMatchObject({ ids: { product: 0xfe0c } });
  });

  it("does not try again at once after another failure, although the model changed meanwhile", async () => {
    stubSerial([turingPort()]);
    vi.mocked(openSession).mockImplementationOnce(() => {
      state.displayModel = "trofeo-6.86";
      return Promise.reject(new PortOpenError(new Error("busy")));
    });
    await connect();
    expect(openAttempts()).toBe(1);
  });

  it("leaves the record of a newer attempt alone when an older one ends", async () => {
    stubSerial([turingPort()]);
    let failFirst: (error: Error) => void = vi.fn();
    let endSecond: () => void = vi.fn();
    vi.spyOn(portList, "choose")
      .mockImplementationOnce(() => new Promise((_done, fail) => (failFirst = fail)))
      .mockImplementationOnce(() => new Promise((done) => (endSecond = () => done(null))));
    const first = connect();
    await disconnect({ keepWantConnected: true });
    const second = connect();
    failFirst(new Error("late"));
    await first;
    expect(connectionFacts.snapshot().connection.state).toBe("connecting");
    endSecond();
    await second;
  });

  it("tells the Trofeo Vision apart from the other HID displays", async () => {
    stubSerial([]);
    stubHidOnly(new FakeTextPanel("thermaltake").hid());
    await connect({ viaUserGesture: false });
    await portList.refresh();
    await connect();
    expect(handshakeGate.otherInUse(TROFEO_KEY)).toBe(true);
    await disconnect();
    stubHidOnly(new FakeTrofeo().hid());
    await connect({ viaUserGesture: true });
    expect(handshakeGate.otherInUse(TROFEO_KEY)).toBe(false);
  });
});
