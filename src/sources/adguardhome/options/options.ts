/**
 * AdGuard Home content mode (renderer side): the address/login form, starting and stopping the
 * template view, and capturing its frames for the display.
 *
 * The optional login is only ever sent to the main process (encrypted storage) — it is never kept
 * in the renderer, localStorage or the logs. The address is a setting (localStorage) and is passed
 * to the main process on every start, which validates it again. The card itself is rendered by the
 * template view in the main process; this module captures its frames whenever the template reports
 * that it painted a new card (no polling).
 */

import { isViewOpen } from "../../../renderer/activeView";
import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { adguardhome } from "./bridge";
import {
  adguardhomeClearLoginBtn,
  adguardhomeForm,
  adguardhomeLoadBtn,
  adguardhomePasswordInput,
  adguardhomeStatus,
  adguardhomeUrlInput,
  adguardhomeUserInput,
} from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { updateAdguardhomeLoginHint } from "./loginHint";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import { saveEnteredLogin } from "../../../sourcekit/options/basicLogin";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { AdguardhomeStatusSchema, normalizeAdguardhomeUrl } from "../model";
import type { AdguardhomeStatus } from "../model";

/**
 * Show a line below the AdGuard Home form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  adguardhomeStatus.textContent = text;
}

/**
 * Query the login store and reflect it in the form (placeholders, "remove" button).
 * @returns the status, or null when it could not be read
 */
export async function refreshAdguardhomeStatus(): Promise<AdguardhomeStatus | null> {
  try {
    const status = AdguardhomeStatusSchema.parse(await adguardhome.status());
    adguardhomeUserInput.placeholder = status.hasKey ? t("common.stored") : t("adguardhome.userPlaceholder");
    adguardhomePasswordInput.placeholder = status.hasKey ? t("common.stored") : t("common.password");
    adguardhomeClearLoginBtn.hidden = !status.hasKey;
    return status;
  } catch (error) {
    logger.warn(`AdGuard Home status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Validate the address input.
 * @returns the AdGuard Home origin (`http://host[:port]`), or null when unusable (with validity message set)
 */
export function parseAdguardhomeUrl(): string | null {
  const origin = normalizeAdguardhomeUrl(adguardhomeUrlInput.value);
  adguardhomeUrlInput.setCustomValidity(origin === null ? t("adguardhome.urlInvalid") : "");
  return origin;
}

/**
 * Open the template view and start polling the AdGuard Home. The first card arrives later; its
 * "painted" signal triggers the capture.
 * @param origin the validated AdGuard Home origin
 */
export async function loadAdguardhome(origin: string): Promise<void> {
  await startTemplateCard({
    mode: "adguardhome",
    label: "AdGuard Home",
    bridge: adguardhome,
    loadButton: adguardhomeLoadBtn,
    setStatus,
    start: () => adguardhome.start(origin),
  });
}

/**
 * Start the card from the saved settings if there is a usable address; the login is optional
 * (used when the mode is selected and after the display connected).
 */
export async function autoLoadAdguardhome(): Promise<void> {
  await refreshAdguardhomeStatus();
  const origin = parseAdguardhomeUrl();
  if (origin) await loadAdguardhome(origin);
  else adguardhomeUrlInput.setCustomValidity("");
}

/**
 * Handle the form submit: store a newly entered login, then start the card.
 * @param event the submit event (prevented by default)
 */
async function submitAdguardhomeForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const origin = parseAdguardhomeUrl();
  if (!origin) {
    adguardhomeUrlInput.reportValidity();
    adguardhomeUrlInput.focus();
    return;
  }
  // The address is kept as soon as it is submitted: the card start saves the settings only when it
  // succeeds, but the login is stored right away, so a failed start must not leave a login
  // without its address.
  saveSettings();
  const saved = await saveEnteredLogin({
    user: adguardhomeUserInput,
    password: adguardhomePasswordInput,
    userInvalid: t("adguardhome.userInvalid"),
    passwordInvalid: t("adguardhome.passwordInvalid"),
    save: adguardhome.saveSecret,
    setStatus,
  });
  if (!saved) return;
  await refreshAdguardhomeStatus();
  await loadAdguardhome(origin);
}

/** Delete the stored login; a running card is restarted without it. */
async function removeLogin(): Promise<void> {
  try {
    await adguardhome.clearSecret();
    setStatus(t("common.loginDeleted"));
  } catch (error) {
    setStatus(ipcErrorMessage(error));
  }
  await refreshAdguardhomeStatus();
  // A card that stopped at a refused login runs again.
  if (state.screenMode === "adguardhome" && isViewOpen()) await autoLoadAdguardhome();
}

/** Wire the AdGuard Home form and the "card painted" signal of the template view. */
export function wireAdguardhomeControls(): void {
  adguardhomeForm.addEventListener("submit", (event) => void submitAdguardhomeForm(event));
  adguardhomeUrlInput.addEventListener("input", () => {
    adguardhomeUrlInput.setCustomValidity("");
    updateAdguardhomeLoginHint();
  });
  adguardhomeUserInput.addEventListener("input", () => adguardhomeUserInput.setCustomValidity(""));
  adguardhomePasswordInput.addEventListener("input", () => adguardhomePasswordInput.setCustomValidity(""));
  adguardhomeClearLoginBtn.addEventListener("click", () => void removeLogin());
  wireCardSignals("adguardhome", adguardhome);
}
