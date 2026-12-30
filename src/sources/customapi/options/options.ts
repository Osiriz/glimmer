/**
 * The own cards (renderer side): opening the editor, saving and deleting cards, the colour controls, starting the
 * template view, and capturing its frames for the display.
 *
 * The address and the login are only ever sent to the main process (encrypted storage), never kept in the renderer,
 * the settings or the logs. What a card shows is a setting and is passed on every start. The card itself is rendered by the
 * template view in the main process; this module captures its frames whenever the template reports that it painted a
 * new card (no polling).
 */

import { holdContent, releaseContent } from "../../../renderer/contentHold";
import { appInfo, logger } from "../../../renderer/elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { frameSize } from "../../../renderer/sceneCore";
import { applyScreenModeUi, saveSettings, tookOwnCards } from "../../../renderer/settings";
import { showSwitcherSettings } from "../../../renderer/controls/switcherSettings";
import { switcherState } from "../../../renderer/switcherState";
import { state } from "../../../renderer/state";
import { syncTrayModes } from "../../../renderer/trayModes";
import type { ScreenModeSetting } from "../../../shared/settings";
import { t } from "../../../shared/i18n/translate";
import { wireCardColors } from "../../../sourcekit/options/cardColorsWiring";
import {
  setCardConnected,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { OWN_CARD_PROBLEM_TEXTS, OwnCardOutcomeSchema } from "../cardChange";
import type { OwnCardChange, OwnCardOutcome } from "../cardChange";
import { openCustomapiEditor } from "../editor/dialog";
import type { SaveResult } from "../editor/dialogLogic";
import { editedCard } from "../editor/editedCard";
import { mountKeptCards } from "../form/form";
import { CustomapiStatusSchema } from "../keptCards";
import type { CustomapiSetup } from "../model";
import { cardOf, newCardId, ownMode } from "../ownCards";
import type { OwnCard } from "../ownCards";
import { SampleAnswerSchema } from "../sample";
import type { SampleAnswer } from "../sample";
import { customapi } from "./bridge";
import {
  customapiEditBtn,
  customapiForm,
  customapiLoadBtn,
  customapiRoundSection,
  customapiStatus,
  ownCardNewBtn,
  ownCardsKept,
} from "./elements";
import { changeRoundSection, customapiColors, listOwnCards, offerNewCard, shownRoundSection } from "./form";
import { mountDisplayPicture } from "./picture";
import { customapiState } from "./state";

/**
 * Show a line below the form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  customapiStatus.textContent = text;
}

/** Shows a content mode like a choice in the dropdown (set by the module that switches modes, which imports this one). */
let showMode: ((mode: ScreenModeSetting) => Promise<void>) | null = null;

/** Why the last card did not start, null when it did. */
let startProblem: string | null = null;

/** The card whose page may still be open. */
let started: string | null = null;

/**
 * Say how a content mode is shown.
 * @param show shows it like a choice in the dropdown
 */
export function onOwnCardShown(show: (mode: ScreenModeSetting) => Promise<void>): void {
  showMode = show;
}

/** Ask the main process which cards have a stored address, and which ones it could not read. */
export async function refreshCustomapiStatus(): Promise<void> {
  try {
    const { stored, kept } = CustomapiStatusSchema.parse(await customapi.status());
    Object.assign(customapiState, { stored, kept });
    showKeptCards(kept);
    offerNewCard();
    syncTrayModes();
  } catch (error) {
    logger.warn(`Custom API status unreadable: ${ipcErrorMessage(error)}`);
  }
}

/**
 * Open the template view and start asking the API. The first card arrives later; its "painted" signal triggers the
 * capture.
 * @param card the card
 * @returns why it did not start, null otherwise
 */
async function loadCustomapi(card: OwnCard): Promise<string | null> {
  const { id, setup } = card;
  started = id;
  startProblem = await startTemplateCard({
    mode: ownMode(id),
    label: "Custom API",
    bridge: customapi,
    loadButton: customapiLoadBtn,
    setStatus,
    start: () => {
      const { hue, hue2, theme } = customapiColors.shown();
      return customapi.start(id, setup, hue, hue2, theme, shownRoundSection());
    },
  });
  return startProblem;
}

/** @returns the card that is chosen in the dropdown, undefined for another source */
function chosenCard(): OwnCard | undefined {
  return cardOf(customapiState.cards, state.screenMode);
}

/** Start the chosen card (when its mode is selected and after the display connected). */
export async function autoLoadCustomapi(): Promise<void> {
  startProblem = null;
  const card = chosenCard();
  if (card === undefined) return;
  if (started !== card.id) {
    // Another own card has the page: its last picture must not pass for one of this card.
    customapi.stop();
    setCardConnected(false);
  }
  await refreshCustomapiStatus();
  // Another source was chosen meanwhile.
  if (chosenCard()?.id !== card.id) return;
  if (customapiState.stored.includes(card.id)) {
    await loadCustomapi(card);
    return;
  }
  startProblem = t("customapi.problem.missing");
  setStatus(startProblem);
}

/**
 * Ask the API for the editor.
 * @param id the card
 * @param connection the typed address and login, null for the stored ones of the card
 * @param patterns the expressions to try on it
 * @returns the answer, or the text of a failed call
 */
async function loadSample(
  id: string,
  connection: string | null,
  patterns: readonly string[],
): Promise<SampleAnswer | string> {
  try {
    return SampleAnswerSchema.parse(await customapi.sample(id, connection, [...patterns]));
  } catch (error) {
    return ipcErrorMessage(error);
  }
}

/**
 * Change one card in the main process, which saves it together with its address.
 * @param change what to change
 * @returns why it could not be changed, null when it is done
 */
async function changeCard(change: OwnCardChange): Promise<string | null> {
  let outcome: OwnCardOutcome;
  try {
    outcome = OwnCardOutcomeSchema.parse(await customapi.change(change));
  } catch (error) {
    return ipcErrorMessage(error);
  }
  if (!outcome.ok) {
    const { error, message } = outcome;
    if (error === "address") return message;
    return t(error === "writeFailed" ? "settings.saveFailed" : OWN_CARD_PROBLEM_TEXTS[error]);
  }
  tookOwnCards(outcome.settings);
  customapiState.cards = outcome.settings.customapiCards;
  switcherState.order = outcome.settings.switcherOrder;
  listOwnCards();
  showSwitcherSettings();
  return null;
}

/**
 * Save what the editor hands over, and show the card.
 * @param id the card, one that is not in the list yet is added
 * @param setup what it shows
 * @param connection the typed address and login, null to keep the stored ones
 * @returns whether it is saved, and why it is not or why the card did not start
 */
async function saveCard(id: string, setup: CustomapiSetup, connection: string | null): Promise<SaveResult> {
  const isNew = customapiState.cards.every((card) => card.id !== id);
  const failure = await changeCard({ action: "save", id, isNew, setup, connection });
  if (failure !== null) return { saved: false, problem: failure };
  const card = chosenCard();
  if (card?.id === id) {
    // The name and the interval may be new.
    applyScreenModeUi();
    await refreshCustomapiStatus();
    return { saved: true, problem: await loadCustomapi(card) };
  }
  await showMode?.(ownMode(id));
  return { saved: true, problem: startProblem };
}

/**
 * Delete a card with its address, its login and its place in the rotation; the clock takes its place on the display.
 * @param id the card
 * @returns what went wrong, null when it is deleted
 */
async function removeCard(id: string): Promise<string | null> {
  const failure = await changeCard({ action: "remove", id });
  if (failure !== null) return failure;
  customapiState.stored = customapiState.stored.filter((stored) => stored !== id);
  customapiState.kept = customapiState.kept.filter((card) => card.id !== id);
  showKeptCards(customapiState.kept);
  offerNewCard();
  if (state.screenMode === ownMode(id)) await showMode?.("clock");
  return null;
}

/** Lists the cards that this version cannot read. */
const showKeptCards = mountKeptCards(ownCardsKept, removeCard, ownCardNewBtn);

/**
 * Open the editor.
 * @param card the card, undefined for a new one
 */
function openEditor(card: OwnCard | undefined): void {
  const { cards, kept, stored } = customapiState;
  const id = card?.id ?? newCardId([...cards, ...kept], stored);
  openCustomapiEditor({
    allowLoopback: true,
    ...editedCard(
      () => id,
      () => customapiState.cards,
      () => customapiState.stored,
    ),
    loadSample: (connection, patterns) => loadSample(id, connection, patterns),
    version: () => appInfo.getVersion(),
    save: (setup, connection) => saveCard(id, setup, connection),
    remove: () => removeCard(id),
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
 * Handle the form submit: start the card.
 * @param event the submit event (prevented by default)
 */
async function submitCustomapiForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  await autoLoadCustomapi();
}

/** Wire the buttons, the colour controls and the "card painted" signal of the template view. */
export function wireCustomapiControls(): void {
  customapiForm.addEventListener("submit", (event) => void submitCustomapiForm(event));
  customapiEditBtn.addEventListener("click", () => openEditor(chosenCard()));
  ownCardNewBtn.addEventListener("click", () => openEditor(undefined));
  customapiRoundSection.addEventListener("change", () => {
    changeRoundSection();
    const { hue, hue2, theme } = customapiColors.shown();
    void customapi.setStyle(hue, hue2, theme, shownRoundSection());
    saveSettings();
  });
  wireCardColors(customapiColors, {
    setStyle: (hue, hue2, theme) => customapi.setStyle(hue, hue2, theme, shownRoundSection()),
  });
  wireCardSignals("customapi", customapi);
}
