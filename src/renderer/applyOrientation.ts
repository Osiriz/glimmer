/** Turns the picture on the display, and what is drawn for it. */

import { orientationFromString } from "../shared/display/connectionLogic";
import { isViewOpen } from "./activeView";
import { orientationSelect } from "./elements";
import { drawGalleryImage, prepareGallery } from "./gallery";
import {
  drawClock,
  ensureScene,
  frameSize,
  prepareWebsiteScene,
  renderDiff,
  resetPixelDiff,
  resetScene,
} from "./scene";
import { sceneState } from "./sceneState";
import { isViewMode } from "./screenModeView";
import { state } from "./state";
import { captureWebsiteFrame } from "./website";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Send the selected orientation to the display and re-prime the scene.
 *  @param sync when true, also submit a diff frame after the change */
export async function applyOrientation(sync = true): Promise<void> {
  const lcd = state.lcd;
  if (!lcd) return;
  const previousSize = frameSize(state.currentOrientation);
  state.currentOrientation = orientationFromString(orientationSelect.value);
  await lcd.setOrientation(state.currentOrientation);
  // A view mode keeps its captured frame when only the direction flips (same size): resizing the canvas
  // would clear it, and an unchanged page is not captured again. Otherwise the new frame replaces it
  // as soon as it is captured; until then nothing is sent (see renderDiff).
  const keepViewFrame =
    isViewMode(state.screenMode) &&
    sceneState.viewFrameDrawn &&
    frameSize(state.currentOrientation).w === previousSize.w;
  if (!keepViewFrame) resetScene();
  // Before the capture below: it sends its frame at once, and the old baseline has the old width and height.
  resetPixelDiff();

  if (isViewMode(state.screenMode)) {
    if (!keepViewFrame) prepareWebsiteScene();
    if (isViewOpen()) {
      // The page follows the new size (announced by prepareWebsiteScene) within a few frames.
      await sleep(250);
      await captureWebsiteFrame();
    }
  } else if (state.screenMode === "gallery") {
    await prepareGallery();
    drawGalleryImage();
  } else {
    ensureScene();
    drawClock();
  }

  if (sync) renderDiff();
}
