/**
 * Which content the display shows: the one place that switches from one content mode to another. The dropdown, the tray
 * menu, the Content Source Switcher, the Media Player priority and the editor of the own cards all come through here.
 *
 * A switch does not wait for the one before it: what is picked last wins at once, also while a webpage is still loading
 * (the server queues its changes instead, D117). So whoever goes on after a wait asks first whether the mode is still his.
 */

import { cardBridge } from "../sourcekit/options/cardBridge";
import { setCardConnected } from "../sourcekit/options/templateCard";
import { errorMessage } from "../shared/diagnostics/errorMessage";
import { cardSource, modeExists, TEMPLATE_MODES } from "../shared/settings";
import type { ScreenModeSetting } from "../shared/settings";
import { customapiState } from "../sources/customapi/options/state";
import { isViewOpen } from "./activeView";
import { screenModeSelect, websiteCapture, websiteUrlInput } from "./elements";
import { prepareGallery, resetGalleryPlayback } from "./gallery";
import { galleryState } from "./galleryState";
import { drawClock, ensureScene, prepareWebsiteScene, renderDiff, resetPixelDiff, resetScene } from "./scene";
import { isViewMode } from "./screenModeView";
import { applyScreenModeUi, saveSettings } from "./settings";
import { state } from "./state";
import { TEMPLATE_SOURCES } from "./templateSources";
import {
  cancelWebsiteRetry,
  endCardHold,
  holdDeviceFrames,
  isWebsiteLoading,
  loadWebsiteUrl,
  parseWebsiteUrl,
} from "./website";

/** Counts the switches: one that was replaced by a newer one must not go on. */
let latestSwitch = 0;

/**
 * Select the active content mode and prepare its scene.
 * @param loadsContentNext true when the caller loads the mode's content right away (tray menu, Content
 *   Source Switcher): the website branch then keeps the previous image on the display and the focus where
 *   it is, instead of showing a black screen and focusing the URL input to wait for the user
 * @param unattended true for the Content Source Switcher, which goes back to the source before when this one does not
 *   start: a gallery without an image then sends no black picture in between
 */
export async function selectScreenMode(loadsContentNext = false, unattended = false): Promise<void> {
  latestSwitch++;
  applyScreenModeUi();
  cancelWebsiteRetry();
  // The new mode must not wait for the card of the old one.
  endCardHold();

  // Leaving a template mode ends its polling and destroys its view process.
  const source = cardSource(state.screenMode);
  for (const templateMode of TEMPLATE_MODES) {
    if (source === templateMode) continue;
    cardBridge(templateMode).stop();
    setCardConnected(false);
  }

  const mode = state.screenMode;
  // The images are only needed while they are shown.
  if (mode !== "gallery") resetGalleryPlayback();
  if (source !== null) {
    state.activeView = null;
    websiteCapture.clear();
    // Keep the previous image on the display until the card is rendered
    // (no black frame in between); the start of the card then waits for its first picture (holdForCard).
    holdDeviceFrames();
    prepareWebsiteScene();
    resetPixelDiff();
    saveSettings();
    await TEMPLATE_SOURCES[source].autoLoad();
    return;
  }

  if (state.screenMode === "website") {
    state.activeView = null;
    prepareWebsiteScene();
    resetPixelDiff();
    if (loadsContentNext) {
      holdDeviceFrames();
    } else {
      if (state.lcd) renderDiff();
      websiteUrlInput.focus();
    }
    return;
  }

  state.activeView = null;
  websiteCapture.clear();
  resetScene();

  if (mode === "gallery") {
    const own = latestSwitch;
    await prepareGallery();
    // Another source took over while the image was loading.
    if (own !== latestSwitch) return;
    if (unattended && galleryState.image === null) return;
    resetPixelDiff();
    if (state.lcd) renderDiff();
    return;
  }

  ensureScene();
  drawClock();
  resetPixelDiff();
  if (state.lcd) renderDiff();
  saveSettings();
}

/**
 * Switch to a mode like choosing it in the select and start its content right away (the select
 * alone only prepares the website). A source that cannot start says why in its form and stays selected.
 * @param wanted the mode to activate
 * @param unattended see {@link selectScreenMode}
 */
export async function activateMode(wanted: ScreenModeSetting, unattended = false): Promise<void> {
  // The Media Player priority and the tray menu can ask for an own card that was deleted meanwhile.
  const mode = modeExists(wanted, customapiState.cards) ? wanted : "clock";
  if (mode === state.screenMode) return;
  screenModeSelect.value = mode;
  await selectScreenMode(true, unattended);
  if (mode === "website") {
    const url = parseWebsiteUrl();
    if (url) await loadWebsiteUrl(url);
  }
  saveSettings();
}

/**
 * Whether the selected content could be started.
 * @returns true when its page is open, or a newer load of the webpage still runs (after a reconnect); for the gallery,
 *   when it has an image to show
 */
function isStarted(): boolean {
  if (state.screenMode === "gallery") return galleryState.image !== null;
  if (state.screenMode === "website" && isWebsiteLoading()) return true;
  return !isViewMode(state.screenMode) || isViewOpen();
}

/**
 * Switch to a mode for the Content Source Switcher: nobody is there to see why a source does not start, so the one
 * before comes back.
 * @param mode the mode to show
 * @returns false when another switch took over meanwhile
 * @throws Error when it could not be started
 */
export async function rotateTo(mode: ScreenModeSetting): Promise<boolean> {
  const previous = state.screenMode;
  const own = latestSwitch + 1;
  let failure = new Error("its content did not start");
  try {
    await activateMode(mode, true);
    if (own !== latestSwitch) return false;
    if (isStarted()) return true;
  } catch (error) {
    if (own !== latestSwitch) return false;
    failure = new Error(errorMessage(error));
  }
  await activateMode(previous);
  throw failure;
}
