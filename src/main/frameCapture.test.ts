import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFrameCapturer } from "./frameCapture";
import type { CaptureSource } from "./frameCapture";

interface FakeImage {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  resize(size: { width: number; height: number }): { toBitmap(): Buffer };
  toBitmap(): Buffer;
}

/**
 * A native image of a frame.
 * @param bitmap the bitmap bytes it delivers (as it is or resized)
 * @param empty whether the page has no frame yet
 * @param size the size of the captured frame in pixels
 * @returns the fake image
 */
function image(bitmap: Buffer, empty = false, size = { width: 2, height: 1 }): FakeImage {
  return {
    isEmpty: () => empty,
    getSize: () => size,
    resize: () => ({ toBitmap: () => bitmap }),
    toBitmap: () => bitmap,
  };
}

/**
 * A page whose capturePage() delivers the given outcomes in turn (the last one repeats).
 * @param outcomes images, or errors to throw
 * @param size the size of the page
 * @returns the source and its capturePage mock
 */
function viewOf(outcomes: Array<FakeImage | Error>, size = { width: 2, height: 1 }) {
  let next = 0;
  const capturePage = vi.fn(() => {
    const outcome = outcomes[Math.min(next++, outcomes.length - 1)]!;
    return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
  });
  return {
    capturePage,
    view: {
      webContents: { isDestroyed: () => false, capturePage },
      getBounds: () => size,
    } as unknown as CaptureSource,
  };
}

const frameA = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
const frameB = Buffer.from([9, 9, 9, 9, 9, 9, 9, 9]);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createFrameCapturer", () => {
  it("gives up on a capture that never answers, so the next capture is not held up", async () => {
    let fail: ((error: Error) => void) | undefined;
    const capturePage = vi.fn(
      () =>
        new Promise<never>((_resolve, reject) => {
          fail = reject;
        }),
    );
    const view = {
      webContents: { isDestroyed: () => false, capturePage },
      getBounds: () => ({ width: 2, height: 1 }),
    } as unknown as CaptureSource;
    const result = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBeNull();
    expect(capturePage.mock.calls.length).toBeGreaterThan(1);
    fail?.(new Error("late"));
    await vi.advanceTimersByTimeAsync(0);
  });

  it("returns nothing without a view or with a destroyed one", async () => {
    const capturer = createFrameCapturer();
    expect(await capturer.capture(null)).toBeNull();
    const destroyed = { webContents: { isDestroyed: () => true } } as unknown as CaptureSource;
    expect(await capturer.capture(destroyed)).toBeNull();
  });

  it("stops retrying as soon as the page is closed, so the next capture of the renderer is not held up", async () => {
    let closed = false;
    const capturePage = vi.fn(() => Promise.reject(new Error("no surface")));
    const view = {
      webContents: { isDestroyed: () => closed, capturePage },
      getBounds: () => ({ width: 2, height: 1 }),
    } as unknown as CaptureSource;
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(250);
    closed = true;
    await vi.advanceTimersByTimeAsync(250);
    expect(await pending).toBeNull();
    expect(capturePage).toHaveBeenCalledTimes(2);
  });

  it("reports the first frame as changed, with its size and bytes", async () => {
    const { view } = viewOf([image(frameA)]);
    expect(await createFrameCapturer().capture(view)).toEqual({
      changed: true,
      width: 2,
      height: 1,
      data: frameA,
    });
  });

  it("reports an identical frame as unchanged", async () => {
    const { view } = viewOf([image(frameA)]);
    const capturer = createFrameCapturer();
    await capturer.capture(view);
    expect(await capturer.capture(view)).toEqual({ changed: false });
  });

  it("reports a different frame as changed", async () => {
    const { view } = viewOf([image(frameA), image(frameB)]);
    const capturer = createFrameCapturer();
    await capturer.capture(view);
    expect(await capturer.capture(view)).toMatchObject({ changed: true, data: frameB });
  });

  it("reports the same bytes at another size as changed", async () => {
    const capturer = createFrameCapturer();
    await capturer.capture(viewOf([image(frameA)], { width: 2, height: 1 }).view);
    const result = await capturer.capture(
      viewOf([image(frameA, false, { width: 1, height: 2 })], { width: 1, height: 2 }).view,
    );
    expect(result).toMatchObject({ changed: true, width: 1, height: 2 });
  });

  it("forgets the previous frame on reset", async () => {
    const { view } = viewOf([image(frameA)]);
    const capturer = createFrameCapturer();
    await capturer.capture(view);
    capturer.reset();
    expect(await capturer.capture(view)).toMatchObject({ changed: true });
  });

  it("rejects a bitmap whose size does not match the view", async () => {
    const { view } = viewOf([image(Buffer.from([1, 2, 3]))]);
    expect(await createFrameCapturer().capture(view)).toBeNull();
  });

  it("treats a view with no size as one pixel", async () => {
    const { view } = viewOf([image(Buffer.from([1, 2, 3, 4]), false, { width: 1, height: 1 })], {
      width: 0,
      height: 0,
    });
    expect(await createFrameCapturer().capture(view)).toMatchObject({ width: 1, height: 1 });
  });

  it("retries until the compositor delivers a frame", async () => {
    const { view, capturePage } = viewOf([new Error("UnknownVizError"), image(frameA, true), image(frameA)]);
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({ changed: true });
    expect(capturePage).toHaveBeenCalledTimes(3);
  });

  it("waits for a resized page to catch up with its new size instead of stretching the old frame", async () => {
    const page = { width: 20, height: 10 };
    const turned = image(Buffer.alloc(20 * 10 * 4, 1), false, { width: 10, height: 20 });
    const current = Buffer.alloc(20 * 10 * 4, 2);
    const { view, capturePage } = viewOf([turned, image(current, false, page)], page);
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({ changed: true, data: current });
    expect(capturePage).toHaveBeenCalledTimes(2);
  });

  it("gives up after the retry window", async () => {
    const { view } = viewOf([new Error("no surface")]);
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
  });

  it("gives up after the retry window also when the system clock was set back meanwhile", async () => {
    const { view } = viewOf([new Error("no surface")]);
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(1000);
    vi.setSystemTime(Date.now() - 60 * 60_000);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await pending).toBeNull();
  });

  it("leaves no timer behind after a frame", async () => {
    const { view } = viewOf([image(frameA)]);
    await createFrameCapturer().capture(view);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("frame capture limits and arguments", () => {
  it("accepts a frame that is off by exactly the tolerance on both sides (rounding)", async () => {
    const bitmap = Buffer.alloc(10 * 10 * 4, 7);
    const { view } = viewOf([image(bitmap, false, { width: 12, height: 8 })], { width: 10, height: 10 });
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toMatchObject({ changed: true, width: 10, height: 10 });
  });

  it.each([
    { width: 13, height: 10 },
    { width: 10, height: 7 },
  ])("does not take a frame more than the tolerance off ($width x $height) for the page", async (size) => {
    const bitmap = Buffer.alloc(10 * 10 * 4, 7);
    const { view } = viewOf([image(bitmap, false, size)], { width: 10, height: 10 });
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
  });

  it("does not stretch a 5-inch frame for a 7-inch page in portrait, although their shapes almost match", async () => {
    const page = { width: 600, height: 1024 };
    const old = image(Buffer.alloc(480 * 800 * 4, 1), false, { width: 480, height: 800 });
    const current = image(Buffer.alloc(600 * 1024 * 4, 2), false, page);
    const resize = vi.spyOn(old, "resize");
    const { view, capturePage } = viewOf([old, current], page);
    const pending = createFrameCapturer().capture(view);
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({ changed: true, width: 600, height: 1024 });
    expect(capturePage).toHaveBeenCalledTimes(2);
    expect(resize).not.toHaveBeenCalled();
  });

  it("uses a frame of the page's size as it is, without scaling it", async () => {
    const surface = image(frameA);
    const resize = vi.spyOn(surface, "resize");
    const { view } = viewOf([surface], { width: 2, height: 1 });
    expect(await createFrameCapturer().capture(view)).toMatchObject({ changed: true, data: frameA });
    expect(resize).not.toHaveBeenCalled();
  });

  it("scales a frame a pixel off (rounding) to the size of the page", async () => {
    const resize = vi.fn(() => ({ toBitmap: () => frameA }));
    const surface = {
      isEmpty: () => false,
      getSize: () => ({ width: 3, height: 1 }),
      resize,
      toBitmap: () => frameB,
    };
    const { view } = viewOf([surface], { width: 2, height: 1 });
    await createFrameCapturer().capture(view);
    expect(resize).toHaveBeenCalledWith({ width: 2, height: 1 });
  });

  it("gives up exactly when the retry window is over, without one more wait", async () => {
    const { view, capturePage } = viewOf([new Error("no surface")]);
    let settled = false;
    void createFrameCapturer()
      .capture(view)
      .then(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(3999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(capturePage).toHaveBeenCalledTimes(17);
  });
});

/**
 * Capture until the retry window is over.
 * @param capturer the capturer
 * @param view the page
 * @returns the result
 */
async function failOnce(capturer: ReturnType<typeof createFrameCapturer>, view: CaptureSource) {
  const pending = capturer.capture(view);
  await vi.advanceTimersByTimeAsync(10_000);
  return pending;
}

describe("a page that gives no frame", () => {
  it.each([
    ["an error word of Chromium", () => viewOf([new Error("UnknownVizError")]).view, "UnknownVizError"],
    ["another error", () => viewOf([new Error("no file C:\\Users\\someone")]).view, "Error"],
    ["an empty image", () => viewOf([image(frameA, true)]).view, "empty"],
    ["an old size", () => viewOf([image(frameA, false, { width: 9, height: 9 })]).view, "size"],
    ["a wrong bitmap", () => viewOf([image(Buffer.from([1]))]).view, "bitmap"],
    [
      "no answer",
      () =>
        ({
          webContents: { isDestroyed: () => false, capturePage: () => new Promise(() => undefined) },
          getBounds: () => ({ width: 2, height: 1 }),
        }) as unknown as CaptureSource,
      "TIMEOUT",
    ],
    [
      "a thrown text",
      () =>
        ({
          webContents: { isDestroyed: () => false, capturePage: () => Promise.reject("secret") },
          getBounds: () => ({ width: 2, height: 1 }),
        }) as unknown as CaptureSource,
      "unknown",
    ],
  ])(
    "is told once, from the second failed window in a row on, with its cause: %s",
    async (_name, view, cause) => {
      const onStuck = vi.fn();
      const capturer = createFrameCapturer(onStuck);
      const source = view();
      expect(await failOnce(capturer, source)).toBeNull();
      expect(onStuck).not.toHaveBeenCalled();
      await failOnce(capturer, source);
      await failOnce(capturer, source);
      expect(onStuck.mock.calls).toEqual([[cause]]);
    },
  );

  it("is told again only after a good frame or a reset", async () => {
    const onStuck = vi.fn();
    const capturer = createFrameCapturer(onStuck);
    const { view: broken } = viewOf([new Error("UnknownVizError")]);
    const { view: good } = viewOf([image(frameA)]);
    await failOnce(capturer, broken);
    await capturer.capture(good);
    await failOnce(capturer, broken);
    expect(onStuck).not.toHaveBeenCalled();
    capturer.reset();
    await failOnce(capturer, broken);
    expect(onStuck).not.toHaveBeenCalled();
    await failOnce(capturer, broken);
    expect(onStuck).toHaveBeenCalledTimes(1);
  });

  it("needs nobody to tell", async () => {
    const capturer = createFrameCapturer();
    const { view } = viewOf([new Error("UnknownVizError")]);
    await failOnce(capturer, view);
    expect(await failOnce(capturer, view)).toBeNull();
  });
});

describe("the comparison with the frame before", () => {
  it("sees a turned frame of as many bytes", async () => {
    const bytes = Buffer.alloc(10 * 20 * 4);
    const size = { width: 10, height: 20 };
    const page = viewOf(
      [image(bytes, false, { width: 10, height: 20 }), image(bytes, false, { width: 20, height: 10 })],
      size,
    );
    const capturer = createFrameCapturer();
    await capturer.capture(page.view);
    Object.assign(size, { width: 20, height: 10 });
    expect(await capturer.capture(page.view)).toMatchObject({ changed: true, width: 20, height: 10 });
  });

  it("scales a frame that is a pixel off in its height only", async () => {
    const frame = image(frameB, false, { width: 2, height: 2 });
    const page = viewOf([{ ...frame, resize: () => ({ toBitmap: () => frameA }) }]);
    expect(await createFrameCapturer().capture(page.view)).toMatchObject({ data: frameA });
  });
});
