/**
 * Unraid content mode (renderer side): the server URL/API-key form, starting
 * and stopping the template view, and capturing its frames for the display.
 *
 * The API key is only ever sent to the main process (encrypted storage) — it is
 * never kept in the renderer, localStorage or the logs. The server URL is a
 * setting (localStorage) and is passed to the main process on every start, which
 * validates it again. The card itself is rendered by the template view in the
 * main process; this module captures its frames whenever the template reports
 * that it painted a new card (no polling).
 */

import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { unraid } from "./bridge";
import {
  unraidClearKeyBtn,
  unraidForm,
  unraidKeyInput,
  unraidLoadBtn,
  unraidStatus,
  unraidUrlInput,
} from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { updateUnraidLoginHint } from "./loginHint";
import { saveSettings } from "../../../renderer/settings";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";
import { UNRAID_KEY_PATTERN, UnraidStatusSchema } from "../model";
import { normalizeServerUrl } from "../../../sourcekit/serverUrl";
import type { UnraidStatus } from "../model";

/**
 * Show a line below the Unraid form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  unraidStatus.textContent = text;
}

/**
 * Query the key store and reflect it in the form (placeholder, "remove" button).
 * @returns the status, or null when it could not be read
 */
export async function refreshUnraidStatus(): Promise<UnraidStatus | null> {
  try {
    const status = UnraidStatusSchema.parse(await unraid.status());
    unraidKeyInput.placeholder = status.hasKey ? t("common.storedKeepEmpty") : t("common.apiKey");
    unraidClearKeyBtn.hidden = !status.hasKey;
    setSecretStored("unraid", status.hasKey);
    return status;
  } catch (error) {
    logger.warn(`Unraid status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Validate the server URL input.
 * @returns the server origin (`http://host[:port]`), or null when unusable (with validity message set)
 */
export function parseUnraidUrl(): string | null {
  unraidUrlInput.setCustomValidity("");
  const origin = normalizeServerUrl(unraidUrlInput.value);
  if (origin === null) {
    unraidUrlInput.setCustomValidity(t("unraid.urlInvalid"));
    return null;
  }
  return origin;
}

/**
 * Open the template view and start polling the server. The first card arrives
 * later; its "painted" signal triggers the capture.
 * @param origin the validated server origin
 */
export async function loadUnraid(origin: string): Promise<void> {
  await startTemplateCard({
    mode: "unraid",
    label: "Unraid",
    bridge: unraid,
    loadButton: unraidLoadBtn,
    setStatus,
    start: () => unraid.start(origin),
  });
}

/**
 * Start the card from the saved settings if a key and a usable URL exist
 * (used when the mode is selected and after the display connected).
 */
export async function autoLoadUnraid(): Promise<void> {
  const status = await refreshUnraidStatus();
  const origin = parseUnraidUrl();
  if (status?.hasKey && origin) await loadUnraid(origin);
  else unraidUrlInput.setCustomValidity("");
}

/**
 * Handle the form submit: store a newly entered key, then start the card.
 * @param event the submit event (prevented by default)
 */
async function submitUnraidForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const origin = parseUnraidUrl();
  if (!origin) {
    unraidUrlInput.reportValidity();
    unraidUrlInput.focus();
    return;
  }
  // The address is kept as soon as it is submitted: the card start saves the settings only when it
  // succeeds, but the key is stored right away, so a failed start must not leave a key
  // without its address.
  saveSettings();
  const key = unraidKeyInput.value.trim();
  unraidKeyInput.setCustomValidity("");
  if (key) {
    if (!UNRAID_KEY_PATTERN.test(key)) {
      unraidKeyInput.setCustomValidity(t("unraid.keyInvalid"));
      unraidKeyInput.reportValidity();
      unraidKeyInput.focus();
      return;
    }
    try {
      await unraid.saveSecret(key);
      unraidKeyInput.value = "";
    } catch (error) {
      setStatus(ipcErrorMessage(error));
      return;
    }
  }
  const status = await refreshUnraidStatus();
  if (!status?.hasKey) {
    setStatus(t("unraid.keyMissing"));
    unraidKeyInput.focus();
    return;
  }
  await loadUnraid(origin);
}

/** Delete the stored key and stop the card. */
async function removeKey(): Promise<void> {
  await removeStoredSecret({
    source: "unraid",
    clear: () => unraid.clearSecret(),
    setStatus,
    message: t("common.keyDeleted"),
    refresh: refreshUnraidStatus,
  });
}

/** Wire the Unraid form and the "card painted" signal of the template view. */
export function wireUnraidControls(): void {
  unraidForm.addEventListener("submit", (event) => void submitUnraidForm(event));
  unraidUrlInput.addEventListener("input", () => {
    unraidUrlInput.setCustomValidity("");
    updateUnraidLoginHint();
  });
  unraidKeyInput.addEventListener("input", () => unraidKeyInput.setCustomValidity(""));
  unraidClearKeyBtn.addEventListener("click", () => void removeKey());
  wireCardSignals("unraid", unraid);
}
