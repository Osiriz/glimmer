import { HandshakeGate } from "../../../src/shared/display/handshakeGate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Orientation } from "../../../src/shared/display/panelDriver";
import type { PanelDriver, SerialWriter } from "../../../src/shared/display/panelDriver";
import { createSerialDriver } from "../../../src/shared/display/panelDrivers";
import { FakePort } from "../../../src/testContracts/fakePort";
import { Cmd, LcdCommRevA } from "../../../src/shared/display/drivers/lcdRevA";
import { DARK_WHITE, darkenedCopy } from "../../../src/shared/display/darkMode";
import { RETENTION_DURATION_MS, RETENTION_TICK_MS } from "../../../src/shared/display/imageRetention";
import { nextReconnectDelayMs } from "../../../src/shared/display/reconnectPolicy";
import { imageToRgb565LE } from "../../../src/shared/display/rgb565";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import { FatalSerialError, UnrecognisedDisplayError } from "../../../src/shared/display/serialErrors";
import { BRIGHTNESS_MAX, DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { TransferHistory } from "../../../src/shared/display/transferHistory";
import { SimulatedPanel } from "../display/simulatedPanel";
import type { DisplayLink } from "./connectionLifecycle";
import { DARK_MODE_CHECK_MS, DisplayEngine, frameSizeOf } from "./displayEngine";
import { ConnectionLifecycle } from "./connectionLifecycle";
import type { DisplayEngineOptions } from "./displayEngine";

const SIZE = { width: 32, height: 48 };

/**
 * A link into a simulated panel whose next bitmap command can be made to fail. It fails before the panel got any of
 * it: a bitmap cut off in the middle would leave the panel waiting for pixels, like a real one.
 */
class PanelLink implements DisplayLink {
  failNextBitmap = false;
  /** Bitmap commands that fail with an error the send loop retries. */
  transientFailures = 0;
  /** The next command with this code waits for `release()` before it reaches the panel. */
  holdCommand: number | null = null;
  held = false;
  release: () => void = () => undefined;
  // What the engine gave `openLink` to report a loss of the link on its own.
  onLost: (error: FatalSerialError) => void = () => undefined;
  /** The commands (6-byte headers) that reached the panel, in order. */
  readonly commands: number[] = [];
  readonly panel: SimulatedPanel;
  constructor(panel: SimulatedPanel) {
    this.panel = panel;
  }

  createDriver(): PanelDriver {
    return createSerialDriver({ protocol: "revA", size: SIZE }, this);
  }

  async write(data: Uint8Array): Promise<void> {
    if (this.holdCommand !== null && data.length === 6 && data[5] === this.holdCommand) {
      this.holdCommand = null;
      this.held = true;
      await new Promise<void>((resolve) => (this.release = resolve));
    }
    if (this.failNextBitmap && data.length === 6 && data[5] === Cmd.DISPLAY_BITMAP) {
      this.failNextBitmap = false;
      throw new FatalSerialError(new Error("EIO"));
    }
    if (this.transientFailures > 0 && data.length === 6 && data[5] === Cmd.DISPLAY_BITMAP) {
      this.transientFailures--;
      throw new Error("timeout");
    }
    if (data.length === 6) this.commands.push(data[5]!);
    this.panel.receive(data);
  }

  async drain(): Promise<void> {}
  async close(): Promise<void> {}
}

/**
 * A picture in one grey.
 * @param value the grey
 * @param size its size
 * @returns the picture
 */
function picture(value: number, size = SIZE): RgbaImage {
  const data = new Uint8Array(size.width * size.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([value, value, value, 255], i);
  return { data, width: size.width, height: size.height };
}

/**
 * An engine over one simulated panel (every connection opens the same one).
 * @param settings settings that differ from the defaults
 * @param overrides options that differ
 * @returns the engine, the panel's link and the options
 */
function setup(settings: Partial<AppSettings> = {}, overrides: Partial<DisplayEngineOptions> = {}) {
  const link = new PanelLink(new SimulatedPanel(SIZE));
  const options: DisplayEngineOptions = {
    openLink: vi.fn(async (onLost: (error: FatalSerialError) => void) => {
      link.onLost = onLost;
      return link;
    }),
    size: SIZE,
    settings: () => ({ ...DEFAULT_SETTINGS, ...settings }),
    resetOnStartup: false,
    history: new TransferHistory(),
    log: { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    sleep: () => new Promise((resolve) => setTimeout(resolve, 0)),
    random: () => 0.5,
    retryBaseDelayMs: 1,
    ...overrides,
  };
  return { engine: new DisplayEngine(options), link, options };
}

/**
 * Wait until a condition holds.
 * @param condition what to wait for
 */
async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 2000 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(condition()).toBe(true);
}

describe("frameSizeOf", () => {
  it("turns the size for the landscape orientations", () => {
    expect(frameSizeOf(SIZE, "portrait")).toEqual(SIZE);
    expect(frameSizeOf(SIZE, "reverse_portrait")).toEqual(SIZE);
    expect(frameSizeOf(SIZE, "landscape")).toEqual({ width: 48, height: 32 });
    expect(frameSizeOf(SIZE, "reverse_landscape")).toEqual({ width: 48, height: 32 });
  });
});

describe("DisplayEngine", () => {
  it("warns when a picture has to be sent again", async () => {
    const send = vi.spyOn(LcdCommRevA.prototype, "displayPilImage").mockRejectedValueOnce(new Error("busy"));
    try {
      const { engine, options } = setup();
      engine.submit(picture(10));
      engine.start();
      await until(() => send.mock.calls.length >= 2 && !engine.busy);
      expect(options.log.warn).toHaveBeenCalledTimes(1);
      expect(options.log.warn).toHaveBeenCalledWith(expect.stringContaining("busy"));
      await engine.stop();
    } finally {
      send.mockRestore();
    }
  });

  it("sends a picture handed over before the connection in full once connected, with the settings", async () => {
    const { engine, link, options } = setup({ brightness: 100 as number, orientation: "portrait" });
    engine.submit(picture(200));
    expect(engine.latestFrame()).toEqual(picture(200));
    engine.start();
    await until(() => engine.state === "connected" && options.history.list().length === 1);
    const state = link.panel.state();
    expect(state.screenOn).toBe(true);
    expect(state.brightness).toBe(BRIGHTNESS_MAX);
    expect(state.rgb565).toEqual(imageToRgb565LE(picture(200)));
    expect(options.history.list()[0]!.kind).toBe("full");
    expect(
      vi.mocked(options.log.debug).mock.calls.some(([message]) => message.startsWith("Frame: full")),
    ).toBe(true);
    await engine.stop();
  });

  it("takes over the size a connected panel names and asks for new content once", async () => {
    const size = { width: 480, height: 800 };
    const panel = new SimulatedPanel(size);
    let hand: ((data: Uint8Array) => void) | null = null;
    const port: SerialWriter = {
      write: async (data) => {
        if (data[0] === Cmd.HELLO) hand?.(new Uint8Array(6).fill(2));
        else panel.receive(data);
      },
      drain: async () => undefined,
      listen: (onData) => {
        hand = onData;
        return () => undefined;
      },
    };
    const link: DisplayLink = {
      createDriver: () => createSerialDriver({ protocol: "revA" }, port),
      close: async () => undefined,
    };
    const onSize = vi.fn();
    const { engine, options } = setup({ orientation: "landscape" }, { openLink: async () => link, onSize });
    engine.submit(picture(5, { width: 48, height: 32 }));
    engine.start();
    await until(() => engine.state === "connected");
    expect(onSize).toHaveBeenCalledTimes(1);
    expect(engine.frameSize()).toEqual({ width: 800, height: 480 });
    expect(engine.latestFrame()).toBeNull();
    engine.submit(picture(7, { width: 800, height: 480 }));
    await until(() => options.history.list().length === 1);
    engine.applyOrientation();
    await until(() => vi.mocked(options.log.info).mock.calls.length >= 4 && engine.state === "connected");
    expect(onSize).toHaveBeenCalledTimes(1);
    await engine.stop();
  });

  it.each([
    { ...SIZE, height: 2 * SIZE.height },
    { ...SIZE, width: 2 * SIZE.width },
  ])("takes over a size of which only one side is new: $width x $height", async (size) => {
    const onSize = vi.fn();
    const { engine, link } = setup({}, { onSize });
    const createDriver = link.createDriver.bind(link);
    link.createDriver = () => Object.assign(createDriver(), { getPortraitSize: () => size });
    engine.start();
    await until(() => engine.state === "connected");
    expect(onSize).toHaveBeenCalledTimes(1);
    expect(engine.frameSize()).toEqual(size);
    await engine.stop();
  });

  it("asks for new content when only the shape of the display is another", async () => {
    const onSize = vi.fn();
    const { engine, link } = setup({}, { onSize });
    const createDriver = link.createDriver.bind(link);
    link.createDriver = () => {
      const driver = createDriver();
      Object.defineProperty(driver, "capabilities", { value: { ...driver.capabilities, round: true } });
      return driver;
    };
    engine.start();
    await until(() => engine.state === "connected");
    expect(onSize).toHaveBeenCalledTimes(1);
    await engine.stop();
  });

  it("tells whoever listens that the preview changed", async () => {
    const onFrame = vi.fn();
    const { engine } = setup({}, { onFrame });
    engine.submit(picture(5));
    expect(onFrame).toHaveBeenCalledTimes(1);
    await engine.stop();
  });

  it("is not busy without a connection and between transfers", async () => {
    const { engine } = setup();
    expect(engine.busy).toBe(false);
    engine.start();
    await until(() => engine.state === "connected");
    expect(engine.busy).toBe(false);
    await engine.stop();
  });

  it("tells whether the connected display is a USB device without a serial port", async () => {
    for (const usb of [true, false]) {
      const { engine, link, options } = setup();
      vi.mocked(options.openLink).mockResolvedValue(Object.assign(link, usb ? { usb } : {}));
      expect(engine.usb).toBe(false);
      engine.start();
      await until(() => engine.state === "connected");
      expect(engine.usb).toBe(usb);
      await engine.stop();
    }
  });

  it("sends only what changed while connected", async () => {
    const { engine, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    engine.submit(picture(10));
    await until(() => options.history.list().length === 1);
    const next = picture(10);
    next.data.set([250, 250, 250, 255], 0);
    engine.submit(next);
    await until(() => options.history.list().length === 2);
    expect(options.history.list()[1]!.kind).toBe("region");
    await engine.stop();
  });

  it("works in landscape: the frame size and the panel turn", async () => {
    const { engine, link } = setup({ orientation: "landscape" });
    expect(engine.frameSize()).toEqual({ width: 48, height: 32 });
    engine.start();
    await until(() => engine.state === "connected");
    expect(link.panel.state().orientation).toBe(Orientation.LANDSCAPE);
    engine.submit(picture(90, { width: 48, height: 32 }));
    await until(() => link.panel.state().rgb565[0] !== 0);
    await engine.stop();
  });

  it("drops a picture of another size and says so once", async () => {
    const { engine, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    engine.submit(picture(10, { width: 48, height: 32 }));
    engine.submit(picture(10, { width: 48, height: 32 }));
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    // The sizes of the dropped picture and of the display are in the message.
    expect(vi.mocked(options.log.warn).mock.calls[0]![0]).toContain("48");
    expect(options.history.list()).toEqual([]);
    await engine.stop();
  });

  it("comes back after a failed transfer and sends the newest picture again in full", async () => {
    const states: string[] = [];
    const { engine, link, options } = setup({}, { onState: (state) => states.push(state) });
    engine.start();
    await until(() => engine.state === "connected");
    link.failNextBitmap = true;
    engine.submit(picture(120));
    await until(() => states.at(-1) === "connected" && states.includes("connecting"));
    expect(vi.mocked(options.openLink).mock.calls.length).toBeGreaterThanOrEqual(2);
    await until(() => link.panel.state().rgb565[0] !== 0);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(120)));
    expect(states).toContain("connecting");
    await engine.stop();
  });

  it("gives up a transfer that keeps failing and reconnects", async () => {
    const { engine, link, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    link.transientFailures = 100;
    engine.submit(picture(70));
    await until(() => vi.mocked(options.openLink).mock.calls.length >= 2);
    link.transientFailures = 0;
    await until(() => engine.state === "connected" && link.panel.state().rgb565[0] !== 0);
    await engine.stop();
  });

  it("applies a changed brightness at once, capped, and only while connected", async () => {
    let settings: AppSettings = { ...DEFAULT_SETTINGS, brightness: 20 };
    const { engine, link } = setup({}, { settings: () => settings });
    await engine.applyBrightness();
    engine.start();
    await until(() => engine.state === "connected");
    expect(link.panel.state().brightness).toBe(20);
    settings = { ...settings, brightness: 100 };
    await engine.applyBrightness();
    expect(link.panel.state().brightness).toBe(BRIGHTNESS_MAX);
    settings = { ...settings, brightness: 35 };
    await engine.applyBrightness();
    expect(link.panel.state().brightness).toBe(35);
    await engine.stop();
  });

  it("logs a brightness that could not be sent instead of throwing", async () => {
    const { engine, link, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    link.write = async () => {
      throw new Error("EIO");
    };
    await engine.applyBrightness();
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    // The reason is in the log (the text of the error is data, not wording).
    expect(vi.mocked(options.log.warn).mock.calls[0]![0]).toContain("EIO");
    link.write = async () => {
      throw "plain text";
    };
    await engine.applyBrightness();
    expect(options.log.warn).toHaveBeenCalledTimes(2);
    await engine.stop();
  });

  it("colours the LEDs with the primary colour of the moment, and logs a colour that could not be sent", async () => {
    const setLedColor = vi.spyOn(ConnectionLifecycle.prototype, "setLedColor").mockResolvedValue();
    let settings: AppSettings = { ...DEFAULT_SETTINGS, appHuePrimary: 128, ledBrightness: 100 };
    const { engine, options } = setup({}, { settings: () => settings, wallClock: () => 64_000 });
    await engine.applyLeds();
    expect(setLedColor).toHaveBeenLastCalledWith([0, 255, 255]);
    // The cycle has moved the colour half a turn on.
    settings = { ...settings, appHuePrimary: 64, appColorCycleSince: 0 };
    await engine.applyLeds();
    expect(setLedColor).toHaveBeenLastCalledWith([0, 255, 255]);
    setLedColor.mockRejectedValueOnce(new Error("EIO"));
    await engine.applyLeds();
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    setLedColor.mockRestore();
  });

  it("applies a changed orientation by connecting again without a reset, with the new size", async () => {
    let settings: AppSettings = DEFAULT_SETTINGS;
    const states: string[] = [];
    const { engine, link, options } = setup(
      {},
      { settings: () => settings, resetOnStartup: true, onState: (state) => states.push(state) },
    );
    engine.start();
    await until(() => engine.state === "connected");
    engine.submit(picture(50));
    await until(() => options.history.list().length === 1);
    const resets = vi.mocked(options.log.info).mock.calls.filter(([m]) => m.includes("resetting")).length;
    settings = { ...settings, orientation: "landscape" };
    engine.applyOrientation();
    expect(engine.latestFrame()).toBeNull();
    expect(engine.frameSize()).toEqual({ width: 48, height: 32 });
    await until(
      () => link.panel.state().orientation === Orientation.LANDSCAPE && engine.state === "connected",
    );
    expect(vi.mocked(options.log.info).mock.calls.filter(([m]) => m.includes("resetting"))).toHaveLength(
      resets,
    );
    expect(options.log.warn).not.toHaveBeenCalled();
    engine.submit(picture(90, { width: 48, height: 32 }));
    await until(() => link.panel.state().rgb565[0] !== 0);
    await engine.stop();
  });

  it("has nothing to reconnect while there is no connection", async () => {
    const { engine, options } = setup();
    engine.applyOrientation();
    expect(options.openLink).not.toHaveBeenCalled();
    await engine.stop();
  });

  it("finishes the running transfer before the screen goes off", async () => {
    const { engine, link, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    engine.submit(picture(60));
    await engine.stop();
    expect(options.history.list()).toHaveLength(1);
    expect(link.panel.state().screenOn).toBe(false);
    expect(engine.state).toBe("stopped");
  });

  it("sends the waiting picture too before it turns the screen off", async () => {
    const { engine, link, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    link.holdCommand = Cmd.DISPLAY_BITMAP;
    engine.submit(picture(60));
    await until(() => link.held);
    engine.submit(picture(90));
    const stopping = engine.stop();
    link.release();
    await stopping;
    expect(options.history.list().map((record) => record.kind)).not.toContain("failed");
    expect(options.history.list()).toHaveLength(2);
    expect(link.panel.state().screenOn).toBe(false);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(90)));
    // The screen goes off last: nothing is drawn after it.
    expect(link.commands.at(-1)).toBe(Cmd.SCREEN_OFF);
  });

  it("stops cleanly while the connection is still being set up (no picture pipeline yet)", async () => {
    const { engine, link, options } = setup();
    link.holdCommand = Cmd.SCREEN_ON;
    engine.start();
    await until(() => link.held);
    const stopping = engine.stop();
    link.release();
    await stopping;
    expect(options.log.warn).not.toHaveBeenCalled();
    expect(engine.state).toBe("stopped");
  });

  it("does not send a waiting picture over a link that was lost, and sends the newest one again on the new link", async () => {
    const { engine, link, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    link.holdCommand = Cmd.DISPLAY_BITMAP;
    engine.submit(picture(60));
    await until(() => link.held);
    engine.submit(picture(90));
    expect(engine.busy).toBe(true);
    link.onLost(new FatalSerialError(new Error("EIO")));
    // The reset after a loss opens the link twice in quick succession: waiting for exactly two calls could miss them.
    await until(() => vi.mocked(options.openLink).mock.calls.length >= 2);
    await until(() => engine.state === "connected");
    await until(() => options.history.list().length === 1);
    link.release();
    await until(() => options.history.list().length === 2);
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    // The interrupted transfer of 60, the full picture of 90 on the new link, and nothing else.
    expect(options.history.list()).toHaveLength(2);
    await engine.stop();
  });

  it("gives the reconnect delays the random source it was given", async () => {
    const sleep = vi.fn((_ms: number) => new Promise<void>(() => undefined));
    const openLink = vi.fn(async () => {
      throw new Error("no panel");
    });
    const { engine } = setup({}, { openLink, sleep, random: () => 0 });
    engine.start();
    await until(() => sleep.mock.calls.length >= 1);
    expect(sleep.mock.calls[0]![0]).toBe(nextReconnectDelayMs(0, () => 0));
    await engine.stop();
  });

  it("says again that a picture has the wrong size after the display was turned", async () => {
    let settings: AppSettings = DEFAULT_SETTINGS;
    const { engine, options } = setup({}, { settings: () => settings });
    engine.start();
    await until(() => engine.state === "connected");
    const wrong = picture(10, { width: 48, height: 32 });
    engine.submit(wrong);
    engine.submit(wrong);
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    // A turn of the display starts a new connection; its pictures are checked and reported anew.
    settings = { ...settings, orientation: "reverse_portrait" };
    engine.applyOrientation();
    await until(() => vi.mocked(options.openLink).mock.calls.length === 2 && engine.state === "connected");
    engine.submit(wrong);
    expect(options.log.warn).toHaveBeenCalledTimes(2);
    await engine.stop();
  });

  it("knows whether the connected panel can dim, and connects again for another model", async () => {
    let variant = 0x01;
    const { engine, options } = setup(
      {},
      {
        openLink: vi.fn(async () => {
          const port = new FakePort((data) =>
            data[0] === 0xca
              ? Uint8Array.of(0xca, 0x48, 0x45, 0x4c, 0x4c, 0x4f, 0x0a, variant, 0, 0xca)
              : null,
          );
          return {
            createDriver: () => createSerialDriver({ protocol: "revB" }, port),
            close: async () => undefined,
          };
        }),
      },
    );
    expect(engine.capabilities.dimming).toBe(true);
    engine.applyModel();
    engine.start();
    await until(() => engine.state === "connected");
    expect(engine.capabilities.dimming).toBe(false);
    variant = 0x11;
    engine.applyModel();
    await until(() => vi.mocked(options.openLink).mock.calls.length === 2 && engine.state === "connected");
    expect(engine.capabilities.dimming).toBe(true);
    await engine.stop();
  });

  it("lets a blocked display be asked again when a model is picked", async () => {
    const gate = new HandshakeGate();
    gate.failed("0416:5302");
    const { engine } = setup({}, { gate });
    engine.applyModel();
    expect(gate.isBlocked("0416:5302")).toBe(false);
    await engine.stop();
  });

  it("sends no picture after the command that turns the screen off", async () => {
    const { engine, link } = setup();
    engine.submit(picture(10));
    engine.start();
    await until(() => engine.state === "connected" && !engine.busy);
    link.holdCommand = Cmd.SCREEN_OFF;
    const stopping = engine.stop();
    await until(() => link.held);
    engine.submit(picture(200));
    link.release();
    await stopping;
    expect(link.commands.slice(link.commands.indexOf(Cmd.SCREEN_OFF))).not.toContain(Cmd.DISPLAY_BITMAP);
  });

  it("asks a display again that did not identify itself while a model was picked", async () => {
    const gate = new HandshakeGate();
    const panel = new PanelLink(new SimulatedPanel(SIZE));
    let fail = true;
    let release!: () => void;
    const openLink = vi.fn(async (): Promise<DisplayLink> => {
      if (!fail) return panel;
      fail = false;
      await new Promise<void>((resolve) => (release = resolve));
      gate.failed("0416:5302");
      throw new UnrecognisedDisplayError();
    });
    const { engine } = setup({}, { gate, openLink });
    engine.start();
    await until(() => openLink.mock.calls.length === 1);
    engine.applyModel();
    // The greeting fails after the pick and blocks the display again.
    release();
    await until(() => engine.state === "connected");
    expect(gate.isBlocked("0416:5302")).toBe(false);
    await engine.stop();
  });

  it("passes the reset check on, and works with the default timers", async () => {
    const watchReset = vi.fn(async () => true);
    const { engine } = setup({}, { resetOnStartup: true, watchReset });
    engine.start();
    await until(() => engine.state === "connected");
    expect(watchReset).toHaveBeenCalledTimes(1);
    await engine.stop();

    const panel = new PanelLink(new SimulatedPanel(SIZE));
    const bare = new DisplayEngine({
      openLink: async () => panel,
      size: SIZE,
      settings: () => DEFAULT_SETTINGS,
      resetOnStartup: false,
      history: new TransferHistory(),
      log: { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    });
    bare.start();
    await until(() => bare.state === "connected");
    await bare.stop();
    expect(bare.state).toBe("stopped");
  });
});

describe("DisplayEngine, dark mode", () => {
  /** 12:00 and 23:00 of one day, in local time. */
  const NOON = new Date(2026, 5, 15, 12, 0, 0).getTime();
  const LATE = new Date(2026, 5, 15, 23, 0, 0).getTime();
  const NIGHT = { darkModeEnabled: true, darkModeFrom: 22 * 60, darkModeTo: 6 * 60 };

  it("sends and previews the picture darkened while the mode is on, and the source picture is kept", async () => {
    const colour = picture(255);
    colour.data.set([255, 0, 0, 255], 0);
    const { engine, link, options } = setup({ ...NIGHT }, { wallClock: () => LATE });
    engine.submit(colour);
    expect(engine.latestFrame()).toEqual(darkenedCopy(colour));
    expect(engine.latestFrame()).toBe(engine.latestFrame());
    expect([...colour.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    engine.start();
    await until(() => engine.state === "connected" && options.history.list().length === 1);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(darkenedCopy(colour)));
    expect(engine.latestFrame()!.data[4]).toBe(DARK_WHITE);
    await engine.stop();
  });

  it("sends the picture as it is while the mode is off or outside its period", async () => {
    const { engine, link, options } = setup({ ...NIGHT }, { wallClock: () => NOON });
    const colour = picture(255);
    engine.submit(colour);
    expect(engine.latestFrame()).toBe(colour);
    engine.start();
    await until(() => engine.state === "connected" && options.history.list().length === 1);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(colour));
    await engine.stop();
  });

  it("is never dark with the switch off, whatever the period", () => {
    const { engine } = setup({ ...NIGHT, darkModeEnabled: false }, { wallClock: () => LATE });
    const colour = picture(255);
    engine.submit(colour);
    expect(engine.latestFrame()).toBe(colour);
  });

  it("uses the wall clock of the machine when none is given", () => {
    const { engine } = setup({ darkModeEnabled: true });
    const colour = picture(255);
    engine.submit(colour);
    expect(engine.latestFrame()).toEqual(darkenedCopy(colour));
  });

  it("sends the same picture again when the mode starts, and again when it ends", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let clock = NOON;
      const onFrame = vi.fn();
      const { engine, link, options } = setup({ ...NIGHT }, { wallClock: () => clock, onFrame });
      engine.start();
      await until(() => engine.state === "connected");
      engine.submit(picture(255));
      await until(() => options.history.list().length === 1);
      expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(255)));
      onFrame.mockClear();

      // Nothing changes while the time stays outside the period.
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      expect(onFrame).not.toHaveBeenCalled();

      clock = LATE;
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      expect(onFrame).toHaveBeenCalledTimes(1);
      await until(() => options.history.list().length === 2);
      expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(darkenedCopy(picture(255))));

      // Still dark: no second transfer.
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      expect(onFrame).toHaveBeenCalledTimes(1);

      clock = NOON;
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      expect(onFrame).toHaveBeenCalledTimes(2);
      await until(() => options.history.list().length === 3);
      expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(255)));
      await engine.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("still sends the picture when the preview was looked at before the check ran", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let clock = NOON;
      const { engine, link, options } = setup({ ...NIGHT }, { wallClock: () => clock });
      engine.start();
      await until(() => engine.state === "connected");
      engine.submit(picture(255));
      await until(() => options.history.list().length === 1);
      clock = LATE;
      // The page asks for the preview right after the mode started, before the check: it must not hide the change.
      expect(engine.latestFrame()!.data[0]).toBe(DARK_WHITE);
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      await until(() => options.history.list().length === 2);
      expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(darkenedCopy(picture(255))));
      await engine.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("notices a change of the settings within a second", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let settings: AppSettings = { ...DEFAULT_SETTINGS };
      const { engine } = setup({}, { settings: () => settings, wallClock: () => LATE });
      engine.start();
      engine.submit(picture(255));
      const before = engine.latestFrame();
      settings = { ...DEFAULT_SETTINGS, ...NIGHT };
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      expect(engine.latestFrame()).not.toBe(before);
      expect(engine.latestFrame()!.data[0]).toBe(DARK_WHITE);
      await engine.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("has nothing to check before the first picture and after a turn of the display", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const onFrame = vi.fn();
      const { engine } = setup({ ...NIGHT }, { wallClock: () => LATE, onFrame });
      engine.start();
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      engine.submit(picture(255));
      engine.applyOrientation();
      onFrame.mockClear();
      await vi.advanceTimersByTimeAsync(DARK_MODE_CHECK_MS);
      expect(onFrame).not.toHaveBeenCalled();
      expect(engine.latestFrame()).toBeNull();
      await engine.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts one check only, however often it is started, and stops it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { engine } = setup({ ...NIGHT }, { wallClock: () => LATE });
      engine.start();
      engine.start();
      expect(vi.getTimerCount()).toBe(1);
      await engine.stop();
      expect(vi.getTimerCount()).toBe(0);
      await engine.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Stop an engine while the clock of the test goes on.
 * @param engine the engine
 */
async function stop(engine: DisplayEngine): Promise<void> {
  const stopped = engine.stop();
  await vi.advanceTimersByTimeAsync(1000);
  await stopped;
}

describe("a run against image retention", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /**
   * A connected engine that shows a picture.
   * @param settings settings that differ from the defaults
   * @returns the engine, the link, and the grey (the first byte) the panel shows
   */
  async function connected(settings: Partial<AppSettings> = {}) {
    const onRetention = vi.fn();
    const made = setup(settings, { onRetention });
    made.engine.submit(picture(200));
    made.engine.start();
    await vi.advanceTimersByTimeAsync(100);
    expect(made.engine.state).toBe("connected");
    return { ...made, onRetention, panel: () => made.link.panel.state().rgb565 };
  }
  const WHITE = imageToRgb565LE(picture(255));
  const BLACK = imageToRgb565LE(picture(0));

  it("does not start without a connection", () => {
    const { engine } = setup();
    expect(engine.startRetention()).toBe(false);
    expect(engine.retentionRemainingMs).toBeNull();
  });

  it("shows white and black in turn, not darkened, and the newest content after a minute", async () => {
    const { engine, panel, onRetention } = await connected({
      darkModeEnabled: true,
      darkModeFrom: 0,
      darkModeTo: 0,
    });
    expect(engine.startRetention()).toBe(true);
    expect(engine.retentionRemainingMs).toBe(RETENTION_DURATION_MS);
    expect(onRetention).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RETENTION_TICK_MS / 2);
    expect(panel()).toEqual(WHITE);
    await vi.advanceTimersByTimeAsync(RETENTION_TICK_MS);
    expect(panel()).toEqual(BLACK);
    engine.submit(picture(90));
    await vi.advanceTimersByTimeAsync(1);
    expect(panel()).toEqual(BLACK);
    expect(engine.latestFrame()).toEqual(darkenedCopy(picture(90)));
    await vi.advanceTimersByTimeAsync(RETENTION_TICK_MS);
    expect(panel()).toEqual(WHITE);

    await vi.advanceTimersByTimeAsync(RETENTION_DURATION_MS);
    expect(engine.retentionRemainingMs).toBeNull();
    expect(panel()).toEqual(imageToRgb565LE(darkenedCopy(picture(90))));
    expect(onRetention).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1); // only the check of the dark mode is left
    await stop(engine);
  });

  it("waits until a picture is through before it sends the next one", async () => {
    const { engine, link, panel, options } = await connected();
    const before = options.history.list().length;
    link.holdCommand = Cmd.DISPLAY_BITMAP;
    engine.startRetention();
    // An odd number of ticks: black would be waiting now.
    await vi.advanceTimersByTimeAsync(3 * RETENTION_TICK_MS);
    expect(link.held).toBe(true);
    link.release();
    await vi.advanceTimersByTimeAsync(RETENTION_TICK_MS / 2);
    expect(panel()).toEqual(WHITE);
    expect(options.history.list().length).toBe(before + 1);
    await stop(engine);
  });

  it("goes on when it is started twice, and ends early with the content", async () => {
    const { engine, panel, onRetention } = await connected();
    engine.startRetention();
    await vi.advanceTimersByTimeAsync(5000);
    expect(engine.startRetention()).toBe(true);
    expect(engine.retentionRemainingMs).toBe(RETENTION_DURATION_MS - 5000);
    engine.stopRetention();
    engine.stopRetention();
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.retentionRemainingMs).toBeNull();
    expect(panel()).toEqual(imageToRgb565LE(picture(200)));
    expect(onRetention).toHaveBeenCalledTimes(2);
    await stop(engine);
  });

  it("has no content to send again when no source drew anything yet", async () => {
    const { engine, options } = setup();
    engine.start();
    await vi.advanceTimersByTimeAsync(100);
    engine.startRetention();
    await vi.advanceTimersByTimeAsync(1);
    engine.stopRetention();
    await vi.advanceTimersByTimeAsync(1);
    expect(options.history.list()).toHaveLength(1);
    await stop(engine);
  });

  it("ends with the connection, and the next one starts with the content", async () => {
    const { engine, link, panel } = await connected();
    engine.startRetention();
    await vi.advanceTimersByTimeAsync(1);
    link.onLost(new FatalSerialError(new Error("EIO")));
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.retentionRemainingMs).toBeNull();
    expect(engine.state).toBe("connected");
    expect(panel()).toEqual(imageToRgb565LE(picture(200)));
    await stop(engine);
  });

  it("ends when the display is turned, and fills the turned display", async () => {
    const settings: Partial<AppSettings> = { orientation: "portrait" };
    const { engine, options } = setup({}, { settings: () => ({ ...DEFAULT_SETTINGS, ...settings }) });
    engine.start();
    await vi.advanceTimersByTimeAsync(100);
    engine.startRetention();
    settings.orientation = "landscape";
    engine.applyOrientation();
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.retentionRemainingMs).toBeNull();
    const sent = options.history.list().length;
    engine.startRetention();
    await vi.advanceTimersByTimeAsync(1);
    expect(options.history.list().length).toBe(sent + 1);
    await stop(engine);
  });

  it("does not hold up the end of the server", async () => {
    const { engine } = await connected();
    engine.startRetention();
    await stop(engine);
    expect(engine.retentionRemainingMs).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a picture over the content", () => {
  it("is shown instead of the content, which comes back in its newest state", async () => {
    const onFrame = vi.fn();
    const { engine, link } = setup({}, { onFrame });
    engine.start();
    await until(() => engine.state === "connected");
    engine.submit(picture(200));
    await until(() => !engine.busy);
    engine.showOverlay(picture(90));
    await until(() => !engine.busy);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(90)));
    expect(engine.latestFrame()).toEqual(picture(90));
    onFrame.mockClear();
    engine.submit(picture(120));
    expect(onFrame).not.toHaveBeenCalled();
    expect(engine.latestFrame()).toEqual(picture(90));
    engine.showOverlay(null);
    await until(() => !engine.busy);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(120)));
    onFrame.mockClear();
    engine.showOverlay(null);
    expect(onFrame).not.toHaveBeenCalled();
    await engine.stop();
  });

  it("does not stay on the display when no source drew anything yet", async () => {
    const { engine, link } = setup({ orientation: "landscape" });
    engine.start();
    await until(() => engine.state === "connected");
    const size = { width: 48, height: 32 };
    engine.showOverlay(picture(90, size));
    await until(() => !engine.busy);
    engine.showOverlay(null);
    await until(() => !engine.busy);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(0, size)));
    await engine.stop();
  });

  it("is sent once the display is connected, and dropped when the display is turned", async () => {
    const { engine, link } = setup();
    engine.submit(picture(200));
    engine.showOverlay(picture(90));
    engine.start();
    await until(() => engine.state === "connected" && !engine.busy);
    expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(90)));
    engine.applyOrientation();
    expect(engine.latestFrame()).toBeNull();
    await engine.stop();
  });
});

/** @param link the link whose displays are round from now on */
function makeRound(link: PanelLink): void {
  const createDriver = link.createDriver.bind(link);
  link.createDriver = () => {
    const driver = createDriver();
    Object.defineProperty(driver, "capabilities", { value: { ...driver.capabilities, round: true } });
    return driver;
  };
}

describe("DisplayEngine, a round display", () => {
  it("asks for new content once, not again when the same display is connected again", async () => {
    const onSize = vi.fn();
    const { engine, link, options } = setup({}, { onSize });
    makeRound(link);
    engine.start();
    await until(() => engine.state === "connected");
    engine.applyOrientation();
    await until(() => vi.mocked(options.openLink).mock.calls.length === 2 && engine.state === "connected");
    expect(onSize).toHaveBeenCalledTimes(1);
    await engine.stop();
  });

  it("asks once when size and shape are both new", async () => {
    const onSize = vi.fn();
    const { engine, link } = setup({}, { onSize, size: { width: 16, height: 16 } });
    makeRound(link);
    engine.start();
    await until(() => engine.state === "connected");
    expect(onSize).toHaveBeenCalledTimes(1);
    await engine.stop();
  });

  it("connects when nobody asks to be told", async () => {
    const { engine, link, options } = setup();
    makeRound(link);
    engine.start();
    await until(() => engine.state === "connected");
    // At the first go, not after a failed one.
    expect(options.openLink).toHaveBeenCalledTimes(1);
    await engine.stop();
  });
});

describe("DisplayEngine without a handshake memory", () => {
  it("connects at once when a model was picked while a greeting failed", async () => {
    const panel = new PanelLink(new SimulatedPanel(SIZE));
    let release: (() => void) | undefined;
    const openLink = vi.fn(async (): Promise<DisplayLink> => {
      if (openLink.mock.calls.length > 1) return panel;
      await new Promise<void>((resolve) => (release = resolve));
      throw new UnrecognisedDisplayError();
    });
    const { engine } = setup({}, { openLink });
    engine.start();
    await until(() => release !== undefined);
    engine.applyModel();
    release?.();
    await until(() => engine.state === "connected");
    await engine.stop();
  });
});

describe("DisplayEngine, retries", () => {
  it("warns once for a transfer that is tried several times", async () => {
    const { engine, link, options } = setup();
    engine.start();
    await until(() => engine.state === "connected");
    link.transientFailures = 3;
    engine.submit(picture(70));
    await until(() => link.panel.state().rgb565[0] !== 0);
    expect(options.log.warn).toHaveBeenCalledTimes(1);
    await engine.stop();
  });

  it("waits as long before a retry as it was told to", async () => {
    vi.useFakeTimers();
    try {
      const { engine, link } = setup({}, { retryBaseDelayMs: 5000 });
      engine.start();
      await vi.advanceTimersByTimeAsync(100);
      link.transientFailures = 1;
      engine.submit(picture(70));
      await vi.advanceTimersByTimeAsync(4000);
      expect(link.panel.state().rgb565[0]).toBe(0);
      await vi.advanceTimersByTimeAsync(2000);
      expect(link.panel.state().rgb565).toEqual(imageToRgb565LE(picture(70)));
      const stopped = engine.stop();
      await vi.advanceTimersByTimeAsync(1000);
      await stopped;
    } finally {
      vi.useRealTimers();
    }
  });
});
