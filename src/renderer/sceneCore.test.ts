import { connectionFacts } from "./connectionFacts";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { digitGroups } from "../testUtils";
import { DEFAULT_CAPABILITIES, Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { type LcdCommRevA } from "../shared/display/drivers/lcdRevA";
import { DARK_MODE_DEFAULT, DARK_WHITE } from "../shared/display/darkMode";
import { PixelDiff } from "../shared/display/pixelDiff";
import { TransferHistory, fullFrameBytes } from "../shared/display/transferHistory";
import { connection } from "./connectionMachine";
import { sceneState } from "./sceneState";
import { state } from "./state";
import { logger } from "./logger";
import {
  frameSize,
  resetPixelDiff,
  resetScene,
  captureFrame,
  darkModeNow,
  setCapabilities,
  setDisplaySize,
  transferFrame,
  renderDiff,
  sendChangedFrame,
} from "./sceneCore";

const FULL_FRAME_BYTES = fullFrameBytes(TURING_3_5_SIZE, DEFAULT_CAPABILITIES);

// Full-size RGBA backing store (width*height*4 bytes) with explicit pixels.
function fakeSceneCtx(pixels: Array<[number, number, number]>): { getImageData: () => unknown } {
  const rgba = new Uint8ClampedArray(N * 4);
  pixels.forEach(([r, g, b], i) => {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = 0xff;
  });
  return {
    getImageData: () => ({
      data: rgba,
      width: state.currentOrientation === Orientation.PORTRAIT ? 320 : 480,
      height: state.currentOrientation === Orientation.PORTRAIT ? 480 : 320,
    }),
  };
}

function fakeLcd() {
  return {
    capabilities: DEFAULT_CAPABILITIES,
    displayPilImage: vi.fn(
      async (pixels: Uint8Array, _x: number, _y: number, _imageWidth: number, _imageHeight: number) =>
        pixels.length + DEFAULT_CAPABILITIES.rectOverheadBytes,
    ),
  };
}

const W = 320;
const H = 480;
const N = W * H;

function frameFromGlyph(fill: number): Uint8Array {
  const u16 = new Uint16Array(N);
  u16.fill(fill);
  return new Uint8Array(u16.buffer);
}

beforeEach(() => {
  state.currentOrientation = Orientation.PORTRAIT;
  state.displaySize = TURING_3_5_SIZE;
  state.capabilities = DEFAULT_CAPABILITIES;
  sceneState.pixelDiff = null;
  state.lcd = null;
  state.sendLoop = null;
  sceneState.context = null;
  sceneState.converter = null;
  sceneState.frameDirty = false;
  state.screenMode = "test";
  sceneState.viewFrameDrawn = false;
  sceneState.holdUntil = 0;
  sceneState.lastDiffLog = 0;
  connection.ended();
  state.darkMode = DARK_MODE_DEFAULT;
  sceneState.darkShown = false;
  sceneState.retentionRunning = false;
});

describe("frameSize", () => {
  it("maps portrait orientations to 320x480", () => {
    expect(frameSize(Orientation.PORTRAIT)).toEqual({ w: 320, h: 480 });
    expect(frameSize(Orientation.REVERSE_PORTRAIT)).toEqual({ w: 320, h: 480 });
  });

  it("maps landscape orientations to 480x320", () => {
    expect(frameSize(Orientation.LANDSCAPE)).toEqual({ w: 480, h: 320 });
    expect(frameSize(Orientation.REVERSE_LANDSCAPE)).toEqual({ w: 480, h: 320 });
  });

  it("follows the size of the display: the short side is the width in portrait, the height in landscape", () => {
    state.displaySize = { width: 600, height: 1024 };
    expect(frameSize(Orientation.PORTRAIT)).toEqual({ w: 600, h: 1024 });
    expect(frameSize(Orientation.REVERSE_PORTRAIT)).toEqual({ w: 600, h: 1024 });
    expect(frameSize(Orientation.LANDSCAPE)).toEqual({ w: 1024, h: 600 });
    expect(frameSize(Orientation.REVERSE_LANDSCAPE)).toEqual({ w: 1024, h: 600 });
  });
});

describe("setDisplaySize", () => {
  it("changes nothing when the panel reports the size the app already has", () => {
    const buffer = {} as never;
    sceneState.converter = buffer;
    sceneState.canvas = { width: 1 } as HTMLCanvasElement;
    sceneState.viewFrameDrawn = true;
    const reported = { ...TURING_3_5_SIZE };

    setDisplaySize(reported);

    expect(state.displaySize).toBe(TURING_3_5_SIZE);
    expect(sceneState.converter).toBe(buffer);
    expect(sceneState.canvas).not.toBeNull();
    expect(sceneState.viewFrameDrawn).toBe(true);
  });

  it("takes over a different size and drops what was sized for the old one", () => {
    sceneState.converter = {} as never;
    sceneState.canvas = { width: 1 } as HTMLCanvasElement;
    sceneState.pixelDiff = new PixelDiff(W, H);
    sceneState.viewFrameDrawn = true;
    const bigger = { width: 480, height: 800 };

    setDisplaySize(bigger);

    expect(state.displaySize).toBe(bigger);
    expect(sceneState.converter).toBeNull();
    expect(sceneState.canvas).toBeNull();
    expect(sceneState.pixelDiff).toBeNull();
    expect(sceneState.viewFrameDrawn).toBe(false);
  });

  it("notices a change in only one of the two sides", () => {
    setDisplaySize({ width: TURING_3_5_SIZE.width, height: 800 });
    expect(state.displaySize.height).toBe(800);
    setDisplaySize({ width: 480, height: 800 });
    expect(state.displaySize.width).toBe(480);
  });
});

describe("setCapabilities", () => {
  const rgba = { ...DEFAULT_CAPABILITIES, pixelFormat: "rgba" } as const;

  it("captures in the pixel format of the panel, also when it changes at the same size", () => {
    sceneState.context = fakeSceneCtx([[1, 2, 3]]) as never;
    expect(captureFrame().byteLength).toBe(N * 2);
    resetPixelDiff();

    setCapabilities(rgba);

    expect(sceneState.pixelDiff).toBeNull();
    const frame = captureFrame();
    expect(frame.byteLength).toBe(N * 4);
    expect([...frame.subarray(0, 3)]).toEqual([1, 2, 3]);
  });

  it("keeps the converter and the diff of the same format", () => {
    resetPixelDiff();
    const diff = sceneState.pixelDiff;
    setCapabilities({ ...DEFAULT_CAPABILITIES, dimming: false });
    expect(sceneState.pixelDiff).toBe(diff);
    expect(state.capabilities.dimming).toBe(false);
  });
});

describe("resetPixelDiff", () => {
  it("creates a PixelDiff at the current frame size and marks the frame dirty", () => {
    state.currentOrientation = Orientation.LANDSCAPE;
    resetPixelDiff();
    expect(sceneState.pixelDiff).toBeInstanceOf(PixelDiff);
    expect(sceneState.frameDirty).toBe(true);
  });

  it("groups changes into tiles: two changes far apart in the same rows stay two rectangles", () => {
    state.currentOrientation = Orientation.PORTRAIT;
    resetPixelDiff();
    const diff = sceneState.pixelDiff!;
    diff.synchronize(new Uint8Array(320 * 480 * 2));
    const next = new Uint16Array(320 * 480);
    next[100 * 320 + 10] = 0xffff;
    next[100 * 320 + 300] = 0xffff;
    const commands = diff.update(new Uint8Array(next.buffer));
    expect(commands).toHaveLength(1);
    expect(commands[0]!.type === "region" ? commands[0]!.rects : []).toHaveLength(2);
  });
});

describe("resetScene", () => {
  it("clears the scene background and diff baseline", () => {
    sceneState.background = { width: 1 } as HTMLCanvasElement;
    sceneState.canvas = { width: 1 } as HTMLCanvasElement;
    sceneState.context = { fake: true } as never;
    sceneState.pixelDiff = new PixelDiff(W, H);

    resetScene();

    expect(sceneState.background).toBeNull();
    expect(sceneState.canvas).toBeNull();
    expect(sceneState.context).toBeNull();
    expect(sceneState.pixelDiff).toBeNull();
  });
});

describe("captureFrame", () => {
  it("converts the scene canvas pixels to RGB565 bytes", () => {
    sceneState.canvas = {} as HTMLCanvasElement;
    sceneState.context = fakeSceneCtx([
      [255, 0, 0], // red -> 0xF800 LE
      [0, 255, 0], // green -> 0x07E0 LE
    ]) as never;

    const bytes = captureFrame();
    expect(bytes.byteLength).toBe(N * 2);
    expect([...bytes.subarray(0, 4)]).toEqual([0x00, 0xf8, 0xe0, 0x07]);
  });

  it("reuses the allocated RGB565 buffer on later captures", () => {
    sceneState.canvas = {} as HTMLCanvasElement;
    sceneState.context = fakeSceneCtx([[0, 0, 255]]) as never;
    captureFrame();
    const firstBuffer = sceneState.converter;
    expect(firstBuffer).not.toBeNull();

    const bytes = captureFrame();
    expect(sceneState.converter).toBe(firstBuffer); // no re-allocation
    expect(bytes.byteLength).toBe(N * 2);
  });

  it("holds a whole frame of a bigger display, in either orientation", () => {
    state.displaySize = { width: 600, height: 1024 };
    sceneState.canvas = {} as HTMLCanvasElement;
    sceneState.context = {
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }),
    } as never;

    expect(captureFrame().byteLength).toBe(600 * 1024 * 2);
    state.currentOrientation = Orientation.LANDSCAPE;
    expect(captureFrame().byteLength).toBe(1024 * 600 * 2);
  });
});

describe("darkModeNow", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("follows the setting and the time of day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 23, 30));
    expect(darkModeNow()).toBe(false);
    state.darkMode = { enabled: true, from: 22 * 60, to: 6 * 60 };
    expect(darkModeNow()).toBe(true);
    vi.setSystemTime(new Date(2026, 0, 1, 12, 0));
    expect(darkModeNow()).toBe(false);
  });
});

describe("captureFrame with the dark mode", () => {
  it("turns the scene into dimmed greys and remembers that the frame went out darkened", () => {
    sceneState.canvas = {} as HTMLCanvasElement;
    sceneState.context = fakeSceneCtx([
      [255, 0, 0],
      [255, 255, 255],
    ]) as never;
    state.darkMode = { enabled: true, from: 0, to: 0 };

    const bytes = captureFrame();

    const first = bytes[0]! | (bytes[1]! << 8);
    const second = bytes[2]! | (bytes[3]! << 8);
    // Red and green of the first pixel carry the same grey (the red bits are 5, the green bits 6 wide).
    expect(first >> 11).toBe((first >> 6) & 0x1f);
    expect(second >> 11).toBe(DARK_WHITE >> 3);
    expect(sceneState.darkShown).toBe(true);
  });

  it("leaves the colours alone while the mode is off and remembers that", () => {
    sceneState.canvas = {} as HTMLCanvasElement;
    sceneState.context = fakeSceneCtx([[255, 0, 0]]) as never;
    sceneState.darkShown = true;

    const bytes = captureFrame();

    expect([...bytes.subarray(0, 2)]).toEqual([0x00, 0xf8]);
    expect(sceneState.darkShown).toBe(false);
  });
});

describe("transferFrame", () => {
  it("counts a picture that was sent for the problem report", async () => {
    state.lcd = fakeLcd() as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    const before = connectionFacts.snapshot().pictures.sent;
    await transferFrame(frameFromGlyph(0x0000));
    expect(connectionFacts.snapshot().pictures.sent).toBe(before + 1);
  });

  it("does nothing when no lcd session or pixel diff exists", async () => {
    state.lcd = null;
    sceneState.pixelDiff = new PixelDiff(W, H);
    await expect(transferFrame(frameFromGlyph(0x0000))).resolves.toBe(false);

    sceneState.pixelDiff = null;
    state.lcd = fakeLcd() as unknown as LcdCommRevA;
    await expect(transferFrame(frameFromGlyph(0x0000))).resolves.toBe(false);
  });

  it("sends a full frame when PixelDiff emits a full command", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);

    await transferFrame(frameFromGlyph(0xffff));

    expect(lcd.displayPilImage).toHaveBeenCalledTimes(1);
    const call = lcd.displayPilImage.mock.calls[0]!;
    expect(call[0]!.byteLength).toBe(N * 2);
    expect(call[1]).toBe(0); // x
    expect(call[2]).toBe(0); // y
    expect(call[3]).toBe(W);
    expect(call[4]).toBe(H);
  });

  it("forces a full frame on the next transfer after a failed send", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    await transferFrame(frameFromGlyph(0x0000)); // baseline
    lcd.displayPilImage.mockClear();
    lcd.displayPilImage.mockRejectedValueOnce(new Error("write failed"));

    await expect(transferFrame(frameFromGlyph(0xffff))).rejects.toThrow();
    lcd.displayPilImage.mockClear();

    // The retry of the same frame must not be swallowed as "no difference".
    await transferFrame(frameFromGlyph(0xffff));
    expect(lcd.displayPilImage).toHaveBeenCalledTimes(1);
    expect(lcd.displayPilImage.mock.calls[0]![3]).toBe(W);
    expect(lcd.displayPilImage.mock.calls[0]![4]).toBe(H);
  });

  it("skips the transfer when the frame is unchanged", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);

    // baseline -> sends full frame
    await expect(transferFrame(frameFromGlyph(0x0000))).resolves.toBe(true);
    lcd.displayPilImage.mockClear();

    await expect(transferFrame(frameFromGlyph(0x0000))).resolves.toBe(false); // unchanged -> no commands
    expect(lcd.displayPilImage).not.toHaveBeenCalled();
  });

  it("sends aligned regions for a small change after a baseline", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    await transferFrame(frameFromGlyph(0x0000)); // baseline full frame
    lcd.displayPilImage.mockClear();

    const changed = frameFromGlyph(0x0000);
    const u16 = new Uint16Array(changed.buffer, changed.byteOffset, N);
    u16[40 * W + 40] = 0xffff;

    await transferFrame(changed);

    expect(lcd.displayPilImage).toHaveBeenCalledTimes(1);
    const call = lcd.displayPilImage.mock.calls[0]!;
    expect(call[3]).toBeGreaterThanOrEqual(8); // aligned width
    expect(call[3]! % 8).toBe(0);
  });

  it("remembers a full frame with its size on the wire", async () => {
    state.lcd = fakeLcd() as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    sceneState.transferHistory = new TransferHistory();

    await transferFrame(frameFromGlyph(0xffff));

    expect(sceneState.transferHistory.list()).toHaveLength(1);
    const record = sceneState.transferHistory.list()[0]!;
    expect(record).toMatchObject({ kind: "full", rects: 1, bytes: FULL_FRAME_BYTES });
    expect(record.ms).toBeGreaterThanOrEqual(0);
    expect(record.at).toBeGreaterThan(0);
  });

  it("remembers changed regions with the header of every rectangle", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    await transferFrame(frameFromGlyph(0x0000)); // baseline
    sceneState.transferHistory = new TransferHistory();
    lcd.displayPilImage.mockClear();

    const changed = frameFromGlyph(0x0000);
    const u16 = new Uint16Array(changed.buffer, changed.byteOffset, N);
    u16[40 * W + 40] = 0xffff;
    u16[300 * W + 200] = 0xffff;
    await transferFrame(changed);

    const record = sceneState.transferHistory.list()[0]!;
    const pixels = lcd.displayPilImage.mock.calls.reduce((sum, call) => sum + call[0]!.byteLength, 0);
    expect(record.kind).toBe("region");
    expect(record.rects).toBe(lcd.displayPilImage.mock.calls.length);
    expect(record.rects).toBeGreaterThan(1);
    expect(record.bytes).toBe(pixels + record.rects * DEFAULT_CAPABILITIES.rectOverheadBytes);
  });

  it("announces the changed regions before the first write, with the frame they belong to", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    await transferFrame(frameFromGlyph(0x0000)); // baseline
    sceneState.transferHistory = new TransferHistory();
    lcd.displayPilImage.mockClear();
    const started = vi.fn(() => {
      expect(lcd.displayPilImage).not.toHaveBeenCalled();
    });
    sceneState.transferHistory.subscribeStart(started);

    const changed = frameFromGlyph(0x0000);
    const u16 = new Uint16Array(changed.buffer, changed.byteOffset, N);
    u16[40 * W + 40] = 0xffff;
    u16[300 * W + 200] = 0xffff;
    await transferFrame(changed);

    expect(started).toHaveBeenCalledTimes(1);
    expect(started).toHaveBeenCalledWith({
      areas: lcd.displayPilImage.mock.calls.map((call) => ({
        x: call[1],
        y: call[2],
        w: call[3],
        h: call[4],
      })),
      frame: frameSize(state.currentOrientation),
    });
  });

  it("announces nothing for a full frame", async () => {
    state.lcd = fakeLcd() as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    sceneState.transferHistory = new TransferHistory();
    const started = vi.fn();
    sceneState.transferHistory.subscribeStart(started);

    await transferFrame(frameFromGlyph(0xffff));

    expect(started).not.toHaveBeenCalled();
  });

  it("announces nothing when the frame did not change", async () => {
    state.lcd = fakeLcd() as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    await transferFrame(frameFromGlyph(0x0000));
    sceneState.transferHistory = new TransferHistory();
    const started = vi.fn();
    sceneState.transferHistory.subscribeStart(started);

    await transferFrame(frameFromGlyph(0x0000));

    expect(started).not.toHaveBeenCalled();
  });

  it("remembers nothing when the frame did not change", async () => {
    state.lcd = fakeLcd() as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    await transferFrame(frameFromGlyph(0x0000));
    sceneState.transferHistory = new TransferHistory();

    await transferFrame(frameFromGlyph(0x0000));

    expect(sceneState.transferHistory.list()).toHaveLength(0);
  });

  it("remembers a failed attempt with what it had started", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    sceneState.transferHistory = new TransferHistory();
    lcd.displayPilImage.mockRejectedValueOnce(new Error("write failed"));

    await expect(transferFrame(frameFromGlyph(0xffff))).rejects.toThrow();

    expect(sceneState.transferHistory.list()).toHaveLength(1);
    expect(sceneState.transferHistory.list()[0]).toMatchObject({
      kind: "failed",
      rects: 1,
      bytes: W * H * 2,
    });
  });

  it("logs transfer stats at most once per 2 s window", async () => {
    const lcd = fakeLcd();
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    const records: Array<{ level: string; message: string }> = [];
    const sink = (rec: { level: string; message: string }) => {
      records.push(rec);
    };
    logger.addSink(sink);

    sceneState.lastDiffLog = 0;
    await transferFrame(frameFromGlyph(0xffff));
    // Second transfer inside the 2 s window (lastDiffLog was just set).
    await transferFrame(frameFromGlyph(0x0000));

    expect(records.filter((r) => r.message.startsWith("diff:"))).toHaveLength(1);
  });
});

/** Populate the pipeline state with fakes and return the send-loop spy.
 *  @returns an object with the send-loop submit spy */
function setupReady() {
  const lcd = fakeLcd();
  const submit = vi.fn();
  state.lcd = lcd as unknown as LcdCommRevA;
  sceneState.pixelDiff = new PixelDiff(W, H);
  sceneState.canvas = {} as HTMLCanvasElement;
  sceneState.context = fakeSceneCtx([]) as never;
  state.sendLoop = { submit } as never;
  return { submit };
}

describe("renderDiff", () => {
  it("submits the captured frame when the pipeline is ready", () => {
    const { submit } = setupReady();
    renderDiff();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]![0]).toBeInstanceOf(Uint8Array);
  });

  it("holds back frames until the screen-switch hold has ended", () => {
    const { submit } = setupReady();
    sceneState.holdUntil = performance.now() + 60_000;
    renderDiff();
    expect(submit).not.toHaveBeenCalled();
    sceneState.holdUntil = performance.now() - 1;
    renderDiff();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("holds back and marks frames while the pictures against image retention run", () => {
    const { submit } = setupReady();
    sceneState.retentionRunning = true;
    renderDiff();
    expect(submit).not.toHaveBeenCalled();
    expect(sceneState.frameDirty).toBe(true);
    sceneState.retentionRunning = false;
    renderDiff();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("does not send the black placeholder of a view mode before its first frame is captured", () => {
    const { submit } = setupReady();
    for (const mode of ["website", "steam", "openrouter", "unraid", "weather"] as const) {
      state.screenMode = mode;
      sceneState.viewFrameDrawn = false;
      renderDiff();
      expect(submit).not.toHaveBeenCalled();
    }
    sceneState.viewFrameDrawn = true;
    renderDiff();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("sends drawn scenes without a captured view frame", () => {
    const { submit } = setupReady();
    sceneState.viewFrameDrawn = false;
    for (const mode of ["test", "gallery"] as const) {
      state.screenMode = mode;
      renderDiff();
    }
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it("skips submission while disconnecting", () => {
    const { submit } = setupReady();
    connection.beginDisconnect();
    renderDiff();
    expect(submit).not.toHaveBeenCalled();
  });

  it("sends nothing while a connect is running: the new connection sends the first frame", () => {
    // Bug this catches: the settle time of the clock ended during the init sequence, and the display got its first
    // full frame twice.
    const { submit } = setupReady();
    connection.beginConnect();
    renderDiff();
    expect(submit).not.toHaveBeenCalled();
  });

  it("marks a frame that the hold kept back, so that it is sent afterwards, and clears the mark once it is sent", () => {
    const { submit } = setupReady();
    sceneState.frameDirty = false;
    sceneState.holdUntil = performance.now() + 60_000;
    renderDiff();
    expect(sceneState.frameDirty).toBe(true);
    sceneState.holdUntil = 0;
    renderDiff();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(sceneState.frameDirty).toBe(false);
  });

  it("skips submission when any pipeline piece is missing", () => {
    const submit = vi.fn();
    state.sendLoop = { submit } as never;
    // lcd missing
    renderDiff();
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("sendChangedFrame", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 12, 34, 56));
    Object.assign(state, {
      darkMode: DARK_MODE_DEFAULT,
    });
    Object.assign(sceneState, {
      darkShown: false,
      viewFrameDrawn: true,
      frameDirty: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    state.darkMode = DARK_MODE_DEFAULT;
  });

  it.each(["website", "steam", "gallery"] as const)("sends a changed %s picture once", (mode) => {
    const { submit } = setupReady();
    state.screenMode = mode;
    sendChangedFrame();
    expect(submit).not.toHaveBeenCalled();
    sceneState.frameDirty = true;
    sendChangedFrame();
    sendChangedFrame();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("always sends the test pattern, which marks nothing", () => {
    const { submit } = setupReady();
    state.screenMode = "test";
    sendChangedFrame();
    sendChangedFrame();
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it.each(["website", "gallery"] as const)(
    "sends an unchanged %s picture when the dark mode flips",
    (mode) => {
      const { submit } = setupReady();
      state.screenMode = mode;
      state.darkMode = { enabled: true, from: 0, to: 0 };
      sendChangedFrame();
      expect(submit).toHaveBeenCalledTimes(1);
      sendChangedFrame();
      expect(submit).toHaveBeenCalledTimes(1);
      state.darkMode = DARK_MODE_DEFAULT;
      sendChangedFrame();
      expect(submit).toHaveBeenCalledTimes(2);
    },
  );

  it("keeps the mark of a frame that cannot be sent yet", () => {
    const { submit } = setupReady();
    state.screenMode = "website";
    sceneState.frameDirty = true;
    connection.beginConnect();
    sendChangedFrame();
    expect(submit).not.toHaveBeenCalled();
    expect(sceneState.frameDirty).toBe(true);
  });
});

/**
 * Transfer one full frame and collect what the logger said about it.
 * @param lastDiffLog the time of the last stats line before the transfer
 * @returns the stats lines
 */
async function statsLines(lastDiffLog: number): Promise<string[]> {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  state.lcd = fakeLcd() as unknown as LcdCommRevA;
  sceneState.pixelDiff = new PixelDiff(W, H);
  sceneState.lastDiffLog = lastDiffLog;
  const lines: string[] = [];
  const sink = (rec: { message: string }) => {
    if (rec.message.startsWith("diff:")) lines.push(rec.message);
  };
  logger.addSink(sink);
  await transferFrame(frameFromGlyph(0xffff));
  return lines;
}

describe("transferFrame and renderDiff, details", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("remembers how long the transfer took", async () => {
    vi.useFakeTimers();
    const lcd = fakeLcd();
    lcd.displayPilImage.mockImplementation(async () => {
      vi.advanceTimersByTime(25);
      return 1;
    });
    state.lcd = lcd as unknown as LcdCommRevA;
    sceneState.pixelDiff = new PixelDiff(W, H);
    sceneState.transferHistory = new TransferHistory();
    await transferFrame(frameFromGlyph(0xffff));
    expect(sceneState.transferHistory.list()[0]?.ms).toBe(25);
  });

  it("logs the stats again once more than 2 s have passed, not at exactly 2 s", async () => {
    expect(await statsLines(10_000 - 2000)).toHaveLength(0);
    expect(await statsLines(10_000 - 2001)).toHaveLength(1);
  });

  it("states the size of the transfer in KiB", async () => {
    const [line] = await statsLines(0);
    // One rectangle, the whole frame: 300.0 KiB.
    expect(digitGroups(line ?? "")).toEqual(["1", String((N * 2) / 1024), "0"]);
  });

  it.each([
    ["display", state, "lcd"],
    ["pixel diff", sceneState, "pixelDiff"],
    ["scene", sceneState, "context"],
    ["send loop", state, "sendLoop"],
  ] as const)("submits nothing when only the %s is missing", (_name, part, missing) => {
    const { submit } = setupReady();
    Object.assign(part, { [missing]: null });
    renderDiff();
    expect(submit).not.toHaveBeenCalled();
  });

  it("submits when the hold ends exactly now", () => {
    vi.useFakeTimers();
    const { submit } = setupReady();
    sceneState.holdUntil = performance.now();
    renderDiff();
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
