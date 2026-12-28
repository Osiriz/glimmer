/** Pure gallery computations (no DOM, no state). */

/** How many files one switch tries: in a folder that is gone, every file fails. The next switch goes on behind them. */
export const GALLERY_MAX_TRIES = 10;

/** Destination rectangle of a drawn image. */
export interface DrawRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Fit an image into a frame, centred.
 * @param imageW natural image width
 * @param imageH natural image height
 * @param frameW frame width
 * @param frameH frame height
 * @param cover true: fill the frame (crop overflow); false: show the whole image
 * @returns the destination rect, or null when the image has no size
 */
export function fitImage(
  imageW: number,
  imageH: number,
  frameW: number,
  frameH: number,
  cover: boolean,
): DrawRect | null {
  if (imageW <= 0 || imageH <= 0) return null;
  const scale = cover
    ? Math.max(frameW / imageW, frameH / imageH)
    : Math.min(frameW / imageW, frameH / imageH);
  const w = imageW * scale;
  const h = imageH * scale;
  return { x: (frameW - w) / 2, y: (frameH - h) / 2, w, h };
}

/**
 * Decide whether the gallery should switch to the next image.
 * @param fileCount number of files in the gallery
 * @param currentIndex index of the shown image (-1 when none)
 * @param now current time in ms
 * @param lastSwitchAt time of the last switch in ms
 * @param durationMs configured interval in ms
 * @returns true when the interval elapsed and an image is showing
 */
export function shouldAdvanceGallery(
  fileCount: number,
  currentIndex: number,
  now: number,
  lastSwitchAt: number,
  durationMs: number,
): boolean {
  return fileCount > 0 && currentIndex >= 0 && now - lastSwitchAt >= durationMs;
}
