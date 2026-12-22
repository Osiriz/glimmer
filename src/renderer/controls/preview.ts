/**
 * Re-prime the preview for the current content mode. Shared by the "Sync"
 * button and the display-changed recovery so both take exactly the same path.
 */

import { refreshPreviewBtn } from "../elements";
import { drawGalleryImage } from "../gallery";
import { drawClock, ensureScene, renderDiff, resetPixelDiff } from "../scene";
import { isViewMode } from "../screenModeView";
import { state } from "../state";
import { captureWebsiteFrame } from "../website";

/** Redraw the current scene and, when a device is connected, resend it in full. */
export function refreshPreview(): void {
  if (isViewMode(state.screenMode) && state.websiteLoaded) {
    void captureWebsiteFrame();
  } else if (state.screenMode === "gallery") {
    drawGalleryImage();
  } else {
    ensureScene();
    drawClock();
  }
  if (state.lcd) {
    resetPixelDiff();
    void renderDiff();
  }
}

/** Wire the "Sync" button. */
export function wirePreviewControls(): void {
  refreshPreviewBtn.addEventListener("click", refreshPreview);
}
