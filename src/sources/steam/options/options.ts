/**
 * Steam content mode (renderer side): the SteamID/API-key form, starting and
 * stopping the template view, and capturing its frames for the display.
 *
 * The API key is only ever sent to the main process (encrypted storage) — it is
 * never kept in the renderer, localStorage or the logs. The card itself is
 * rendered by the template view in the main process; this module captures its
 * frames whenever the template reports that it painted a new card (no polling).
 */

import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { steam } from "./bridge";
import {
  steamClearKeyBtn,
  steamForm,
  steamIdInput,
  steamKeyInput,
  steamLoadBtn,
  steamStatus,
} from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";
import { STEAM_ID_PATTERN, STEAM_KEY_PATTERN, SteamStatusSchema } from "../model";
import type { SteamStatus } from "../model";

/**
 * Show a line below the Steam form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  steamStatus.textContent = text;
}

/**
 * Query the key store and reflect it in the form (placeholder, "remove" button).
 * @returns the status, or null when it could not be read
 */
export async function refreshSteamStatus(): Promise<SteamStatus | null> {
  try {
    const status = SteamStatusSchema.parse(await steam.status());
    steamKeyInput.placeholder = status.hasKey ? t("common.storedKeepEmpty") : t("steam.keyPlaceholder");
    steamClearKeyBtn.hidden = !status.hasKey;
    setSecretStored("steam", status.hasKey);
    return status;
  } catch (error) {
    logger.warn(`Steam status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Validate the SteamID64 input.
 * @returns the SteamID64, or null when invalid (with validity message set)
 */
export function parseSteamId(): string | null {
  steamIdInput.setCustomValidity("");
  const value = steamIdInput.value.trim();
  if (!STEAM_ID_PATTERN.test(value)) {
    steamIdInput.setCustomValidity(t("steam.idInvalid"));
    return null;
  }
  return value;
}

/**
 * Open the template view and start polling for a SteamID64. The first card
 * arrives later; its "painted" signal triggers the capture.
 * @param steamId the validated SteamID64
 */
export async function loadSteamId(steamId: string): Promise<void> {
  await startTemplateCard({
    mode: "steam",
    label: "Steam",
    bridge: steam,
    loadButton: steamLoadBtn,
    setStatus,
    start: () => steam.start(steamId),
  });
}

/**
 * Start the card from the saved settings if a key and a valid SteamID exist
 * (used when the mode is selected and after the display connected).
 */
export async function autoLoadSteam(): Promise<void> {
  const status = await refreshSteamStatus();
  const steamId = parseSteamId();
  if (status?.hasKey && steamId) await loadSteamId(steamId);
  else steamIdInput.setCustomValidity("");
}

/**
 * Handle the form submit: store a newly entered key, then start the card.
 * @param event the submit event (prevented by default)
 */
async function submitSteamForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const steamId = parseSteamId();
  if (!steamId) {
    steamIdInput.reportValidity();
    steamIdInput.focus();
    return;
  }
  const key = steamKeyInput.value.trim();
  steamKeyInput.setCustomValidity("");
  if (key) {
    if (!STEAM_KEY_PATTERN.test(key)) {
      steamKeyInput.setCustomValidity(t("steam.keyInvalid"));
      steamKeyInput.reportValidity();
      steamKeyInput.focus();
      return;
    }
    try {
      await steam.saveSecret(key);
      steamKeyInput.value = "";
    } catch (error) {
      setStatus(ipcErrorMessage(error));
      return;
    }
  }
  const status = await refreshSteamStatus();
  if (!status?.hasKey) {
    setStatus(t("steam.keyMissing"));
    steamKeyInput.focus();
    return;
  }
  await loadSteamId(steamId);
}

/** Delete the stored key and stop the card. */
async function removeKey(): Promise<void> {
  await removeStoredSecret({
    source: "steam",
    clear: () => steam.clearSecret(),
    setStatus,
    message: t("common.keyDeleted"),
    refresh: refreshSteamStatus,
  });
}

/** Wire the Steam form and the "card painted" signal of the template view. */
export function wireSteamControls(): void {
  steamForm.addEventListener("submit", (event) => void submitSteamForm(event));
  steamIdInput.addEventListener("input", () => steamIdInput.setCustomValidity(""));
  steamKeyInput.addEventListener("input", () => steamKeyInput.setCustomValidity(""));
  steamClearKeyBtn.addEventListener("click", () => void removeKey());
  wireCardSignals("steam", steam);
}
