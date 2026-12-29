/**
 * Scene core logic: frame sizing, diff/render decisions and frame capture,
 * split out of scene.ts so it is unit-testable in Node without a DOM.
 *
 * These functions never touch the DOM/canvas directly — they operate on the
 * renderer `state` container and the pure shared modules (PixelDiff,
 * FrameConverter, PanelDriver). The canvas-bound drawing functions stay in scene.ts;
 * this module holds the decisions (what to send, when to send) only.
 */

import { darkenPixels, isDarkModeActive } from "../shared/display/darkMode";
import { createFrameConverter } from "../shared/display/frameConverter";
import {
  sizeIn,
  type DisplaySize,
  type Orientation,
  type PanelCapabilities,
} from "../shared/display/panelDriver";
import { createPanelDiff, sendFrame } from "../shared/display/sendFrame";
import { isViewMode } from "./screenModeView";
import { connectionFacts } from "./connectionFacts";
import { connection } from "./connectionMachine";
import { sceneState } from "./sceneState";
import { state } from "./state";
import { logger } from "./logger";

/** Map an orientation to the frame dimensions of the connected display.
 *  @param orientation the display orientation
 *  @returns the frame size in pixels */
export function frameSize(orientation: Orientation): { w: number; h: number } {
  const { width, height } = sizeIn(state.displaySize, orientation);
  return { w: width, h: height };
}

/** Take over the size the panel reported (lcd.initSize()). A different size drops everything that was sized
 *  for the old one: the frame converter, the scene with its pixel diff and the captured frame of a view mode
 *  (otherwise the next orientation step would take that frame for one that still fits, see applyOrientation).
 *  The same size changes nothing.
 *  @param size the size of the display in portrait */
export function setDisplaySize(size: DisplaySize): void {
  const current = state.displaySize;
  if (size.width === current.width && size.height === current.height) return;
  state.displaySize = size;
  sceneState.converter = null;
  sceneState.viewFrameDrawn = false;
  resetScene();
}

/** Take over what a connected panel can do. Another pixel format drops the converter and the pixel diff of the old one.
 *  @param capabilities the capabilities after lcd.initSize() */
export function setCapabilities(capabilities: PanelCapabilities): void {
  if (capabilities.pixelFormat !== state.capabilities.pixelFormat) {
    sceneState.converter = null;
    sceneState.pixelDiff = null;
  }
  state.capabilities = capabilities;
}

/** (Re)create the static background and reset the clock change-tracking. */
export function resetScene(): void {
  sceneState.background = null;
  sceneState.canvas = null;
  sceneState.context = null;
  sceneState.pixelDiff = null;
}

/** Create a fresh PixelDiff baseline for the current orientation. */
export function resetPixelDiff(): void {
  const { w, h } = frameSize(state.currentOrientation);
  sceneState.pixelDiff = createPanelDiff(state.capabilities, w, h);
  // A fresh PixelDiff baseline means the next loop iteration must send,
  // regardless of the website change-detection flag.
  sceneState.frameDirty = true;
}

/** Whether the frame for the panel is to be darkened now (the dark mode of the settings and the time of day).
 *  @returns true while the dark mode is active */
export function darkModeNow(): boolean {
  return isDarkModeActive(state.darkMode, new Date());
}

/** Capture the current scene in the pixel format of the panel. With the dark mode active the picture is turned into dimmed greys first (D74):
 *  this is the one place where it happens, so no source and no card has to know about it. The scene canvas and what
 *  the sources draw stay in colour.
 *  @returns the frame of the current scene canvas */
export function captureFrame(): Uint8Array {
  const { w, h } = frameSize(state.currentOrientation);
  const sc = sceneState.context!;
  const imageData = sc.getImageData(0, 0, w, h);
  sceneState.darkShown = darkModeNow();
  if (sceneState.darkShown) darkenPixels(imageData.data);
  sceneState.converter ??= createFrameConverter(state.capabilities.pixelFormat, w * h);
  return sceneState.converter.convert(imageData);
}

/**
 * Transfer a full desired frame: PixelDiff decides between a full frame and
 * aligned changed regions, then serializes the transfer through lcd's
 * transaction queue. Runs inside the SendLoop, so one transfer at a time and
 * only the newest submitted frame reaches the device (frame dropping).
 * @param frame the complete desired frame in the pixel format of the panel
 * @returns whether something was sent
 */
export async function transferFrame(frame: Uint8Array): Promise<boolean> {
  const lcd = state.lcd;
  const pixelDiff = sceneState.pixelDiff;
  if (!lcd || !pixelDiff) return false;
  const sent = await sendFrame({
    lcd,
    diff: pixelDiff,
    frame,
    record: (record) => {
      sceneState.transferHistory.record(record);
      connectionFacts.transfer(record);
    },
    // The overlay on the preview flashes changed regions (not full frames) right away: the writes take long on the
    // serial link, and the preview already shows the new picture.
    onRegions: (areas) =>
      sceneState.transferHistory.begin({ areas, frame: frameSize(state.currentOrientation) }),
    now: () => performance.now(),
    wallClock: () => Date.now(),
  });
  if (sent === null) return false;

  const now = Date.now();
  if (now - sceneState.lastDiffLog > 2000) {
    sceneState.lastDiffLog = now;
    logger.debug(`diff: ${sent.kind} · ${sent.rects} rect(s) · ${(sent.bytes / 1024).toFixed(1)} KiB`);
  }
  return true;
}

/**
 * Request a render: capture the current scene and hand it to the
 * SendLoop. Non-blocking — returns immediately, the transfer proceeds in the
 * background and drops stale frames when the serial link is slower than the
 * draw rate.
 */
export function renderDiff(): void {
  if (!state.lcd || !sceneState.pixelDiff || !sceneState.context || !state.sendLoop) return;
  // While connecting, the init sequence is still running; the new connection sends the first frame itself. A frame
  // sent before that would go out a second time, because the new connection starts with a new diff baseline.
  if (connection.isClosing || connection.isConnecting) return;
  // Hold-off after a screen switch (see holdDeviceFrames in website.ts): the
  // scene is not complete yet. The frame stays marked, so the end of the hold sends it.
  // The same goes for the minute against image retention, which has the panel for itself (D97).
  if (sceneState.retentionRunning || performance.now() < sceneState.holdUntil) {
    sceneState.frameDirty = true;
    return;
  }
  // A view mode has nothing to show until its first frame is captured: the scene is only the black
  // placeholder, which must not reach the device. The capture sends its frame itself.
  if (isViewMode(state.screenMode) && !sceneState.viewFrameDrawn) return;
  state.sendLoop.submit(captureFrame());
  sceneState.frameDirty = false;
}

/**
 * Send the scene when it holds something new: called by every tick of the render loop and right after a capture, so a
 * captured frame does not wait for the next tick.
 */
export function sendChangedFrame(): void {
  // The pages and the gallery mark the scene when they draw something new: skip the (expensive) full readback and
  // diff otherwise. The test pattern redraws every tick and always needs a diff run.
  // The dark mode starting or ending changes every pixel without any source having drawn something new.
  const marksChanges = isViewMode(state.screenMode) || state.screenMode === "gallery";
  if (marksChanges && !sceneState.frameDirty && darkModeNow() === sceneState.darkShown) return;
  renderDiff();
}
