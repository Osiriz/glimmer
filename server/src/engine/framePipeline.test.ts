import { DEFAULT_CAPABILITIES } from "../../../src/shared/display/panelDriver";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FatalSerialError } from "../../../src/shared/display/serialErrors";
import { TransferHistory } from "../../../src/shared/display/transferHistory";
import { FramePipeline } from "./framePipeline";
import type { FrameLcd } from "../../../src/shared/display/sendFrame";

const W = 16;
const H = 16;

/**
 * A frame of one colour, optionally with a differently coloured square.
 * @param base the grey level of the frame
 * @param square a square of white in the top left corner, this many pixels wide
 * @returns the RGBA image
 */
function frame(base: number, square = 0): { data: Uint8Array; width: number; height: number } {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const value = x < square && y < square ? 255 : base;
      data.set([value, value, value, 255], (y * W + x) * 4);
    }
  }
  return { data, width: W, height: H };
}

/**
 * A pipeline over a recording panel.
 * @param lcd the panel
 * @param log the debug log of the transfers (none when absent)
 * @param onRetry told about the first retry (nobody when absent)
 * @returns the pipeline, its history and the callbacks
 */
function setup(lcd: FrameLcd, log?: (message: string) => void, onRetry?: (error: Error) => void) {
  const history = new TransferHistory();
  const onFatalError = vi.fn();
  const onWrongSize = vi.fn();
  let clock = 0;
  const pipeline = new FramePipeline({
    lcd,
    width: W,
    height: H,
    history,
    onFatalError,
    onWrongSize,
    now: () => (clock += 5),
    wallClock: () => 1000,
    retryBaseDelayMs: 1,
    ...(log ? { log } : {}),
    ...(onRetry ? { onRetry } : {}),
  });
  return { pipeline, history, onFatalError, onWrongSize };
}

describe("FramePipeline", () => {
  it("sends the first frame in full, then only the changed region, and records both", async () => {
    const lcd = {
      capabilities: DEFAULT_CAPABILITIES,
      displayPilImage: vi.fn(async (..._args: unknown[]) => W * H * 2 + 6),
    };
    const log = vi.fn();
    const { pipeline, history } = setup(lcd, log);
    pipeline.submit(frame(0));
    await pipeline.flush();
    pipeline.submit(frame(0, 2));
    await pipeline.flush();
    expect(lcd.displayPilImage.mock.calls.map((call) => call.slice(1))).toEqual([
      [0, 0, W, H],
      expect.arrayContaining([0, 0]),
    ]);
    const second = lcd.displayPilImage.mock.calls[1]!;
    expect((second[3] as number) * (second[4] as number)).toBeLessThan(W * H);
    expect(history.list().map((record) => record.kind)).toEqual(["full", "region"]);
    expect(history.list()[0]).toMatchObject({ rects: 1, bytes: W * H * 2 + 6, ms: 5, at: 1000 });
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[1]![0]).toContain("region");
  });

  it("tells which regions are about to be sent, before they are, and nothing about a full frame", async () => {
    const lcd = { capabilities: DEFAULT_CAPABILITIES, displayPilImage: vi.fn(async () => 6) };
    const { pipeline, history } = setup(lcd);
    const started = vi.fn(() => expect(lcd.displayPilImage).toHaveBeenCalledTimes(1));
    history.subscribeStart(started);
    pipeline.submit(frame(0));
    await pipeline.flush();
    expect(started).not.toHaveBeenCalled();
    pipeline.submit(frame(0, 2));
    await pipeline.flush();
    expect(started).toHaveBeenCalledTimes(1);
    expect(started).toHaveBeenCalledWith({
      areas: [expect.objectContaining({ x: 0, y: 0 })],
      frame: { w: W, h: H },
    });
  });

  it("sends nothing for an unchanged frame", async () => {
    const lcd = { capabilities: DEFAULT_CAPABILITIES, displayPilImage: vi.fn(async () => 6) };
    const { pipeline, history } = setup(lcd);
    pipeline.submit(frame(10));
    await pipeline.flush();
    pipeline.submit(frame(10));
    await pipeline.flush();
    expect(lcd.displayPilImage).toHaveBeenCalledTimes(1);
    expect(history.list()).toHaveLength(1);
  });

  it("sends the next frame in full after invalidate (a reset, a new orientation)", async () => {
    const lcd = { capabilities: DEFAULT_CAPABILITIES, displayPilImage: vi.fn(async () => 6) };
    const { pipeline, history } = setup(lcd);
    pipeline.submit(frame(10));
    await pipeline.flush();
    pipeline.invalidate();
    pipeline.submit(frame(10));
    await pipeline.flush();
    expect(history.list().map((record) => record.kind)).toEqual(["full", "full"]);
  });

  it("drops a frame of another size", async () => {
    const lcd = { capabilities: DEFAULT_CAPABILITIES, displayPilImage: vi.fn(async () => 6) };
    const { pipeline, onWrongSize } = setup(lcd);
    pipeline.submit({ data: new Uint8Array(4 * 4 * 4), width: 4, height: 4 });
    await pipeline.flush();
    expect(onWrongSize).toHaveBeenCalledWith(4, 4);
    expect(lcd.displayPilImage).not.toHaveBeenCalled();
  });

  it("drops a frame that is wrong in the width only or in the height only", async () => {
    const lcd = { capabilities: DEFAULT_CAPABILITIES, displayPilImage: vi.fn(async () => 6) };
    const { pipeline, onWrongSize } = setup(lcd);
    pipeline.submit({ data: new Uint8Array((W + 1) * H * 4), width: W + 1, height: H });
    pipeline.submit({ data: new Uint8Array(W * (H + 1) * 4), width: W, height: H + 1 });
    await pipeline.flush();
    expect(onWrongSize).toHaveBeenCalledTimes(2);
    expect(lcd.displayPilImage).not.toHaveBeenCalled();
  });

  it("sends two changes far apart in the same rows as two rectangles (tiles, not one wide band)", async () => {
    const lcd = {
      capabilities: DEFAULT_CAPABILITIES,
      displayPilImage: vi.fn(async (..._args: unknown[]) => W * H * 2 + 6),
    };
    const history = new TransferHistory();
    const wide = 128;
    const pipeline = new FramePipeline({
      lcd,
      width: wide,
      height: H,
      history,
      onFatalError: vi.fn(),
      retryBaseDelayMs: 1,
    });
    const picture = (...spots: number[]) => {
      const data = new Uint8Array(wide * H * 4).fill(10);
      for (const x of spots) for (let y = 0; y < 2; y++) data.set([255, 255, 255, 255], (y * wide + x) * 4);
      return { data, width: wide, height: H };
    };
    pipeline.submit(picture());
    await pipeline.flush();
    pipeline.submit(picture(0, 120));
    await pipeline.flush();
    expect(history.list()[1]).toMatchObject({ kind: "region", rects: 2 });
  });

  it("records a failed transfer, resends the frame in full on the retry, and reports a fatal error", async () => {
    const lcd = {
      capabilities: DEFAULT_CAPABILITIES,
      displayPilImage: vi
        .fn<FrameLcd["displayPilImage"]>()
        .mockRejectedValueOnce(new Error("busy"))
        .mockResolvedValueOnce(6)
        .mockRejectedValueOnce(new FatalSerialError(new Error("EIO"))),
    };
    const { pipeline, history, onFatalError } = setup(lcd);
    pipeline.submit(frame(10));
    await pipeline.flush();
    expect(history.list().map((record) => record.kind)).toEqual(["failed", "full"]);
    expect(pipeline.busy).toBe(false);

    pipeline.submit(frame(10, 2));
    await pipeline.flush();
    expect(onFatalError).toHaveBeenCalledWith(expect.any(FatalSerialError));
    pipeline.submit(frame(200));
    await pipeline.flush();
    expect(lcd.displayPilImage).toHaveBeenCalledTimes(3);
  });

  it("reports every retry of a transfer with its number, which starts again after a success", async () => {
    const busy = new Error("busy");
    const lcd = {
      capabilities: DEFAULT_CAPABILITIES,
      displayPilImage: vi
        .fn<FrameLcd["displayPilImage"]>()
        .mockRejectedValueOnce(busy)
        .mockRejectedValueOnce(busy)
        .mockResolvedValueOnce(6)
        .mockRejectedValueOnce(busy)
        .mockResolvedValue(6),
    };
    const onRetry = vi.fn();
    const { pipeline } = setup(lcd, undefined, onRetry);
    pipeline.submit(frame(10));
    await pipeline.flush();
    expect(onRetry.mock.calls.map(([, retry]) => retry)).toEqual([1, 2]);
    expect(onRetry.mock.calls[0]![0]).toBeInstanceOf(Error);
    pipeline.submit(frame(20));
    await pipeline.flush();
    expect(onRetry.mock.calls.map(([, retry]) => retry)).toEqual([1, 2, 1]);
  });

  it("drops what is waiting when stopped", async () => {
    let release!: () => void;
    const lcd = {
      capabilities: DEFAULT_CAPABILITIES,
      displayPilImage: vi.fn(() => new Promise<number>((resolve) => (release = () => resolve(6)))),
    };
    const { pipeline } = setup(lcd);
    pipeline.submit(frame(10));
    expect(pipeline.busy).toBe(true);
    pipeline.submit(frame(20));
    pipeline.stop();
    release();
    await pipeline.flush();
    expect(lcd.displayPilImage).toHaveBeenCalledTimes(1);
  });

  it("uses the real clocks when none are given", async () => {
    const lcd = { capabilities: DEFAULT_CAPABILITIES, displayPilImage: vi.fn(async () => 6) };
    const history = new TransferHistory();
    const pipeline = new FramePipeline({
      lcd,
      width: W,
      height: H,
      history,
      onFatalError: vi.fn(),
    });
    pipeline.submit(frame(10));
    pipeline.submit({ data: new Uint8Array(4), width: 1, height: 1 });
    await pipeline.flush();
    expect(history.list()[0]!.at).toBeGreaterThan(0);
    expect(history.list()[0]!.ms).toBeGreaterThanOrEqual(0);
  });
});

describe("FramePipeline for a panel that needs its picture again", () => {
  it("repeats it without counting a transfer", async () => {
    vi.useFakeTimers();
    try {
      const resend = vi.fn(async () => undefined);
      const { pipeline, history } = setup({
        capabilities: { ...DEFAULT_CAPABILITIES, resendMs: 500 },
        displayPilImage: vi.fn(async () => 1),
        resend,
      } as FrameLcd);
      pipeline.submit(frame(0));
      await vi.advanceTimersByTimeAsync(1100);
      expect(resend).toHaveBeenCalledTimes(2);
      expect(history.list()).toHaveLength(1);
      pipeline.stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("FramePipeline, its timing", () => {
  afterEach(() => vi.useRealTimers());

  it("waits as long before a retry as it was told to", async () => {
    vi.useFakeTimers();
    const lcd = {
      capabilities: DEFAULT_CAPABILITIES,
      displayPilImage: vi
        .fn<FrameLcd["displayPilImage"]>()
        .mockRejectedValueOnce(new Error("busy"))
        .mockResolvedValue(6),
    };
    const pipeline = new FramePipeline({
      lcd,
      width: W,
      height: H,
      history: new TransferHistory(),
      onFatalError: vi.fn(),
      retryBaseDelayMs: 5000,
    });
    pipeline.submit(frame(10));
    await vi.advanceTimersByTimeAsync(4000);
    expect(lcd.displayPilImage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(lcd.displayPilImage).toHaveBeenCalledTimes(2);
    pipeline.stop();
  });

  it("does not put off the repeat of a panel for a frame that changes nothing", async () => {
    vi.useFakeTimers();
    const resend = vi.fn(async () => undefined);
    const { pipeline } = setup({
      capabilities: { ...DEFAULT_CAPABILITIES, resendMs: 500 },
      displayPilImage: vi.fn(async () => 1),
      resend,
    } as FrameLcd);
    pipeline.submit(frame(0));
    await vi.advanceTimersByTimeAsync(300);
    pipeline.submit(frame(0));
    await vi.advanceTimersByTimeAsync(300);
    expect(resend).toHaveBeenCalledTimes(1);
    pipeline.stop();
  });
});
