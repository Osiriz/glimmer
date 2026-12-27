/**
 * OpenRouter content mode (renderer side): the key/budget form, starting and stopping the template
 * view, and capturing its frames for the display.
 *
 * The management key is only ever sent to the main process (encrypted storage) — it is never kept
 * in the renderer, localStorage or the logs. The monthly budget is a setting (localStorage) and is
 * handed to the main process on every start, which validates it again. The card itself is rendered
 * by the template view in the main process; this module captures its frames whenever the template
 * reports that it painted a new card (no polling).
 */

import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { openrouter } from "./bridge";
import {
  openrouterBudgetInput,
  openrouterClearKeyBtn,
  openrouterForm,
  openrouterKeyInput,
  openrouterLoadBtn,
  openrouterStatus,
} from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { saveSettings } from "../../../renderer/settings";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";
import { OPENROUTER_KEY_PATTERN, OpenrouterStatusSchema, parseBudget } from "../model";
import type { OpenrouterStatus } from "../model";

/**
 * Show a line below the OpenRouter form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  openrouterStatus.textContent = text;
}

/**
 * Query the key store and reflect it in the form (placeholder, "remove" button, tray menu).
 * @returns the status, or null when it could not be read
 */
export async function refreshOpenrouterStatus(): Promise<OpenrouterStatus | null> {
  try {
    const status = OpenrouterStatusSchema.parse(await openrouter.status());
    openrouterKeyInput.placeholder = status.hasKey ? t("common.storedKeepEmpty") : t("common.managementKey");
    openrouterClearKeyBtn.hidden = !status.hasKey;
    setSecretStored("openrouter", status.hasKey);
    return status;
  } catch (error) {
    logger.warn(`OpenRouter status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Read the budget field.
 * @returns the budget in US dollars (null: none), or undefined when the text is not an amount (with validity message set)
 */
export function readBudget(): number | null | undefined {
  openrouterBudgetInput.setCustomValidity("");
  const budget = parseBudget(openrouterBudgetInput.value);
  if (!budget.ok) {
    openrouterBudgetInput.setCustomValidity(t("openrouter.budgetInvalid"));
    return undefined;
  }
  return budget.value;
}

/**
 * Open the template view and start polling OpenRouter. The first card arrives later; its
 * "painted" signal triggers the capture.
 * @param budget the monthly budget in US dollars, null for none
 */
export async function loadOpenrouter(budget: number | null): Promise<void> {
  await startTemplateCard({
    mode: "openrouter",
    label: "OpenRouter",
    bridge: openrouter,
    loadButton: openrouterLoadBtn,
    setStatus,
    start: () => openrouter.start(budget),
  });
}

/**
 * Start the card from the saved settings if a key is stored (used when the mode is selected and
 * after the display connected). A budget that is not an amount does not stop it: the card then
 * shows no budget until the field is corrected.
 */
export async function autoLoadOpenrouter(): Promise<void> {
  const status = await refreshOpenrouterStatus();
  const budget = readBudget();
  openrouterBudgetInput.setCustomValidity("");
  if (status?.hasKey) await loadOpenrouter(budget ?? null);
}

/**
 * Handle the form submit: store a newly entered key, then start the card.
 * @param event the submit event (prevented by default)
 */
async function submitOpenrouterForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const budget = readBudget();
  if (budget === undefined) {
    openrouterBudgetInput.reportValidity();
    openrouterBudgetInput.focus();
    return;
  }
  // The budget is kept as soon as it is submitted: the card start saves the settings only when it
  // succeeds, but the key is stored right away.
  saveSettings();
  const key = openrouterKeyInput.value.trim();
  openrouterKeyInput.setCustomValidity("");
  if (key) {
    if (!OPENROUTER_KEY_PATTERN.test(key)) {
      openrouterKeyInput.setCustomValidity(t("openrouter.keyInvalid"));
      openrouterKeyInput.reportValidity();
      openrouterKeyInput.focus();
      return;
    }
    try {
      await openrouter.saveSecret(key);
      openrouterKeyInput.value = "";
    } catch (error) {
      setStatus(ipcErrorMessage(error));
      return;
    }
  }
  const status = await refreshOpenrouterStatus();
  if (!status?.hasKey) {
    setStatus(t("openrouter.keyMissing"));
    openrouterKeyInput.focus();
    return;
  }
  await loadOpenrouter(budget);
}

/** Delete the stored key and stop the card. */
async function removeKey(): Promise<void> {
  await removeStoredSecret({
    source: "openrouter",
    clear: () => openrouter.clearSecret(),
    setStatus,
    message: t("common.keyDeleted"),
    refresh: refreshOpenrouterStatus,
  });
}

/** Wire the OpenRouter form and the "card painted" signal of the template view. */
export function wireOpenrouterControls(): void {
  openrouterForm.addEventListener("submit", (event) => void submitOpenrouterForm(event));
  openrouterBudgetInput.addEventListener("input", () => openrouterBudgetInput.setCustomValidity(""));
  openrouterKeyInput.addEventListener("input", () => openrouterKeyInput.setCustomValidity(""));
  openrouterClearKeyBtn.addEventListener("click", () => void removeKey());
  wireCardSignals("openrouter", openrouter);
}
