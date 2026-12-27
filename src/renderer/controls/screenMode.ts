/** Content-mode selection (test pattern / website / gallery) and the website URL form. */

import { closeEditor, onContentReleased } from "../contentHold";
import {
  logger,
  screenModeSelect,
  websiteCapture,
  websiteForm,
  websiteSetupBtn,
  websiteUrlInput,
} from "../elements";
import { prepareGallery, resetGalleryPlayback } from "../gallery";
import {
  drawClock,
  ensureScene,
  prepareWebsiteScene,
  renderDiff,
  resetPixelDiff,
  resetScene,
} from "../scene";
import { applyScreenModeUi, saveSettings } from "../settings";
import {
  applyMediaplayerPriority,
  wireMediaplayerPriority,
} from "../../sources/mediaplayer/options/priority";
import { restartSourceSwitcher, wireSourceSwitcher } from "../sourceSwitcher";
import { state } from "../state";
import { onOwnCardShown } from "../../sources/customapi/options/options";
import { customapiState } from "../../sources/customapi/options/state";
import { setCardConnected } from "../../sourcekit/options/templateCard";
import { TEMPLATE_SOURCES } from "../templateSources";
import { cardBridge } from "../../sourcekit/options/cardBridge";
import { wireTrayModes } from "../trayModes";
import {
  cancelWebsiteRetry,
  endCardHold,
  holdDeviceFrames,
  loadWebsite,
  loadWebsiteUrl,
  parseWebsiteUrl,
  setupWebsite,
} from "../website";
import { cardSource, modeExists, TEMPLATE_MODES } from "../../shared/settings";
import type { ScreenModeSetting } from "../../shared/settings";

/**
 * Select the active content mode and prepare its scene.
 * @param loadsContentNext true when the caller loads the mode's content right away (tray menu, Content
 *   Source Switcher): the website branch then keeps the previous image on the display and the focus where
 *   it is, instead of showing a black screen and focusing the URL input to wait for the user
 */
export async function selectScreenMode(loadsContentNext = false): Promise<void> {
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
    state.websiteLoaded = false;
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
    state.websiteLoaded = false;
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

  state.websiteLoaded = false;
  websiteCapture.clear();
  resetScene();

  if (mode === "gallery") {
    await prepareGallery();
    // Another source took over while the image was loading.
    if (state.screenMode !== mode) return;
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
 * alone only prepares the website). Used by the tray menu, the Content Source Switcher and the editor of the own cards.
 * @param wanted the mode to activate
 */
async function activateMode(wanted: ScreenModeSetting): Promise<void> {
  // The Media Player priority and the tray menu can ask for an own card that was deleted meanwhile.
  const mode = modeExists(wanted, { customapiCards: [...customapiState.cards] }) ? wanted : "clock";
  if (mode === state.screenMode) return;
  screenModeSelect.value = mode;
  await selectScreenMode(true);
  if (mode === "website") {
    const url = parseWebsiteUrl();
    if (url) await loadWebsiteUrl(url);
  }
  saveSettings();
}

/** Wire the mode select and the website URL form. */
export function wireScreenModeControls(): void {
  screenModeSelect.addEventListener("change", () => {
    selectScreenMode().catch((error: unknown) => logger.error(`Mode switch failed: ${error}`));
    // A manual choice restarts the Content Source Switcher's countdown.
    restartSourceSwitcher();
  });
  websiteForm.addEventListener("submit", (event) => void loadWebsite(event));
  websiteSetupBtn.addEventListener("click", () => {
    // Setting the page up is a manual choice: once it is done, the Media Player priority catches up and the
    // Content Source Switcher counts its interval from here.
    setupWebsite()
      .catch((error: unknown) => logger.error(`Webpage setup failed: ${error}`))
      .finally(() => {
        applyMediaplayerPriority();
        restartSourceSwitcher();
      });
  });
  websiteUrlInput.addEventListener("input", () => websiteUrlInput.setCustomValidity(""));
  for (const templateMode of TEMPLATE_MODES) TEMPLATE_SOURCES[templateMode].wire();
  onContentReleased(() => {
    applyMediaplayerPriority();
    restartSourceSwitcher();
  });
  onOwnCardShown((mode) => activateMode(mode));
  wireSourceSwitcher(activateMode);
  wireMediaplayerPriority(activateMode);
  wireTrayModes((mode) => {
    // The editor of a source belongs to the mode on the display; its changes are kept.
    if (mode !== state.screenMode) closeEditor();
    activateMode(mode).catch((error: unknown) =>
      logger.error(`Mode switch from the tray menu failed: ${error}`),
    );
    restartSourceSwitcher();
  });
}
