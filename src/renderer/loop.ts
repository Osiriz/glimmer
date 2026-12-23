/**
 * The render loop: keeps the scene fresh (clock / website capture / gallery
 * advance) and submits the newest frame to the SendLoop. Drawing and sending
 * are decoupled so the preview never freezes while a full-frame transfer
 * blocks for about 2 s.
 */

import { logger, previewTime } from "./elements";
import { maskedStack } from "./errorStack";
import { advanceGallery, drawGalleryImage, prepareGallery } from "./gallery";
import { shouldAdvanceGallery } from "../shared/content/galleryLogic";
import { isViewMode } from "./screenModeView";
import { updateDarkPreview } from "./darkModeForm";
import { darkModeNow } from "./sceneCore";
import { drawClock, ensureScene, renderDiff } from "./scene";
import { connection } from "./connectionMachine";
import { state } from "./state";
import { captureWebsiteFrame } from "./website";
import { LOOP_INTERVAL_MS } from "../shared/content/intervals";
import { isTemplateMode } from "../shared/settings";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The errors of the loop that are logged already: a broken frame usually fails again with every tick. */
const loggedErrors = new Set<string>();

/**
 * Run one step of the loop. A failure is logged once and costs this frame only: a loop that ended would freeze the
 * display while the window still says that it is connected.
 * @param step the work of this step
 */
async function guarded(step: () => void | Promise<void>): Promise<void> {
  try {
    await step();
  } catch (error) {
    const text = String(error);
    if (loggedErrors.has(text)) return;
    loggedErrors.add(text);
    logger.error(`Render loop: a frame failed: ${maskedStack(error)}`);
  }
}

/** Draw the scene the loop starts with. */
async function drawFirstFrame(): Promise<void> {
  if (isViewMode(state.screenMode) && state.websiteLoaded) {
    await captureWebsiteFrame();
  } else if (state.screenMode === "test") {
    ensureScene();
    drawClock();
  } else if (state.screenMode === "gallery") {
    await prepareGallery();
    drawGalleryImage();
  }
  tick();
}

/** Draw the current scene into the offscreen canvas and blit it to the
 *  preview (clock / website capture / gallery advance). */
function drawFrame(): void {
  const time = new Date().toTimeString().slice(0, 5);
  if (previewTime.textContent !== time) previewTime.textContent = time;
  updateDarkPreview();
  if (state.screenMode === "website") {
    if (state.websiteLoaded) void captureWebsiteFrame();
  } else if (isTemplateMode(state.screenMode)) {
    // Event-driven: the template view reports each painted card (see the
    // wire* function of each source in templateSources.ts), so there is
    // nothing to poll or redraw here.
  } else if (state.screenMode === "gallery") {
    // Switch to the next image when the configured interval elapsed. A monotonic clock: with the
    // wall clock, setting it back would keep the same image up for as long as the jump.
    const now = performance.now();
    if (
      shouldAdvanceGallery(
        state.galleryFiles.length,
        state.galleryIndex,
        now,
        state.galleryLastSwitchAt,
        state.galleryDurationMs,
      )
    ) {
      state.galleryLastSwitchAt = now;
      void advanceGallery();
    }
    drawGalleryImage();
  } else {
    drawClock();
  }
}

/** Draw a fresh frame and hand it to the SendLoop (frame-dropping). */
function tick(): void {
  // While connecting, the init sequence is still running and connect() queues the first frame itself.
  if (!state.lcd || !state.pixelDiff || connection.isClosing || connection.isConnecting) return;
  // With main-process change detection, unchanged website pages
  // never reach the renderer — skip the (expensive) full readback+diff.
  // Other modes redraw every tick and always need a diff run.
  // The dark mode starting or ending changes every pixel without any source having drawn something new.
  if (isViewMode(state.screenMode) && !state.websiteFrameDirty && darkModeNow() === state.darkShown) return;
  renderDiff();
  state.websiteFrameDirty = false;
}

/** Start the render loop (no-op when already running). Draws the scene once
 *  per second and submits the newest frame to the SendLoop. */
export async function startAnimation(): Promise<void> {
  if (state.animLoopRunning) return;
  state.animEnabled = true;
  state.animLoopRunning = true;

  await guarded(drawFirstFrame);

  // The draw tick drives the scene and submits the newest frame to the
  // SendLoop, which serializes the (potentially slow) serial transfer and
  // drops stale frames — the UI never blocks on the wire.
  while (state.animEnabled) {
    await sleep(LOOP_INTERVAL_MS);
    if (!state.animEnabled) break;
    await guarded(() => {
      drawFrame();
      tick();
    });
  }
  state.animLoopRunning = false;
}
