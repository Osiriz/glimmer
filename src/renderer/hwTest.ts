/**
 * Manual hardware test (dev builds only, driven by scripts/cdp-hwtest.mjs through window.__turing).
 *
 * Pauses the render loop, sends the patterns of hwTestPatterns.ts to the panel with the transfer
 * options of each step and shows the expected result in the preview, so a person can compare panel
 * and preview. Everything goes through the transaction queue of the driver. The patterns are RGB565, so only a serial
 * panel that takes that format can be tested. end() restores normal operation
 * with a fresh diff baseline, so the next frame is a full frame.
 */

import { canvas, ctx } from "./elements";
import { startAnimation } from "./loop";
import { frameSize, resetPixelDiff } from "./scene";
import { sceneState } from "./sceneState";
import { switcherState } from "./switcherState";
import { state } from "./state";
import { buildHwTestSteps, referenceFrame, rgb565ToRgba } from "../shared/display/hwTestPatterns";
import type { HwTestStep } from "../shared/display/hwTestPatterns";
import { PixelDiff } from "../shared/display/pixelDiff";

/** What a step sent, for the report. */
export interface HwTestStepResult {
  id: string;
  /** Full frames sent after the reference frame. */
  fullFrames: number;
  /** Time for those full frames including their waits (as the host sees it, not the panel). */
  fullMs: number;
  /** Rectangles sent after the reference frame. */
  rects: number;
  /** Pixel bytes sent after the reference frame (headers not counted). */
  bytes: number;
  /** Time for the step's updates, without the reference frame. */
  ms: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let running = false;

/** @returns the frame size of the current orientation */
export function hwTestInfo(): { w: number; h: number } {
  return frameSize(state.currentOrientation);
}

/** @returns the steps for the current orientation (without frame data) */
export function listHwTestSteps(): Array<
  Pick<HwTestStep, "id" | "title" | "check" | "optional"> & { measurePaint: boolean }
> {
  const { w, h } = frameSize(state.currentOrientation);
  return buildHwTestSteps(w, h).map(({ id, title, check, optional, measurePaint }) => ({
    id,
    title,
    check,
    optional,
    measurePaint: measurePaint === true,
  }));
}

/**
 * Take the panel over for the test: requires a connection and the test pattern mode, stops the render
 * loop, keeps other frames off the device and waits until the send pipeline is idle.
 */
export async function beginHwTest(): Promise<void> {
  if (!state.lcd || !state.sendLoop) throw new Error("Not connected to the display.");
  if (state.capabilities.pixelFormat !== "rgb565")
    throw new Error("The hardware test only works with a panel that takes RGB565.");
  if (state.screenMode !== "test")
    throw new Error("Switch the screen mode to the test pattern first (window.__turing.showTestPattern()).");
  // The switcher would change the screen mode in the middle of the test.
  if (switcherState.enabled) throw new Error("Turn the Content Source Switcher off first.");
  running = true;
  // renderDiff() sends nothing while the hold lasts; the loop must stop so it stops redrawing the preview.
  sceneState.holdUntil = Number.POSITIVE_INFINITY;
  state.animEnabled = false;
  while (state.animLoopRunning) await sleep(50);
  await state.sendLoop.flush();
}

/**
 * Run one step: send the reference frame, then the step's frames with its transfer options.
 * @param id the step id
 * @param referenceGapMs extra pause after the reference frame, before the updates
 *        (isolates the full-frame -> update transition)
 * @returns what was sent and how long it took
 */
export async function runHwTestStep(id: string, referenceGapMs = 0): Promise<HwTestStepResult> {
  const lcd = state.lcd;
  if (!running || !lcd) throw new Error("Call begin() while connected first.");
  const { w, h } = frameSize(state.currentOrientation);
  const step = buildHwTestSteps(w, h).find((s) => s.id === id);
  if (!step) throw new Error(`Unknown hardware test step: ${id}`);

  const reference = new Uint8Array(referenceFrame(w, h).buffer);
  const lastFull = step.fullFrames.at(-1) ?? reference;
  showPreview(step.frames.at(-1) ?? lastFull, w, h);

  const previousDrain = lcd.getDrainWrites?.() ?? false;
  let rects = 0;
  let bytes = 0;
  let fullMs = 0;
  let started = 0;
  try {
    lcd.setDrainWrites?.(step.undrained !== true);
    if (!step.skipReference) {
      await lcd.displayPilImage(reference, 0, 0, w, h);
      if (referenceGapMs > 0) await sleep(referenceGapMs);
    }
    const fullStarted = performance.now();
    for (const frame of step.fullFrames) await lcd.displayPilImage(frame, 0, 0, w, h);
    fullMs = Math.round(performance.now() - fullStarted);

    const diff = new PixelDiff(w, h, { merge: step.merge, alignment: step.alignment });
    diff.synchronize(lastFull);
    started = performance.now();
    for (const frame of step.frames) {
      for (const command of diff.update(frame)) {
        for (const r of command.type === "full" ? [command.rectangle] : command.rects) {
          rects++;
          bytes += r.pixels.byteLength;
          await lcd.displayPilImage(r.pixels, r.x, r.y, r.w, r.h);
        }
      }
    }
  } finally {
    lcd.setDrainWrites?.(previousDrain);
  }
  return {
    id,
    fullFrames: step.fullFrames.length,
    fullMs,
    rects,
    bytes,
    ms: Math.round(performance.now() - started),
  };
}

/** Give the panel back: release the hold, force a full frame and restart the render loop. */
export function endHwTest(): void {
  running = false;
  sceneState.holdUntil = 0;
  if (state.lcd) resetPixelDiff();
  void startAnimation();
}

/**
 * Show the expected panel content in the preview canvas.
 * @param rgb565 the frame
 * @param w frame width
 * @param h frame height
 */
function showPreview(rgb565: Uint8Array, w: number, h: number): void {
  const rgba = new Uint8ClampedArray(w * h * 4);
  rgb565ToRgba(rgb565, rgba);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
}
