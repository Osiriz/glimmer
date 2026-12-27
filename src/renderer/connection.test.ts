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
  telemetryLink: new FakeControlClass(),
  brightnessRange: new FakeControlClass(),
  btnConnect: new FakeControlClass(),
  btnOrient: new FakeControlClass(),
  retentionBtn: new FakeControlClass(),
  connectBtnLabel: new FakeControlClass(),
  connectionBadge: new FakeControlClass(),
  connectionText: new FakeControlClass(),
  liveBadge: new FakeControlClass(),
  orientationSelect: new FakeControlClass(),
  portSelect: new FakeControlClass(),
  screenViewport: new FakeControlClass(),
  websiteUrlInput: new FakeControlClass(),
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./scene", async () => ({
  drawClock: vi.fn(),
  ensureScene: vi.fn(),
  // The real size rule: orientation decides between 320x480 and 480x320.
  frameSize: (await import("./sceneCore")).frameSize,
  prepareWebsiteScene: vi.fn(),
  renderDiff: vi.fn(),
  resetPixelDiff: vi.fn(),
  resetScene: vi.fn(),
}));
vi.mock("./gallery", () => ({ drawGalleryImage: vi.fn(), prepareGallery: vi.fn() }));
vi.mock("./website", () => ({
  captureWebsiteFrame: vi.fn(),
  loadWebsiteUrl: vi.fn(),
  parseWebsiteUrl: vi.fn(),
}));
vi.mock("./loop", () => ({ startAnimation: vi.fn() }));
vi.mock("./serialSession", () => ({
  attachDisconnectListener: vi.fn(),
  closeSession: vi.fn(),
  openSession: vi.fn(),
}));
vi.mock("../shared/display/initSequence", () => ({ runInitSequence: vi.fn() }));
vi.mock("../sources/mediaplayer/options/priority", () => ({ applyMediaplayerPriority: vi.fn() }));
vi.mock("./templateSources", () => ({
  TEMPLATE_SOURCES: {
    steam: { autoLoad: vi.fn() },
    openrouter: { autoLoad: vi.fn() },
    unraid: { autoLoad: vi.fn() },
    weather: { autoLoad: vi.fn() },
  },
}));

import {
  applyOrientation,
  connect,
  disconnect,
  reconnectWithModel,
  refreshPorts,
  startPortPolling,
} from "./connection";
import { FakeUsbDevice } from "../testContracts/fakeUsbDevice";
import { connection, ConnectionMachine } from "./connectionMachine";
import { outage } from "./connectionOutage";
import { buildPortOptions } from "../shared/display/connectionLogic";
import { drawGalleryImage, prepareGallery } from "./gallery";
import { drawClock, ensureScene, prepareWebsiteScene, renderDiff, resetPixelDiff, resetScene } from "./scene";
import * as elements from "./elements";
import { runInitSequence } from "../shared/display/initSequence";
import { startAnimation } from "./loop";
import { applyMediaplayerPriority } from "../sources/mediaplayer/options/priority";
import { attachDisconnectListener, closeSession, openSession } from "./serialSession";
import { state } from "./state";
import { TEMPLATE_SOURCES } from "./templateSources";
import { captureWebsiteFrame, loadWebsiteUrl, parseWebsiteUrl } from "./website";
import { DEFAULT_CAPABILITIES, Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { setDisplaySize } from "./sceneCore";
import { RECONNECT_MAX_DELAY_MS } from "../shared/display/reconnectPolicy";
import { FatalSerialError, PortOpenError } from "../shared/display/serialErrors";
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
  if (state.portPollTimer) clearInterval(state.portPollTimer);
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  Object.assign(connection, new ConnectionMachine());
  outage.clear();
  Object.assign(state, {
    lcd: null,
    serialPort: null,
    portPollTimer: null,
    reconnectTimer: null,
    isRefreshingPorts: false,
    serialUnavailableLogged: false,
    settingsApplied: false,
    screenMode: "test",
    activeView: null,
    sendLoop: null,
    availablePorts: [],
    simulatedDisplaysEnabled: false,
    displaySize: TURING_3_5_SIZE,
    capabilities: DEFAULT_CAPABILITIES,
    displayModel: "auto",
    currentOrientation: Orientation.PORTRAIT,
    viewFrameDrawn: false,
  });
}

/** The connection is up, as after a successful connect. */
function markConnected(): void {
  connection.established(connection.beginConnect()!, "test port");
}

/** A connection is wanted, but the last attempt ended without one. */
function wantConnection(): void {
  connection.beginConnect();
  connection.ended();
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
  state.reconnectTimer = setTimeout(() => {}, 60_000);
  return { lcd, sendLoop };
}

/**
 * A live LCD on the shared state.
 * @returns the fake LCD
 */
function liveLcd() {
  const lcd = { setOrientation: vi.fn(() => Promise.resolve()) };
  state.lcd = lcd as never;
  return lcd;
}

describe("connect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    // refreshPorts() selects the first granted port as soon as one exists.
    el["portSelect"]!.value = "0";
    el["websiteUrlInput"]!.value = "";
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
    expect(state.portPollTimer).not.toBeNull();
    expect(state.reconnectTimer).toBeNull();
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
    expect(state.reconnectTimer).toBeNull();
    expect(state.portPollTimer).not.toBeNull();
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
    expect(state.portPollTimer).toBeNull();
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
    expect(vi.mocked(runInitSequence).mock.calls[0]?.[1].brightness).toBe(BRIGHTNESS_MAX);
  });

  it.each(["steam", "openrouter", "unraid", "weather"] as const)(
    "starts the %s card from the settings after connecting",
    async (mode) => {
      stubSerial([turingPort()]);
      state.screenMode = mode;
      await connect();
      expect(TEMPLATE_SOURCES[mode].autoLoad).toHaveBeenCalledTimes(1);
      for (const other of Object.keys(TEMPLATE_SOURCES)) {
        if (other !== mode) {
          expect(TEMPLATE_SOURCES[other as keyof typeof TEMPLATE_SOURCES].autoLoad).not.toHaveBeenCalled();
        }
      }
    },
  );

  it("lets the Media Player priority look at the display once it is connected and its content started", async () => {
    stubSerial([turingPort()]);
    state.screenMode = "steam";
    await connect();
    expect(applyMediaplayerPriority).toHaveBeenCalledTimes(1);
    const started = vi.mocked(TEMPLATE_SOURCES.steam.autoLoad).mock.invocationCallOrder[0]!;
    expect(vi.mocked(applyMediaplayerPriority).mock.invocationCallOrder[0]).toBeGreaterThan(started);
  });

  it("does not restart a template card that is already running", async () => {
    stubSerial([turingPort()]);
    state.screenMode = "steam";
    state.activeView = "steam";
    await connect();
    expect(TEMPLATE_SOURCES.steam.autoLoad).not.toHaveBeenCalled();
  });

  it("loads the saved website when it has a valid URL", async () => {
    stubSerial([turingPort()]);
    state.screenMode = "website";
    el["websiteUrlInput"]!.value = "https://example.org";
    const url = new URL("https://example.org");
    vi.mocked(parseWebsiteUrl).mockReturnValue(url);
    await connect();
    expect(loadWebsiteUrl).toHaveBeenCalledWith(url);
  });

  it("does not load a website without a URL or with an invalid one", async () => {
    stubSerial([turingPort()]);
    state.screenMode = "website";
    await connect();
    el["websiteUrlInput"]!.value = "nonsense";
    connection.ended();
    vi.mocked(parseWebsiteUrl).mockReturnValue(null);
    await connect();
    expect(loadWebsiteUrl).not.toHaveBeenCalled();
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
      expect(state.reconnectTimer).not.toBeNull();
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
      expect(state.reconnectTimer).toBeNull();
      expect(state.portPollTimer).not.toBeNull();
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
      expect(state.reconnectTimer).not.toBeNull();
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
      expect(state.reconnectTimer).not.toBeNull();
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
      expect(state.reconnectTimer).toBeNull();
      expect(nextRetryResets()).toBe(true);
    });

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
      expect(state.reconnectTimer).toBeNull();
    });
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
    expect(state.reconnectTimer).not.toBeNull();
  });

  it("applies the selected orientation inside the init sequence", async () => {
    stubSerial([turingPort()]);
    el["orientationSelect"]!.value = "landscape";
    const setOrientation = vi.fn(() => Promise.resolve());
    vi.mocked(openSession).mockImplementation((port) => {
      const lcd = { setOrientation } as never;
      state.serialPort = port;
      state.lcd = lcd;
      return Promise.resolve(lcd);
    });
    vi.mocked(runInitSequence).mockImplementation(async (_lcd, _options, deps) => {
      await deps.applyOrientation();
      return state.lcd as never;
    });
    await connect();
    expect(setOrientation).toHaveBeenCalledWith(Orientation.LANDSCAPE);
  });

  it("polls instead of retrying when a retry timer appeared during the attempt", async () => {
    const serial = stubSerial([turingPort()]);
    serial.getPorts.mockResolvedValueOnce([turingPort()]).mockResolvedValue([]);
    vi.mocked(runInitSequence).mockImplementation(() => {
      state.reconnectTimer = setTimeout(() => {}, 60_000);
      return Promise.reject(new Error("link dropped"));
    });
    await connect();
    expect(connection.reconnectAttempts).toBe(0);
    expect(state.portPollTimer).not.toBeNull();
  });

  it("treats the USB disconnect event of the port as a connection loss", async () => {
    const serial = stubSerial([turingPort()]);
    await connect();
    serial.getPorts.mockResolvedValue([]);
    const onDisconnect = vi.mocked(attachDisconnectListener).mock.calls[0]?.[1];
    onDisconnect?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(state.reconnectTimer).not.toBeNull();
  });

  it("replaces a pending retry when a new loss schedules another", async () => {
    const serial = stubSerial([turingPort()]);
    await connect();
    serial.getPorts.mockResolvedValue([]);
    const stale = vi.fn();
    state.reconnectTimer = setTimeout(stale, 500) as unknown as typeof state.reconnectTimer;
    vi.mocked(openSession).mock.calls[0]?.[1]("test");
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(state.reconnectTimer).not.toBeNull();
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS);
    expect(stale).not.toHaveBeenCalled();
  });

  it("cancels a pending retry when a connect starts", async () => {
    stubSerial([turingPort()]);
    const stale = vi.fn();
    state.reconnectTimer = setTimeout(stale, 100) as unknown as typeof state.reconnectTimer;
    await connect();
    await vi.advanceTimersByTimeAsync(1000);
    expect(stale).not.toHaveBeenCalled();
    expect(state.reconnectTimer).toBeNull();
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
    expect(state.reconnectTimer).toBeNull();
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

describe("refreshPorts and port polling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["portSelect"]!.value = "";
    el["portSelect"]!.options = [];
    fakeCloseSession();
    fakeSession();
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lists the granted ports and selects the first one", async () => {
    const ports = [portWithSerial("A"), portWithSerial("B")];
    stubSerial(ports);
    await refreshPorts();
    expect(el["portSelect"]!.replaceChildren).toHaveBeenCalledTimes(1);
    expect(el["portSelect"]!.value).toBe("0");
    expect(state.availablePorts).toEqual(ports);
    expect(state.isRefreshingPorts).toBe(false);
  });

  it("keeps the dropdown untouched when nothing changed", async () => {
    const ports = [portWithSerial("A")];
    stubSerial(ports);
    el["portSelect"]!.options = buildPortOptions(ports).map((o) => ({ value: o.value, textContent: o.text }));
    await refreshPorts();
    expect(el["portSelect"]!.replaceChildren).not.toHaveBeenCalled();
  });

  it("keeps the user's selection when its port is still there, even at a new position", async () => {
    const a = portWithSerial("A");
    const b = portWithSerial("B");
    state.availablePorts = [a, b];
    el["portSelect"]!.value = "1";
    stubSerial([b, a]);
    await refreshPorts();
    expect(el["portSelect"]!.value).toBe("0");
  });

  it("shows the hint and selects nothing when no port is granted", async () => {
    stubSerial([]);
    await refreshPorts();
    expect(el["portSelect"]!.replaceChildren).toHaveBeenCalledTimes(1);
    expect(el["portSelect"]!.value).toBe("");
  });

  it("skips while connected or while another refresh runs", async () => {
    const serial = stubSerial([turingPort()]);
    state.lcd = {} as never;
    await refreshPorts();
    state.lcd = null;
    state.isRefreshingPorts = true;
    await refreshPorts();
    expect(serial.getPorts).not.toHaveBeenCalled();
  });

  it("does nothing without the Web Serial API", async () => {
    vi.stubGlobal("navigator", {});
    await refreshPorts();
    expect(state.isRefreshingPorts).toBe(false);
  });

  it("logs a failing port query and stays usable", async () => {
    const serial = stubSerial([]);
    serial.getPorts.mockRejectedValueOnce(new Error("boom"));
    await refreshPorts();
    expect(elements.logger.error).toHaveBeenCalledTimes(1);
    expect(state.isRefreshingPorts).toBe(false);
  });

  it("connects by itself once settings are restored and a granted port exists", async () => {
    stubSerial([turingPort()]);
    state.settingsApplied = true;
    await refreshPorts();
    await vi.advanceTimersByTimeAsync(0);
    expect(openSession).toHaveBeenCalledTimes(1);
  });

  it("connects by itself to the port the user had selected", async () => {
    const ports = [portWithSerial("A"), portWithSerial("B")];
    stubSerial(ports);
    state.settingsApplied = true;
    state.availablePorts = ports;
    el["portSelect"]!.value = "1";
    await refreshPorts();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(openSession).mock.calls[0]?.[0]).toBe(ports[1]);
  });

  it("does not connect by itself before the settings are restored", async () => {
    stubSerial([turingPort()]);
    await refreshPorts();
    await vi.advanceTimersByTimeAsync(0);
    expect(openSession).not.toHaveBeenCalled();
  });

  it("connects again when the device is back after an automatic retry gave up", async () => {
    stubSerial([turingPort()]);
    connection.claimAutoStart();
    wantConnection();
    await refreshPorts();
    await vi.advanceTimersByTimeAsync(0);
    expect(openSession).toHaveBeenCalledTimes(1);
  });

  it("polls every 3 s and stops once a session exists", async () => {
    const serial = stubSerial([]);
    startPortPolling();
    await vi.advanceTimersByTimeAsync(0);
    expect(serial.getPorts).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(serial.getPorts).toHaveBeenCalledTimes(2);
    state.lcd = {} as never;
    await vi.advanceTimersByTimeAsync(3000);
    expect(state.portPollTimer).toBeNull();
    expect(serial.getPorts).toHaveBeenCalledTimes(2);
  });

  it("does not start a second poll timer or poll while connected", () => {
    const serial = stubSerial([]);
    startPortPolling();
    const timer = state.portPollTimer;
    startPortPolling();
    expect(state.portPollTimer).toBe(timer);
    resetState();
    state.lcd = {} as never;
    startPortPolling();
    expect(state.portPollTimer).toBeNull();
    expect(serial.getPorts).toHaveBeenCalledTimes(1);
  });
});

describe("simulated displays (development builds)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["portSelect"]!.value = "";
    el["portSelect"]!.options = [];
    el["websiteUrlInput"]!.value = "";
    el["brightnessRange"]!.value = "15";
    el["orientationSelect"]!.value = "portrait";
    fakeCloseSession();
    fakeSession();
    state.simulatedDisplaysEnabled = true;
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lists them after the granted ports, numbered on", async () => {
    const granted = portWithSerial("A");
    stubSerial([granted]);
    await refreshPorts();
    expect(state.availablePorts).toEqual([granted, ...simulatedPorts()]);
    const children = el["portSelect"]!.replaceChildren.mock.calls[0] as { value?: string }[];
    expect(children.map((child) => child.value)).toEqual(state.availablePorts.map((_port, i) => String(i)));
    expect(el["portSelect"]!.value).toBe("0");
  });

  it("keeps the hint selected when no port is granted, so Connect still opens the chooser", async () => {
    stubSerial([]);
    await refreshPorts();
    const children = el["portSelect"]!.replaceChildren.mock.calls[0] as { value?: string }[];
    expect(children.map((child) => child.value)).toEqual([
      "",
      ...simulatedPorts().map((_port, i) => String(i)),
    ]);
    expect(el["portSelect"]!.value).toBe("");
  });

  it("keeps the user's pick of a simulated display while the port poll runs", async () => {
    const granted = portWithSerial("A");
    state.availablePorts = [granted, ...simulatedPorts()];
    el["portSelect"]!.value = "2";
    stubSerial([granted]);
    await refreshPorts();
    expect(el["portSelect"]!.value).toBe("2");
  });

  it("keeps the pick of the first simulated display when no panel is granted and the list is rebuilt", async () => {
    state.availablePorts = [...simulatedPorts()];
    el["portSelect"]!.value = "0";
    // A real dropdown falls back to its first entry (the hint) when its options are replaced.
    el["portSelect"]!.replaceChildren.mockImplementation(() => {
      el["portSelect"]!.value = "";
    });
    stubSerial([]);
    await refreshPorts();
    expect(el["portSelect"]!.replaceChildren).toHaveBeenCalledTimes(1);
    expect(el["portSelect"]!.value).toBe("0");
    el["portSelect"]!.replaceChildren.mockReset();
  });

  it("offers none in a packaged build", async () => {
    state.simulatedDisplaysEnabled = false;
    const granted = portWithSerial("A");
    stubSerial([granted]);
    await refreshPorts();
    expect(state.availablePorts).toEqual([granted]);
  });

  it("never connects by itself when only simulated displays exist", async () => {
    state.settingsApplied = true;
    wantConnection();
    stubSerial([]);
    await refreshPorts();
    expect(openSession).not.toHaveBeenCalled();
    expect(connection.isConnecting).toBe(false);
  });

  it("still connects a granted panel by itself, not a simulated display", async () => {
    state.settingsApplied = true;
    const granted = portWithSerial("A");
    stubSerial([granted]);
    await refreshPorts();
    await vi.advanceTimersByTimeAsync(0);
    expect(openSession).toHaveBeenCalledTimes(1);
    expect(vi.mocked(openSession).mock.calls[0]?.[0]).toBe(granted);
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
    expect(state.reconnectTimer).toBeNull();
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
    expect(state.reconnectTimer).not.toBeNull();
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

  it("tears down again after the previous teardown has finished", async () => {
    liveSession();
    await settled(disconnect());
    liveSession();
    await settled(disconnect());
    expect(closeSession).toHaveBeenCalledTimes(2);
  });
});

describe("applyOrientation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["orientationSelect"]!.value = "landscape";
  });

  afterEach(() => {
    resetState();
    vi.useRealTimers();
  });

  it("does nothing without a display", async () => {
    await applyOrientation();
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("sends the orientation and redraws the test pattern", async () => {
    const lcd = liveLcd();
    await applyOrientation();
    expect(lcd.setOrientation).toHaveBeenCalledWith(Orientation.LANDSCAPE);
    expect(state.currentOrientation).toBe(Orientation.LANDSCAPE);
    expect(resetScene).toHaveBeenCalledTimes(1);
    expect(ensureScene).toHaveBeenCalledTimes(1);
    expect(drawClock).toHaveBeenCalledTimes(1);
    expect(renderDiff).toHaveBeenCalledTimes(1);
  });

  it("does not submit a frame when asked not to sync", async () => {
    liveLcd();
    await applyOrientation(false);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("redraws the gallery image in gallery mode", async () => {
    liveLcd();
    state.screenMode = "gallery";
    await applyOrientation();
    expect(prepareGallery).toHaveBeenCalledTimes(1);
    expect(drawGalleryImage).toHaveBeenCalledTimes(1);
    expect(ensureScene).not.toHaveBeenCalled();
  });

  it("captures the view again after a change of size", async () => {
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    const done = applyOrientation();
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(resetScene).toHaveBeenCalledTimes(1);
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(1);
  });

  it("starts the new pixel diff before the capture, which sends its frame at once", async () => {
    // Bug this catches: after a quarter turn the first frame was compared with a baseline of the old width.
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    const done = applyOrientation();
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resetPixelDiff).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(captureWebsiteFrame).mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("keeps the captured view frame when only the direction flips", async () => {
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    state.viewFrameDrawn = true;
    el["orientationSelect"]!.value = "reverse_portrait";
    const done = applyOrientation();
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(resetScene).not.toHaveBeenCalled();
    expect(prepareWebsiteScene).not.toHaveBeenCalled();
  });

  it("prepares a view mode that has no content yet without capturing", async () => {
    liveLcd();
    state.screenMode = "website";
    await applyOrientation();
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).not.toHaveBeenCalled();
  });

  it("captures the view again when the display turned out to have another size, with the same orientation", async () => {
    // The session reports the size of the panel (openSession) before the init sequence applies the orientation,
    // so the orientation step sees no change of size on its own: the frame of the old size must not be kept.
    liveLcd();
    state.screenMode = "weather";
    state.activeView = "weather";
    state.viewFrameDrawn = true;
    el["orientationSelect"]!.value = "portrait";
    setDisplaySize({ width: 480, height: 800 });
    const done = applyOrientation(false);
    await vi.advanceTimersByTimeAsync(250);
    await done;
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(1);
  });
});

// Placeholder until a promise hands out its settle function.
const noop = (): void => undefined;

/**
 * A granted serial port that is not a Turing panel.
 * @returns the fake port
 */
function foreignPort() {
  return { getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x0001 }) } as unknown as SerialPort;
}

/**
 * A pending `getPorts()` answer the test resolves by hand.
 * @returns the promise and the function that resolves it
 */
function deferredPorts() {
  let release: (ports: SerialPort[]) => void = noop;
  const promise = new Promise<SerialPort[]>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("connection state details", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetState();
    el["portSelect"]!.value = "0";
    el["portSelect"]!.options = [];
    el["websiteUrlInput"]!.value = "";
    el["brightnessRange"]!.value = "15";
    el["orientationSelect"]!.value = "portrait";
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
      expect(state.portPollTimer).toBeNull();
      await disconnect();
      expect(state.portPollTimer).not.toBeNull();
      expect(serial.getPorts).toHaveBeenCalled();
    });

    it("stops the port polling when the connection is established", async () => {
      stubSerial([turingPort()]);
      vi.mocked(runInitSequence).mockImplementation(() => {
        // Something started the polling while the attempt was running.
        state.portPollTimer = setInterval(() => {}, 3000);
        return Promise.resolve(state.lcd as never);
      });
      await connect();
      expect(state.portPollTimer).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("stops a running port poll as soon as a connect attempt begins", async () => {
      stubSerial([turingPort()]);
      startPortPolling();
      await vi.advanceTimersByTimeAsync(0);
      expect(state.portPollTimer).not.toBeNull();
      let timerDuringInit: unknown = "unset";
      vi.mocked(runInitSequence).mockImplementation(() => {
        timerDuringInit = state.portPollTimer;
        return Promise.resolve(state.lcd as never);
      });
      await connect();
      expect(timerDuringInit).toBeNull();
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

  describe("refreshPorts", () => {
    it("remembers that the missing Web Serial API was reported", async () => {
      vi.stubGlobal("navigator", {});
      await refreshPorts();
      expect(state.serialUnavailableLogged).toBe(true);
    });

    it("does not start a second query while one is running", async () => {
      const serial = stubSerial([turingPort()]);
      const first = refreshPorts();
      const second = refreshPorts();
      await Promise.all([first, second]);
      expect(serial.getPorts).toHaveBeenCalledTimes(1);
    });

    it("lists only the Turing ports", async () => {
      const turing = portWithSerial("A");
      stubSerial([foreignPort(), turing]);
      await refreshPorts();
      expect(state.availablePorts.length).toBe(1);
      expect(state.availablePorts[0]).toBe(turing);
    });

    it("builds one option element per port", async () => {
      stubSerial([portWithSerial("A"), portWithSerial("B")]);
      const createElement = vi.fn(() => ({}));
      vi.stubGlobal("document", { createElement });
      await refreshPorts();
      expect(createElement).toHaveBeenCalledTimes(2);
      expect(createElement).toHaveBeenCalledWith("option");
      const children = el["portSelect"]!.replaceChildren.mock.calls[0] as { value?: string }[];
      expect(children.map((child) => child.value)).toEqual(["0", "1"]);
    });

    it("selects the first port when the old selection is empty, whatever the old list was", async () => {
      const [a, b, c] = [portWithSerial("A"), portWithSerial("B"), portWithSerial("C")] as const;
      state.availablePorts = [a, b, c];
      el["portSelect"]!.value = "";
      stubSerial([c, a, b]);
      await refreshPorts();
      expect(el["portSelect"]!.value).toBe("0");
    });

    it("keeps the selection when it was the first entry of the old list", async () => {
      const a = portWithSerial("A");
      const b = portWithSerial("B");
      state.availablePorts = [a, b];
      el["portSelect"]!.value = "0";
      stubSerial([b, a]);
      await refreshPorts();
      expect(el["portSelect"]!.value).toBe("1");
    });

    it("does not start the automatic connect when a session appeared during the port query", async () => {
      const serial = stubSerial([]);
      const pending = deferredPorts();
      serial.getPorts.mockReturnValue(pending.promise);
      state.settingsApplied = true;
      wantConnection();
      const refresh = refreshPorts();
      state.lcd = {} as never;
      markConnected();
      pending.release([turingPort()]);
      await refresh;
      await vi.advanceTimersByTimeAsync(0);
      expect(openSession).not.toHaveBeenCalled();
    });

    it("remembers the automatic start even when the connect fails", async () => {
      stubSerial([turingPort()]);
      state.settingsApplied = true;
      vi.mocked(openSession).mockRejectedValue(new Error("busy"));
      await refreshPorts();
      await vi.advanceTimersByTimeAsync(0);
      expect(connection.phase.kind).toBe("idle");
      expect(connection.claimAutoStart()).toBe(false);
    });

    it("names the port the automatic connect picked, the selected one when there is one", async () => {
      const ports = [portWithSerial("A"), portWithSerial("B")];
      stubSerial(ports);
      state.settingsApplied = true;
      state.availablePorts = ports;
      el["portSelect"]!.value = "1";
      await refreshPorts();
      const first = vi.mocked(elements.logger.info).mock.calls[0]?.[0] ?? "";
      expect(first).toContain(describePort(ports[1]!));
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

    it("does not load a website for a URL field with only blanks", async () => {
      stubSerial([turingPort()]);
      state.screenMode = "website";
      el["websiteUrlInput"]!.value = "   ";
      vi.mocked(parseWebsiteUrl).mockReturnValue(new URL("https://example.org"));
      await connect();
      expect(loadWebsiteUrl).not.toHaveBeenCalled();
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
      expect(state.reconnectTimer).not.toBeNull();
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
      expect(state.reconnectTimer).toBeNull();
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
      expect(state.reconnectTimer).toBeNull();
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
      state.reconnectTimer = setTimeout(stale, 100) as unknown as typeof state.reconnectTimer;
      await settled(disconnect());
      await vi.advanceTimersByTimeAsync(1000);
      expect(stale).not.toHaveBeenCalled();
    });

    it("restarts the port polling from scratch", async () => {
      const serial = stubSerial([]);
      liveSession();
      state.portPollTimer = setInterval(() => {}, 3000);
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

  describe("applyOrientation", () => {
    beforeEach(() => {
      el["orientationSelect"]!.value = "reverse_portrait";
    });

    it.each([
      { title: "outside a view mode", mode: "test", drawn: true },
      { title: "in a view mode without a captured frame", mode: "weather", drawn: false },
    ] as const)("starts a new scene $title even when the size is the same", async ({ mode, drawn }) => {
      liveLcd();
      state.screenMode = mode;
      state.viewFrameDrawn = drawn;
      await applyOrientation();
      expect(resetScene).toHaveBeenCalledTimes(1);
    });

    it("starts a new scene in a view mode when the size changes, even with a captured frame", async () => {
      liveLcd();
      state.screenMode = "weather";
      state.viewFrameDrawn = true;
      el["orientationSelect"]!.value = "landscape";
      await applyOrientation();
      expect(resetScene).toHaveBeenCalledTimes(1);
    });

    it("primes the pixel diff in gallery mode", async () => {
      liveLcd();
      state.screenMode = "gallery";
      await applyOrientation();
      expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    });
  });
});
