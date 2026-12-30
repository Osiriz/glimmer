/**
 * Scene drawing + frame capture/transfer for the smart screen renderer.
 * Owns the offscreen scene canvas, the static test background, and the
 * PixelDiff/RGB565 pipeline that produces the bytes sent to the device.
 */

import { canvas, ctx, previewWrapper, screenViewport } from "./elements";
import { sceneState } from "./sceneState";
import { state } from "./state";
import { frameSize } from "./sceneCore";
import { announceLayoutSize, announceWindowFit } from "./viewBridge";
import { contentWidthFor, previewDivisor } from "../shared/display/previewLayout";
export {
  frameSize,
  setCapabilities,
  setDisplaySize,
  resetScene,
  resetPixelDiff,
  captureFrame,
  transferFrame,
  renderDiff,
  sendChangedFrame,
} from "./sceneCore";

/** Size the preview canvases and show them at a whole-number scale (D52): 1:1 up to a long side of 800 px,
 *  half size for the 7" panel. The page makes room for the box (a CSS variable) and the window grows to hold it.
 *  @param w the frame width in pixels
 *  @param h the frame height in pixels */
export function resizePreview(w: number, h: number): void {
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  previewWrapper.style.width = `${w}px`;
  previewWrapper.style.height = `${h}px`;

  // Show the preview at a whole-number scale (1 = native, 2 = 2:1, …) so every device pixel maps to an integer
  // block of source pixels: the preview stays pixel-identical to the physical screen (no uneven nearest-neighbour
  // sampling, no blur). The scale follows the display, not the window: the window grows to hold the box instead.
  // Only a screen that cannot hold that window makes the scale smaller (previewDivisor).
  const frameWidth = Math.max(0, window.outerWidth - window.innerWidth);
  const divisor = previewDivisor(w, h, window.screen.availWidth - frameWidth);
  const viewportW = w / divisor;
  const viewportH = h / divisor;
  // This runs with every drawn frame: only a box of another size makes room on the page and asks for the window.
  const boxChanged =
    screenViewport.style.width !== `${viewportW}px` || screenViewport.style.height !== `${viewportH}px`;
  screenViewport.style.width = `${viewportW}px`;
  screenViewport.style.height = `${viewportH}px`;
  // A round display is shown round: what it cuts off is cut off here, too.
  screenViewport.toggleAttribute("data-round", state.capabilities.round === true);
  // The forms of some sources say what a round display does differently.
  document.documentElement.toggleAttribute("data-round-display", state.capabilities.round === true);
  const scale = 1 / divisor;
  previewWrapper.style.transformOrigin = "top left";
  previewWrapper.style.transform = scale === 1 ? "none" : `scale(${scale})`;

  // The page makes room for the box first (the column of the preview is as wide as the box needs), then the
  // window is asked to follow it.
  if (boxChanged) {
    document.documentElement.style.setProperty("--preview-w", `${viewportW}px`);
    announceWindowFit(contentWidthFor(viewportW));
  }

  // The card views and the website render offscreen at the full display size, whatever the size of the box
  // above (D53, D54); the preview is this canvas with their captured frame.
  announceLayoutSize(w, h, state.capabilities.round === true);
}

/** Show the scene in the preview; nothing while nobody can see the window (it catches up when it is shown again). */
export function drawPreview(): void {
  if (state.windowVisible && sceneState.canvas) ctx.drawImage(sceneState.canvas, 0, 0);
}

/** Prepare the offscreen scene canvas for the website mode (black base). */
export function prepareWebsiteScene(): void {
  const { w, h } = frameSize(state.currentOrientation);
  resizePreview(w, h);

  sceneState.background = null;
  if (!sceneState.canvas) sceneState.canvas = document.createElement("canvas");
  sceneState.canvas.width = w;
  sceneState.canvas.height = h;
  sceneState.context = sceneState.canvas.getContext("2d", { willReadFrequently: true })!;
  sceneState.context.fillStyle = "#000000";
  sceneState.context.fillRect(0, 0, w, h);
  // The scene is only a black placeholder until the first captured frame is drawn into it.
  sceneState.viewFrameDrawn = false;
  drawPreview();
}

/**
 * Build the static test background (black, grid, rulers, colour swatches) once
 * into bgCanvas and composite it into the offscreen scene canvas. Returns true
 * if it was (re)built.
 * @returns true when the scene background was (re)built, false when reused
 */
export function ensureScene(): boolean {
  const { w, h } = frameSize(state.currentOrientation);
  resizePreview(w, h);

  if (sceneState.background && sceneState.background.width === w && sceneState.background.height === h)
    return false;

  if (!sceneState.background) sceneState.background = document.createElement("canvas");
  sceneState.background.width = w;
  sceneState.background.height = h;
  const bctx = sceneState.background.getContext("2d", { willReadFrequently: false })!;

  // Black base.
  bctx.fillStyle = "#000000";
  bctx.fillRect(0, 0, w, h);

  const GRID = 20;
  const LABEL = 40;

  // Grid.
  bctx.strokeStyle = "#333333";
  bctx.lineWidth = 1;
  bctx.beginPath();
  for (let x = GRID; x < w; x += GRID) {
    bctx.moveTo(x + 0.5, 0);
    bctx.lineTo(x + 0.5, h);
  }
  for (let y = GRID; y < h; y += GRID) {
    bctx.moveTo(0, y + 0.5);
    bctx.lineTo(w, y + 0.5);
  }
  bctx.stroke();

  // Rulers.
  bctx.font = "10px monospace";
  bctx.fillStyle = "#c8c8d0";
  bctx.textBaseline = "top";
  bctx.textAlign = "left";
  for (let y = 0; y <= h - LABEL; y += LABEL) {
    bctx.fillText(String(y), 2, y + 1);
  }
  bctx.textAlign = "right";
  for (let y = 0; y <= h - LABEL; y += LABEL) {
    bctx.fillText(String(y), w - 2, y + 1);
  }
  bctx.textAlign = "center";
  for (let x = LABEL; x <= w - LABEL; x += LABEL) {
    bctx.fillText(String(x), x, 26);
  }

  // Colour swatches.
  const swatches: Array<{ color: string; name: string }> = [
    { color: "#ff4d4d", name: "R" },
    { color: "#4dff4d", name: "G" },
    { color: "#4d4dff", name: "B" },
    { color: "#ffff4d", name: "Y" },
    { color: "#4dffff", name: "C" },
    { color: "#ff4dff", name: "M" },
    { color: "#ffffff", name: "W" },
  ];
  const sw = 36;
  const gap = 4;
  const startY = Math.round(h * 0.78);
  let x = Math.round((w - swatches.length * (sw + gap) + gap) / 2);
  bctx.font = "11px monospace";
  bctx.textBaseline = "middle";
  for (const s of swatches) {
    bctx.fillStyle = s.color;
    bctx.fillRect(x, startY, sw, sw);
    bctx.fillStyle = "#000000";
    bctx.textAlign = "center";
    bctx.fillText(s.name, x + sw / 2, startY + sw / 2);
    x += sw + gap;
  }
  bctx.textBaseline = "top";

  // (Re)create the offscreen scene canvas and copy the background into it.
  if (!sceneState.canvas) sceneState.canvas = document.createElement("canvas");
  sceneState.canvas.width = w;
  sceneState.canvas.height = h;
  sceneState.context = sceneState.canvas.getContext("2d", { willReadFrequently: true })!;
  sceneState.context.drawImage(sceneState.background, 0, 0);

  return true;
}

/** Draw the dynamic clock centred on the display, restoring its background first. */
export function drawClock(): void {
  const { w, h } = frameSize(state.currentOrientation);
  const sc = sceneState.context;
  if (!sceneState.canvas || !sc || !sceneState.background) return;

  const clockW = Math.min(140, w);
  const clockH = Math.min(40, h);
  const clockX = Math.round(w / 2 - clockW / 2);
  const clockY = Math.round(h / 2 - clockH / 2);
  sc.drawImage(sceneState.background, clockX, clockY, clockW, clockH, clockX, clockY, clockW, clockH);

  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 8);
  sc.fillStyle = "#ffd700";
  sc.font = "bold 26px monospace";
  sc.textAlign = "center";
  sc.textBaseline = "middle";
  sc.fillText(timeStr, w / 2, h / 2);

  drawPreview();
}
