/**
 * Re-prime the preview for the current content mode: for the "Sync" button, which also resends the whole frame, and
 * for the recovery after a change of the monitors, which only draws again.
 */

import { refreshPreviewBtn, systemBridge } from "../elements";
import { drawGalleryImage } from "../gallery";
import { drawClock, drawPreview, ensureScene, renderDiff, resetPixelDiff } from "../scene";
import { isViewMode } from "../screenModeView";
import { state } from "../state";
import { captureWebsiteFrame } from "../website";

/**
 * Draw the current scene again. What differs from the picture on the display is sent as usual: a change of the monitors
 * (every start of the app reports one) does not touch the display, so nothing has to be resent.
 */
export function redrawPreview(): void {
  if (isViewMode(state.screenMode) && state.websiteLoaded) {
    void captureWebsiteFrame();
  } else if (state.screenMode === "gallery") {
    drawGalleryImage();
  } else {
    ensureScene();
    drawClock();
  }
}

/** Redraw the current scene and, when a device is connected, resend it in full. */
export function refreshPreview(): void {
  redrawPreview();
  if (state.lcd) {
    resetPixelDiff();
    void renderDiff();
  }
}

/** Wire the "Sync" button and stop drawing the preview while nobody can see the window. */
export function wirePreviewControls(): void {
  refreshPreviewBtn.addEventListener("click", refreshPreview);
  systemBridge.onVisibilityChanged((visible) => {
    state.windowVisible = visible;
    drawPreview();
  });
}
