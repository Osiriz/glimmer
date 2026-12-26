/**
 * Custom API content mode (renderer side): opening the editor, the colour controls, starting the template view, and
 * capturing its frames for the display.
 *
 * The address and the login are only ever sent to the main process (encrypted storage), never kept in the renderer,
 * localStorage or the logs. The cards are a setting and are passed on every start. The card itself is rendered by the
 * template view in the main process; this module captures its frames whenever the template reports that it painted a
 * new card (no polling).
 */

import { holdContent, releaseContent } from "../../../renderer/contentHold";
import { logger } from "../../../renderer/elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { frameSize } from "../../../renderer/sceneCore";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import { setSecretStored } from "../../../renderer/trayModes";
import { t } from "../../../shared/i18n/translate";
import { wireCardColors } from "../../../sourcekit/options/cardColorsWiring";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { openCustomapiEditor } from "../editor/dialog";
import type { SaveResult } from "../editor/dialogLogic";
import { CustomapiStatusSchema } from "../model";
import type { CustomapiSetup, CustomapiStatus } from "../model";
import { SampleAnswerSchema } from "../sample";
import type { SampleAnswer } from "../sample";
import { customapi } from "./bridge";
import { customapiEditBtn, customapiForm, customapiLoadBtn, customapiStatus } from "./elements";
import { customapiColors, showCustomapiSummary } from "./form";
import { mountDisplayPicture } from "./picture";
import { customapiState } from "./state";

/**
 * Show a line below the form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  customapiStatus.textContent = text;
}

/**
 * Query the store of the address and reflect it in the form.
 * @returns the status, or null when it could not be read
 */
export async function refreshCustomapiStatus(): Promise<CustomapiStatus | null> {
  try {
    const status = CustomapiStatusSchema.parse(await customapi.status());
    customapiState.hasConnection = status.hasKey;
    setSecretStored("customapi", status.hasKey);
    showCustomapiSummary();
    return status;
  } catch (error) {
    logger.warn(`Custom API status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Open the template view and start asking the API. The first card arrives later; its "painted" signal triggers the
 * capture.
 * @param setup the cards
 * @returns why it did not start, null otherwise
 */
async function loadCustomapi(setup: CustomapiSetup): Promise<string | null> {
  return startTemplateCard({
    mode: "customapi",
    label: "Custom API",
    bridge: customapi,
    loadButton: customapiLoadBtn,
    setStatus,
    start: () => {
      const { hue, hue2, theme } = customapiColors.shown();
      return customapi.start(setup, hue, hue2, theme);
    },
  });
}

/** Start the card if it is set up (when the mode is selected and after the display connected). */
export async function autoLoadCustomapi(): Promise<void> {
  const status = await refreshCustomapiStatus();
  if (status?.hasKey && customapiState.setup) await loadCustomapi(customapiState.setup);
}

/**
 * Ask the API for the editor.
 * @param connection the typed address and login, null for the stored ones
 * @returns the answer, or the text of a failed call
 */
export async function loadCustomapiSample(connection: string | null): Promise<SampleAnswer | string> {
  try {
    return SampleAnswerSchema.parse(await customapi.sample(connection));
  } catch (error) {
    return ipcErrorMessage(error);
  }
}

/**
 * Save what the editor hands over and show it.
 * @param setup the cards
 * @param connection the typed address and login, null to keep the stored ones
 * @returns whether it is saved, and why it is not or why the card did not start
 */
export async function saveCustomapi(setup: CustomapiSetup, connection: string | null): Promise<SaveResult> {
  try {
    if (connection !== null) await customapi.saveSecret(connection);
  } catch (error) {
    return { saved: false, problem: ipcErrorMessage(error) };
  }
  customapiState.setup = setup;
  saveSettings();
  await refreshCustomapiStatus();
  return { saved: true, problem: await loadCustomapi(setup) };
}

/**
 * Delete the address, the login and the cards, and take the card off the display.
 * @returns what went wrong, null when everything is deleted
 */
export async function removeCustomapi(): Promise<string | null> {
  const problem = await removeStoredSecret({
    clear: () => customapi.clearSecret(),
    setStatus,
    message: t("customapi.deleted"),
    refresh: refreshCustomapiStatus,
  });
  // The cards stay when the address could not be deleted, so that it can be tried again.
  if (problem !== null) return problem;
  customapiState.setup = null;
  showCustomapiSummary();
  saveSettings();
  return null;
}

/** Open the editor. */
function openEditor(): void {
  openCustomapiEditor({
    allowLoopback: true,
    saved: () => customapiState.setup,
    hasConnection: () => customapiState.hasConnection,
    loadSample: loadCustomapiSample,
    save: saveCustomapi,
    remove: removeCustomapi,
    displaySize: () => {
      const { w, h } = frameSize(state.currentOrientation);
      return { width: w, height: h };
    },
    mountPicture: mountDisplayPicture,
    onOpen: holdContent,
    onClose: releaseContent,
  });
}

/**
 * Handle the form submit: start the card, or open the editor when nothing is set up.
 * @param event the submit event (prevented by default)
 */
async function submitCustomapiForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (customapiState.hasConnection && customapiState.setup) await loadCustomapi(customapiState.setup);
  else openEditor();
}

/** Wire the form, the colour controls and the "card painted" signal of the template view. */
export function wireCustomapiControls(): void {
  customapiForm.addEventListener("submit", (event) => void submitCustomapiForm(event));
  customapiEditBtn.addEventListener("click", openEditor);
  wireCardColors(customapiColors, customapi);
  wireCardSignals("customapi", customapi);
}
