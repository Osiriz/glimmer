/** The content mode select, the website form and everything else that asks for another content mode. */

import {
  wireMediaplayerPriority,
  applyMediaplayerPriority,
} from "../../sources/mediaplayer/options/priority";
import { onOwnCardShown } from "../../sources/customapi/options/options";
import { TEMPLATE_MODES } from "../../shared/settings";
import { closeEditor, onContentReleased } from "../contentHold";
import { activateMode, rotateTo, selectScreenMode } from "../contentSwitch";
import { logger, screenModeSelect, websiteForm, websiteSetupBtn, websiteUrlInput } from "../elements";
import { restartSourceSwitcher, wireSourceSwitcher } from "../sourceSwitcher";
import { state } from "../state";
import { TEMPLATE_SOURCES } from "../templateSources";
import { wireTrayModes } from "../trayModes";
import { loadWebsite, setupWebsite } from "../website";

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
  onOwnCardShown(activateMode);
  wireSourceSwitcher(rotateTo);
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
