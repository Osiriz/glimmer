/**
 * Frame capture for the smart screen, shared by the website and the card views. Both render offscreen in windows of
 * exactly the display's size at a device scale factor of 1 (D53, D54), so a capture is the display's own pixels.
 *
 * The raw bitmap (BGRA on Windows, electron#12625) is compared with the
 * previous frame in the main process so an unchanged page transfers nothing
 * over IPC.
 *
 * Right after a navigation a page may have no frame yet (capturePage() throws or returns an empty image), and right
 * after a resize (another display, a turn) a capture may still have the old size. Such a capture is never returned
 * (it would be stretched to the new size); the capture is retried for a moment instead.
 */

import type { WebContents } from "electron";
import { networkCause } from "../core/http";
import type { WebsiteCaptureResult } from "../shared/ipc";

/** What a capture is taken from: the page of an offscreen window and the size it renders at. */
export interface CaptureSource {
  readonly webContents: Pick<WebContents, "isDestroyed" | "capturePage">;
  /** The size of the page in pixels (the window's content size). */
  getBounds(): { readonly width: number; readonly height: number };
}

/** Stateful capturer: remembers the previous frame for change detection. */
export interface FrameCapturer {
  /** Capture the page; null when there is none or no frame within the retry window. */
  capture(source: CaptureSource | null): Promise<WebsiteCaptureResult | null>;
  /** Forget the previous frame (the next capture reports "changed"). */
  reset(): void;
}

const RETRY_WINDOW_MS = 4000;
const RETRY_DELAY_MS = 250;
/** Longest wait for one capturePage(): one that never answers would hold up every later capture of the renderer. */
export const CAPTURE_TIMEOUT_MS = 2000;
/** From this many retry windows in a row without a frame on, the page counts as stuck. */
const STUCK_WINDOWS = 2;
/**
 * How many pixels each side of a capture may differ from the page (rounding of the window size). The size is
 * compared, not the shape: the 5" and the 7" in portrait differ in shape by less than 1.5 %, so a shape test would
 * take a 5" frame from before a resize for a 7" one and stretch it.
 */
const SIZE_TOLERANCE_PX = 2;

/**
 * Whether a capture has the size of the page it was taken from. An offscreen page renders at a device scale factor
 * of 1 (the default since Electron 42), so a current frame has the page's size in pixels.
 * @param captured the size of the captured image
 * @param width the page width
 * @param height the page height
 * @returns false for a frame from before the page was resized
 */
function sameSize(captured: { width: number; height: number }, width: number, height: number): boolean {
  return (
    Math.abs(captured.width - width) <= SIZE_TOLERANCE_PX &&
    Math.abs(captured.height - height) <= SIZE_TOLERANCE_PX
  );
}

/**
 * Wait for a capture, at most CAPTURE_TIMEOUT_MS.
 * @param capture the running capturePage()
 * @returns the image of the capture
 * @throws Error when the capture took too long (the caller retries like after a failed capture)
 */
async function withCaptureTimeout<T>(capture: Promise<T>): Promise<T> {
  // A late rejection has nobody left to tell.
  capture.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new DOMException("The capture timed out.", "TimeoutError")),
      CAPTURE_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([capture, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Why a capture failed, as a code for the log. Chromium's capture errors are a single word (`UnknownVizError`).
 * @param error what capturePage() threw
 * @returns the code
 */
function captureCause(error: unknown): string {
  if (error instanceof Error && /^[A-Za-z]{1,40}$/.test(error.message)) return error.message;
  return networkCause(error) ?? "unknown";
}

/**
 * Create a capturer with its own change-detection state.
 * @param onStuck told once, with the last cause, when the page gives no frame over several retry windows in a row: the
 *   display then keeps its old picture. Told again only after a frame came in between.
 * @returns the capturer
 */
export function createFrameCapturer(onStuck?: (cause: string) => void): FrameCapturer {
  let last: { buffer: Buffer; width: number; height: number } | null = null;
  let failedWindows = 0;

  /**
   * A retry window ended without a frame.
   * @param cause why the last capture gave none
   * @returns null, the result of the capture
   */
  const noFrame = (cause: string): null => {
    failedWindows += 1;
    if (failedWindows === STUCK_WINDOWS) onStuck?.(cause);
    return null;
  };

  return {
    reset: () => {
      last = null;
      failedWindows = 0;
    },
    capture: async (source) => {
      if (!source) return null;
      // A monotonic clock: a wall clock set back would keep the retries going far past the window.
      const deadline = performance.now() + RETRY_WINDOW_MS;
      let cause: string;
      for (;;) {
        // The page was closed (the mode was left): no retry can succeed, and waiting would hold up the next
        // capture of the renderer.
        if (source.webContents.isDestroyed()) return null;
        try {
          const image = await withCaptureTimeout(source.webContents.capturePage());
          cause = "empty";
          if (!image.isEmpty()) {
            const bounds = source.getBounds();
            const width = Math.max(1, bounds.width);
            const height = Math.max(1, bounds.height);
            const size = image.getSize();
            cause = "size";
            if (sameSize(size, width, height)) {
              // An offscreen page renders at a scale factor of 1, so its frame already has the page's size; only
              // a frame a pixel or two off (rounding) is scaled to it.
              const sized =
                size.width === width && size.height === height ? image : image.resize({ width, height });
              const bitmap = sized.toBitmap();
              if (bitmap.length !== width * height * 4) return noFrame("bitmap");
              failedWindows = 0;

              if (
                last &&
                last.width === width &&
                last.height === height &&
                last.buffer.length === bitmap.length &&
                last.buffer.equals(bitmap)
              ) {
                return { changed: false };
              }
              // The bitmap is handed on as it is and never written to again: no copy is needed to compare with it.
              last = { buffer: bitmap, width, height };
              return { changed: true, width, height, data: bitmap };
            }
          }
        } catch (error) {
          // No frame yet (UnknownVizError or similar) — wait and retry
          cause = captureCause(error);
        }
        if (performance.now() >= deadline) return noFrame(cause);
        await new Promise<void>((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    },
  };
}
