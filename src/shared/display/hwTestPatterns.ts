/**
 * Test patterns for the manual hardware test (scripts/cdp-hwtest.mjs): a person compares the panel
 * with the app preview to check rectangle geometry and the transfer (D26) on a real display.
 *
 * The reference frame is a lattice of diagonals over a 16 px grid with a 1 px border. Change regions
 * repaint the same lattice in other colours over a tinted background, so a correctly placed region
 * continues every line seamlessly, while a region shifted by even one pixel shows a visible kink at
 * its edges. Everything is plain RGB565 data; the renderer only sends and previews it.
 */

import type { MergeStrategy } from "./pixelDiff";

/** One rectangle of a change set. */
export interface PatternRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One step of the hardware test: frames sent one after another with the given transfer options. */
export interface HwTestStep {
  /** Stable id (used by the script and the report). */
  id: string;
  /** Short description for the person running the test. */
  title: string;
  /** What to look at on the panel. */
  check: string;
  merge: MergeStrategy;
  alignment: number;
  /** Diagnostic step that may disturb the panel; only run on request. */
  optional: boolean;
  /** Complete frames sent as whole-frame transfers (no diff) after the reference frame. */
  fullFrames: Uint8Array[];
  /** Frames (RGB565 little endian) sent after the full frames, each diffed against the previous one. */
  frames: Uint8Array[];
  /** Start with the step's own full frames instead of the reference frame. */
  skipReference?: boolean;
  /** The person presses Enter when the panel has finished painting; the script measures the time. */
  measurePaint?: boolean;
  /** Write without draining (LcdCommRevA.setDrainWrites(false)), reference included: the D26 fault. */
  undrained?: boolean;
}

interface Palette {
  line: number;
  grid: number;
  background: number;
}

const GRID = 16;
const DIAGONAL = 32;
const WHITE = 0xffff;
const REFERENCE: Palette = { line: WHITE, grid: 0x4208, background: 0x0000 };
/** The alternate reference: a full frame that did not (completely) replace it stays visible. */
const ALTERNATE: Palette = { line: 0xf81f, grid: 0x0410, background: 0x2104 };
const GREEN: Palette = { line: 0x07e0, grid: 0x0200, background: 0x0006 };
const YELLOW: Palette = { line: 0xffe0, grid: 0x4200, background: 0x3000 };
const CYAN: Palette = { line: 0x07ff, grid: 0x0208, background: 0x1802 };

/**
 * The lattice colour of one pixel.
 * @param x column
 * @param y row
 * @param w frame width
 * @param h frame height
 * @param palette the colours to use
 * @returns the RGB565 value
 */
function latticePixel(x: number, y: number, w: number, h: number, palette: Palette): number {
  if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return palette.line;
  if ((x + y) % DIAGONAL === 0 || (((x - y) % DIAGONAL) + DIAGONAL) % DIAGONAL === 0) return palette.line;
  if (x % GRID === 0 || y % GRID === 0) return palette.grid;
  return palette.background;
}

/**
 * Build the reference frame: white diagonals and border over a grey 16 px grid on black. The alternate
 * variant has the same lattice in magenta and teal on dark grey.
 * @param w frame width
 * @param h frame height
 * @param alternate true for the alternate colours
 * @returns the frame as RGB565 values
 */
export function referenceFrame(w: number, h: number, alternate = false): Uint16Array {
  return latticeFrame(w, h, alternate ? ALTERNATE : REFERENCE);
}

/**
 * Build a full lattice frame in one palette.
 * @param w frame width
 * @param h frame height
 * @param palette the colours
 * @returns the frame as RGB565 values
 */
function latticeFrame(w: number, h: number, palette: Palette): Uint16Array {
  const frame = new Uint16Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) frame[y * w + x] = latticePixel(x, y, w, h, palette);
  return frame;
}

/**
 * Repaint a rectangle of a frame with the lattice in another palette.
 * @param frame the frame to change (RGB565 values)
 * @param w frame width
 * @param h frame height
 * @param rect the rectangle, inside the frame
 * @param palette the colours
 */
function paintRegion(frame: Uint16Array, w: number, h: number, rect: PatternRect, palette: Palette): void {
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) frame[y * w + x] = latticePixel(x, y, w, h, palette);
  }
}

/**
 * The change set: shapes that exercise the diff (same rows far apart, narrow column, odd position and
 * size, right and bottom edge, an L shape, a single pixel, a full-width line). Tested at 320x480 and 480x320.
 * @param w frame width
 * @param h frame height
 * @returns the rectangles
 */
export function hwTestChangeRects(w: number, h: number): PatternRect[] {
  return [
    { x: 16, y: 64, w: 64, h: 32 },
    { x: w - 80, y: 64, w: 64, h: 32 },
    { x: 152, y: 120, w: 8, h: 80 },
    { x: 13, y: 141, w: 21, h: 9 },
    { x: w - 24, y: 200, w: 24, h: 40 },
    { x: 100, y: h - 16, w: 120, h: 16 },
    { x: 40, y: 260, w: 200, h: 3 },
    { x: 120, y: 263, w: 5, h: 40 },
    { x: 201, y: 51, w: 1, h: 1 },
    { x: 0, y: 110, w, h: 1 },
  ];
}

/**
 * Copy a frame and paint rectangles into the copy.
 * @param base the frame to start from
 * @param w frame width
 * @param h frame height
 * @param rects the rectangles to paint
 * @param palette the colours
 * @returns the new frame
 */
function withRegions(
  base: Uint16Array,
  w: number,
  h: number,
  rects: PatternRect[],
  palette: Palette,
): Uint16Array {
  const frame = base.slice();
  for (const rect of rects) paintRegion(frame, w, h, rect, palette);
  return frame;
}

/**
 * Build the frame sequence of the stress step: every region alone, back to back, then all regions twice
 * in other colours. Ends with all regions green.
 * @param reference the reference frame
 * @param w frame width
 * @param h frame height
 * @param rects the change set
 * @returns the frames as RGB565 values
 */
function stressFrames(reference: Uint16Array, w: number, h: number, rects: PatternRect[]): Uint16Array[] {
  const frames: Uint16Array[] = [];
  let current = reference;
  for (const rect of rects) {
    current = withRegions(current, w, h, [rect], YELLOW);
    frames.push(current);
  }
  frames.push(withRegions(current, w, h, rects, CYAN));
  frames.push(withRegions(current, w, h, rects, GREEN));
  return frames;
}

const bytes = (frame: Uint16Array): Uint8Array =>
  new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength);

/**
 * Build all steps of the hardware test for one frame size.
 * @param w frame width
 * @param h frame height
 * @returns the steps in the order they should run
 */
export function buildHwTestSteps(w: number, h: number): HwTestStep[] {
  const reference = referenceFrame(w, h);
  const rects = hwTestChangeRects(w, h);
  const green = bytes(withRegions(reference, w, h, rects, GREEN));
  const stress = stressFrames(reference, w, h, rects).map(bytes);
  const referenceBytes = bytes(reference);
  const alternate = bytes(referenceFrame(w, h, true));
  const alternating = [alternate, referenceBytes, alternate, referenceBytes];
  const marker = bytes(withRegions(reference, w, h, [rects[0]!], GREEN));
  const fullCheck =
    "White lattice everywhere: no magenta/teal rows left from the alternate frame, no shifted rows, and the " +
    "green block top left is there. Note roughly how many seconds one full frame visibly takes to paint.";
  const placed =
    "Green blocks sit exactly where the preview shows them; inside them every line continues the white lines " +
    "outside without a kink or offset; no stray pixels, no shifted rows.";
  return [
    {
      id: "reference",
      title: "Reference full frame only",
      check:
        "White diagonal lattice over a grey 16 px grid, white 1 px border visible on all four edges, identical to the preview.",
      merge: "tiles",
      alignment: 8,
      optional: false,
      fullFrames: [],
      frames: [],
    },
    {
      id: "timing",
      title: "Timing: one full frame, press Enter the moment the panel has finished painting",
      check: "Magenta lattice on dark grey replaces the previous picture from top to bottom.",
      merge: "tiles",
      alignment: 8,
      optional: false,
      fullFrames: [alternate],
      frames: [],
      skipReference: true,
      measurePaint: true,
    },
    {
      id: "full",
      title: "4 full frames in a row, then a small update",
      check: fullCheck,
      merge: "tiles",
      alignment: 8,
      optional: false,
      fullFrames: alternating,
      frames: [marker],
    },
    {
      id: "tiles",
      title: "Reference, then the change set as tile rectangles (the app's default)",
      check: placed,
      merge: "tiles",
      alignment: 8,
      optional: false,
      fullFrames: [],
      frames: [green],
    },
    {
      id: "bands",
      title: "Reference, then the change set as bands (the fallback above 64 tile rectangles)",
      check: placed,
      merge: "bands",
      alignment: 8,
      optional: false,
      fullFrames: [],
      frames: [green],
    },
    {
      id: "stress",
      title: `Stress: ${stress.length} updates back to back (tiles)`,
      check: `${placed} The intermediate yellow and cyan updates must have left no trace.`,
      merge: "tiles",
      alignment: 8,
      optional: false,
      fullFrames: [],
      frames: stress,
    },
    {
      id: "undrained",
      title: "Negative control: the full frames of 'full' WITHOUT draining the writes (the D26 fault)",
      check:
        `${fullCheck} Expected to FAIL now and then (shifted frames); if it never does, the cause of D26 ` +
        "is no longer reproducible. May need a USB replug afterwards.",
      merge: "tiles",
      alignment: 8,
      optional: true,
      fullFrames: alternating,
      frames: [marker],
      undrained: true,
    },
    {
      id: "unaligned",
      title: "Diagnostic: rectangles NOT aligned to 8 px (tiles)",
      check: `${placed} Tells whether the 8 px alignment is needed at all; may need a USB replug afterwards.`,
      merge: "tiles",
      alignment: 1,
      optional: true,
      fullFrames: [],
      frames: [green],
    },
  ];
}

/**
 * Expand RGB565 (little endian) into opaque RGBA, for the preview canvas.
 * @param rgb565 the frame bytes
 * @param out the RGBA target, 4 bytes per pixel
 */
export function rgb565ToRgba(rgb565: Uint8Array, out: Uint8ClampedArray): void {
  const pixels = new Uint16Array(rgb565.buffer, rgb565.byteOffset, rgb565.byteLength / 2);
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i]!;
    const r = v >> 11;
    const g = (v >> 5) & 63;
    const b = v & 31;
    const o = i * 4;
    out[o] = (r << 3) | (r >> 2);
    out[o + 1] = (g << 2) | (g >> 4);
    out[o + 2] = (b << 3) | (b >> 2);
    out[o + 3] = 255;
  }
}
