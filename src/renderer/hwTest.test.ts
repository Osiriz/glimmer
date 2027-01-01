import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { canvas, previewCtx } = vi.hoisted(() => ({
  canvas: { width: 0, height: 0 },
  previewCtx: { putImageData: vi.fn() },
}));

vi.mock("./elements", () => ({ canvas, ctx: previewCtx }));
vi.mock("./loop", () => ({ startAnimation: vi.fn(() => Promise.resolve()) }));
vi.mock("./scene", async () => ({
  frameSize: (await import("./sceneCore")).frameSize,
  resetPixelDiff: vi.fn(),
}));

import { buildHwTestSteps, referenceFrame, rgb565ToRgba } from "../shared/display/hwTestPatterns";
import { DEFAULT_CAPABILITIES, Orientation } from "../shared/display/panelDriver";
import { PixelDiff } from "../shared/display/pixelDiff";
import { beginHwTest, endHwTest, hwTestInfo, listHwTestSteps, runHwTestStep } from "./hwTest";
import { startAnimation } from "./loop";
import { resetPixelDiff } from "./scene";
import { sceneState } from "./sceneState";
import { switcherState } from "./switcherState";
import { state } from "./state";

/** Records the image handed to putImageData. */
class FakeImageData {
  readonly width: number;
  readonly height: number;

  /**
   * @param _data the RGBA bytes
   * @param width the image width
   * @param height the image height
   */
  constructor(_data: Uint8ClampedArray, width: number, height: number) {
    this.width = width;
    this.height = height;
  }
}

const lcd = {
  displayPilImage: vi.fn((..._args: unknown[]) => Promise.resolve()),
  getDrainWrites: vi.fn(() => true),
  setDrainWrites: vi.fn((_on: boolean) => undefined),
};
const sendLoop = { flush: vi.fn(() => Promise.resolve()) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("ImageData", FakeImageData);
  canvas.width = 0;
  canvas.height = 0;
  Object.assign(state, {
    lcd,
    sendLoop,
    screenMode: "test",
    currentOrientation: Orientation.PORTRAIT,
    animEnabled: true,
    animLoopRunning: false,
  });
  Object.assign(switcherState, {
    enabled: false,
  });
  Object.assign(sceneState, {
    holdUntil: 0,
  });
  lcd.getDrainWrites.mockReturnValue(true);
});

// First, before any test began one.
it("runs no step before the first begin()", async () => {
  const [step] = listHwTestSteps();
  await expect(runHwTestStep(step!.id)).rejects.toThrow();
  expect(lcd.getDrainWrites).not.toHaveBeenCalled();
});

describe("hwTestInfo and listHwTestSteps", () => {
  it("report the frame size of the current orientation", () => {
    expect(hwTestInfo()).toEqual({ w: 320, h: 480 });
    state.currentOrientation = Orientation.LANDSCAPE;
    expect(hwTestInfo()).toEqual({ w: 480, h: 320 });
  });

  it("lists the steps without their frame data", () => {
    const steps = listHwTestSteps();
    expect(steps.map((step) => step.id)).toEqual(buildHwTestSteps(320, 480).map((step) => step.id));
    for (const step of steps) {
      expect(Object.keys(step).toSorted()).toEqual(["check", "id", "measurePaint", "optional", "title"]);
      expect(typeof step.measurePaint).toBe("boolean");
    }
  });
});

describe("beginHwTest", () => {
  it.each([
    ["no display is connected", state, { lcd: null }],
    ["there is no send loop", state, { sendLoop: null }],
    ["the test pattern is not selected", state, { screenMode: "gallery" }],
    ["the Content Source Switcher is on", switcherState, { enabled: true }],
  ])("refuses when %s", async (_name, part, change) => {
    Object.assign(part, change);
    await expect(beginHwTest()).rejects.toThrow();
    expect(sceneState.holdUntil).toBe(0);
  });

  it("holds the panel, stops the render loop and waits for the send pipeline", async () => {
    state.animLoopRunning = true;
    setTimeout(() => {
      state.animLoopRunning = false;
    }, 60);
    await beginHwTest();
    expect(sceneState.holdUntil).toBe(Number.POSITIVE_INFINITY);
    expect(state.animEnabled).toBe(false);
    expect(sendLoop.flush).toHaveBeenCalledTimes(1);
    endHwTest();
  });
});

describe("runHwTestStep", () => {
  it("refuses before begin() and without a display", async () => {
    await expect(runHwTestStep("anything")).rejects.toThrow();
    await beginHwTest();
    state.lcd = null;
    await expect(runHwTestStep("anything")).rejects.toThrow();
    state.lcd = lcd as never;
    endHwTest();
  });

  it("runs with a driver that has no choice about draining", async () => {
    await beginHwTest();
    const { displayPilImage } = lcd;
    state.lcd = { displayPilImage } as never;
    const step = buildHwTestSteps(320, 480)[0]!;
    await expect(runHwTestStep(step.id)).resolves.toMatchObject({ id: step.id });
    endHwTest();
  });

  it("refuses an unknown step", async () => {
    await beginHwTest();
    await expect(runHwTestStep("no-such-step")).rejects.toThrow("no-such-step");
    endHwTest();
  });

  it.each(buildHwTestSteps(320, 480).map((step) => [step.id]))("sends the %s step", async (id) => {
    const step = buildHwTestSteps(320, 480).find((candidate) => candidate.id === id)!;
    await beginHwTest();
    const result = await runHwTestStep(id!);
    expect(result).toMatchObject({ id, fullFrames: step.fullFrames.length });
    // A step with update frames sends regions for them; without the frames loop it would report none.
    expect(result.rects > 0).toBe(step.frames.length > 0);
    // The reference frame is a full frame unless the step skips it; the updates follow.
    const frames = lcd.displayPilImage.mock.calls.length;
    expect(frames).toBe((step.skipReference ? 0 : 1) + step.fullFrames.length + result.rects);
    // The step's drain setting is applied and the previous one restored afterwards.
    expect(lcd.setDrainWrites).toHaveBeenNthCalledWith(1, step.undrained !== true);
    expect(lcd.setDrainWrites).toHaveBeenLastCalledWith(true);
    expect(canvas.width).toBe(320);
    expect(canvas.height).toBe(480);
    endHwTest();
  });

  it("pauses after the reference frame when asked to", async () => {
    await beginHwTest();
    const started = performance.now();
    await runHwTestStep(buildHwTestSteps(320, 480)[0]!.id, 40);
    expect(performance.now() - started).toBeGreaterThanOrEqual(35);
    endHwTest();
  });

  it("restores the drain setting even when a transfer fails", async () => {
    await beginHwTest();
    lcd.displayPilImage.mockRejectedValueOnce(new Error("USB gone"));
    await expect(runHwTestStep(buildHwTestSteps(320, 480)[0]!.id)).rejects.toThrow("USB gone");
    expect(lcd.setDrainWrites).toHaveBeenLastCalledWith(true);
    endHwTest();
  });

  it("sends a full-frame command from the diff as one rectangle", async () => {
    const rectangle = { x: 0, y: 0, w: 320, h: 480, pixels: new Uint8Array(8) };
    vi.spyOn(PixelDiff.prototype, "update").mockReturnValue([{ type: "full", rectangle }]);
    const step = buildHwTestSteps(320, 480).find((candidate) => candidate.frames.length > 0)!;
    await beginHwTest();
    const result = await runHwTestStep(step.id);
    expect(result.rects).toBe(step.frames.length);
    expect(result.bytes).toBe(8 * step.frames.length);
    endHwTest();
    vi.restoreAllMocks();
  });

  it("keeps a preview canvas that already has the right size", async () => {
    await beginHwTest();
    canvas.width = 320;
    canvas.height = 480;
    await runHwTestStep(buildHwTestSteps(320, 480)[0]!.id);
    expect(previewCtx.putImageData).toHaveBeenCalledTimes(1);
    endHwTest();
  });
});

describe("endHwTest", () => {
  it("releases the hold, forces a full frame and restarts the render loop", () => {
    sceneState.holdUntil = Number.POSITIVE_INFINITY;
    endHwTest();
    expect(sceneState.holdUntil).toBe(0);
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(startAnimation).toHaveBeenCalledTimes(1);
  });

  it("does not reset the diff without a display", () => {
    state.lcd = null;
    endHwTest();
    expect(resetPixelDiff).not.toHaveBeenCalled();
    expect(startAnimation).toHaveBeenCalledTimes(1);
  });
});

/** Keeps the pixels handed to the preview canvas. */
class RecordingImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;

  /**
   * @param data the RGBA bytes
   * @param width the image width
   * @param height the image height
   */
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

/**
 * The RGBA pixels the preview shows for a frame.
 * @param rgb565 the frame
 * @returns the expected preview pixels
 */
function expectedPixels(rgb565: Uint8Array): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(rgb565.length * 2);
  rgb565ToRgba(rgb565, rgba);
  return rgba;
}

/**
 * The message of the error a promise rejects with.
 * @param promise the promise expected to reject
 * @returns the error
 */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("listHwTestSteps flags", () => {
  it("tells which steps measure the paint time", () => {
    const expected = buildHwTestSteps(320, 480).map((step) => [step.id, step.measurePaint === true]);
    expect(listHwTestSteps().map((step) => [step.id, step.measurePaint])).toEqual(expected);
    // Both kinds exist, so a flag that is always true or always false is noticed.
    expect(expected.some(([, measures]) => measures === true)).toBe(true);
    expect(expected.some(([, measures]) => measures === false)).toBe(true);
  });
});

describe("hardware test details", () => {
  afterEach(() => {
    endHwTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("gives every refusal of beginHwTest its own message", async () => {
    const messages: string[] = [];
    for (const [part, change] of [
      [state, { lcd: null }],
      [state, { sendLoop: null }],
      [state, { screenMode: "gallery" }],
      [switcherState, { enabled: true }],
      [state, { capabilities: { ...DEFAULT_CAPABILITIES, pixelFormat: "rgba" } }],
    ] as const) {
      Object.assign(part, change);
      const error = await rejection(beginHwTest());
      messages.push(error instanceof Error ? error.message : "");
      Object.assign(state, {
        lcd,
        sendLoop,
        screenMode: "test",
        capabilities: DEFAULT_CAPABILITIES,
      });
      Object.assign(switcherState, {
        enabled: false,
      });
    }
    expect(messages.every((message) => message !== "")).toBe(true);
    // A missing display and a missing send loop share one message; the other refusals differ.
    expect(new Set(messages).size).toBe(4);
  });

  it("waits until the render loop has stopped", async () => {
    vi.useFakeTimers();
    state.animLoopRunning = true;
    let done = false;
    const begun = beginHwTest().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(false);
    state.animLoopRunning = false;
    await vi.advanceTimersByTimeAsync(50);
    await begun;
    expect(done).toBe(true);
  });

  it("refuses to run a step before begin() with a plain error, not a crash", async () => {
    const id = buildHwTestSteps(320, 480)[0]!.id;
    const error = await rejection(runHwTestStep(id));
    expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
    expect(lcd.displayPilImage).not.toHaveBeenCalled();
  });

  it("refuses to run a step without a display with a plain error, not a crash", async () => {
    await beginHwTest();
    state.lcd = null;
    const error = await rejection(runHwTestStep(buildHwTestSteps(320, 480)[0]!.id));
    expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
    state.lcd = lcd as never;
  });

  it("refuses to run a step again after end()", async () => {
    await beginHwTest();
    endHwTest();
    const error = await rejection(runHwTestStep(buildHwTestSteps(320, 480)[0]!.id));
    expect(error).toBeInstanceOf(Error);
    expect(lcd.displayPilImage).not.toHaveBeenCalled();
  });

  it.each(buildHwTestSteps(320, 480).map((step) => [step.id]))(
    "shows the expected end state of the %s step in the preview",
    async (id) => {
      vi.stubGlobal("ImageData", RecordingImageData);
      const step = buildHwTestSteps(320, 480).find((candidate) => candidate.id === id)!;
      const expectedFrame =
        step.frames.at(-1) ?? step.fullFrames.at(-1) ?? new Uint8Array(referenceFrame(320, 480).buffer);
      await beginHwTest();
      await runHwTestStep(step.id);
      const image = previewCtx.putImageData.mock.calls[0]?.[0] as RecordingImageData;
      expect(image.data.length).toBe(320 * 480 * 4);
      expect(Buffer.from(image.data).equals(Buffer.from(expectedPixels(expectedFrame)))).toBe(true);
    },
  );

  it("sends the updates as regions against the last full frame, with the options of the step", async () => {
    const sent = new Map<string, { rects: number; bytes: number }>();
    for (const id of ["tiles", "bands", "unaligned", "stress"]) {
      await beginHwTest();
      const result = await runHwTestStep(id);
      sent.set(id, { rects: result.rects, bytes: result.bytes });
      endHwTest();
    }
    const fullFrameBytes = 320 * 480 * 2;
    for (const { bytes } of sent.values()) expect(bytes).toBeLessThan(fullFrameBytes);
    // Tiles split the change set into more rectangles than bands, and the 8 px alignment costs bytes.
    expect(sent.get("tiles")!.rects).toBeGreaterThan(sent.get("bands")!.rects);
    expect(sent.get("unaligned")!.bytes).toBeLessThan(sent.get("tiles")!.bytes);
  });

  it("measures the time of the full frames and of the updates separately", async () => {
    vi.useFakeTimers();
    lcd.displayPilImage.mockImplementation(() => {
      vi.advanceTimersByTime(10);
      return Promise.resolve();
    });
    await beginHwTest();
    const result = await runHwTestStep("full");
    // 4 full frames, then one rectangle for the marker; the reference frame is not counted.
    expect(result.fullMs).toBe(40);
    expect(result.ms).toBe(10 * result.rects);
    lcd.displayPilImage.mockImplementation((..._args: unknown[]) => Promise.resolve());
  });

  it("waits for the gap after the reference frame only when one is asked for", async () => {
    vi.useFakeTimers();
    const id = "tiles";
    await beginHwTest();
    await runHwTestStep(id, 0);
    let done = false;
    const gapped = runHwTestStep(id, 100).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(60);
    await gapped;
    expect(done).toBe(true);
  });

  it("only sets the canvas size when it differs", async () => {
    let widthWrites = 0;
    let heightWrites = 0;
    let width = 320;
    let height = 480;
    Object.defineProperty(canvas, "width", {
      configurable: true,
      get: () => width,
      set: (value: number) => {
        widthWrites++;
        width = value;
      },
    });
    Object.defineProperty(canvas, "height", {
      configurable: true,
      get: () => height,
      set: (value: number) => {
        heightWrites++;
        height = value;
      },
    });
    await beginHwTest();
    await runHwTestStep("tiles");
    Object.defineProperty(canvas, "width", {
      value: 0,
      writable: true,
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(canvas, "height", {
      value: 0,
      writable: true,
      configurable: true,
      enumerable: true,
    });
    expect(widthWrites).toBe(0);
    expect(heightWrites).toBe(0);
  });
});
