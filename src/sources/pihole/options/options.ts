/**
 * Pi-hole content mode (renderer side): the address/password form, starting and stopping the
 * template view, and capturing its frames for the display.
 *
 * The password is only ever sent to the main process (encrypted storage) — it is never kept in
 * the renderer, localStorage or the logs. The address is a setting (localStorage) and is passed
 * to the main process on every start, which validates it again. The card itself is rendered by
 * the template view in the main process; this module captures its frames whenever the template
 * reports that it painted a new card (no polling).
 */

import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { pihole } from "./bridge";
import {
  piholeClearPasswordBtn,
  piholeForm,
  piholeLoadBtn,
  piholePasswordInput,
  piholeStatus,
  piholeUrlInput,
} from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { updatePiholeLoginHint } from "./loginHint";
import { saveSettings } from "../../../renderer/settings";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";
import { PIHOLE_PASSWORD_PATTERN, PiholeStatusSchema, normalizePiholeUrl } from "../model";
import type { PiholeStatus } from "../model";

/**
 * Show a line below the Pi-hole form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  piholeStatus.textContent = text;
}

/**
 * Query the password store and reflect it in the form (placeholder, "remove" button).
 * @returns the status, or null when it could not be read
 */
export async function refreshPiholeStatus(): Promise<PiholeStatus | null> {
  try {
    const status = PiholeStatusSchema.parse(await pihole.status());
    piholePasswordInput.placeholder = status.hasKey ? t("common.storedKeepEmpty") : t("common.password");
    piholeClearPasswordBtn.hidden = !status.hasKey;
    setSecretStored("pihole", status.hasKey);
    return status;
  } catch (error) {
    logger.warn(`Pi-hole status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Validate the address input.
 * @returns the Pi-hole origin (`http://host[:port]`), or null when unusable (with validity message set)
 */
export function parsePiholeUrl(): string | null {
  piholeUrlInput.setCustomValidity("");
  const origin = normalizePiholeUrl(piholeUrlInput.value);
  if (origin === null) {
    piholeUrlInput.setCustomValidity(t("pihole.urlInvalid"));
    return null;
  }
  return origin;
}

/**
 * Open the template view and start polling the Pi-hole. The first card arrives later; its
 * "painted" signal triggers the capture.
 * @param origin the validated Pi-hole origin
 */
export async function loadPihole(origin: string): Promise<void> {
  await startTemplateCard({
    mode: "pihole",
    label: "Pi-hole",
    bridge: pihole,
    loadButton: piholeLoadBtn,
    setStatus,
    start: () => pihole.start(origin),
  });
}

/**
 * Start the card from the saved settings if a password and a usable address exist
 * (used when the mode is selected and after the display connected).
 */
export async function autoLoadPihole(): Promise<void> {
  const status = await refreshPiholeStatus();
  const origin = parsePiholeUrl();
  if (status?.hasKey && origin) await loadPihole(origin);
  else piholeUrlInput.setCustomValidity("");
}

/**
 * Handle the form submit: store a newly entered password, then start the card.
 * @param event the submit event (prevented by default)
 */
async function submitPiholeForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const origin = parsePiholeUrl();
  if (!origin) {
    piholeUrlInput.reportValidity();
    piholeUrlInput.focus();
    return;
  }
  // The address is kept as soon as it is submitted: the card start saves the settings only when it
  // succeeds, but the password is stored right away, so a failed start must not leave a password
  // without its address.
  saveSettings();
  // Not trimmed: a password may begin or end with a space.
  const password = piholePasswordInput.value;
  piholePasswordInput.setCustomValidity("");
  if (password) {
    if (!PIHOLE_PASSWORD_PATTERN.test(password)) {
      piholePasswordInput.setCustomValidity(t("pihole.passwordInvalid"));
      piholePasswordInput.reportValidity();
      piholePasswordInput.focus();
      return;
    }
    try {
      await pihole.saveSecret(password);
      piholePasswordInput.value = "";
    } catch (error) {
      setStatus(ipcErrorMessage(error));
      return;
    }
  }
  const status = await refreshPiholeStatus();
  if (!status?.hasKey) {
    setStatus(t("pihole.passwordMissing"));
    piholePasswordInput.focus();
    return;
  }
  await loadPihole(origin);
}

/** Delete the stored password and stop the card. */
async function removePassword(): Promise<void> {
  await removeStoredSecret({
    clear: () => pihole.clearSecret(),
    setStatus,
    message: t("pihole.passwordDeleted"),
    refresh: refreshPiholeStatus,
  });
}

/** Wire the Pi-hole form and the "card painted" signal of the template view. */
export function wirePiholeControls(): void {
  piholeForm.addEventListener("submit", (event) => void submitPiholeForm(event));
  piholeUrlInput.addEventListener("input", () => {
    piholeUrlInput.setCustomValidity("");
    updatePiholeLoginHint();
  });
  piholePasswordInput.addEventListener("input", () => piholePasswordInput.setCustomValidity(""));
  piholeClearPasswordBtn.addEventListener("click", () => void removePassword());
  wireCardSignals("pihole", pihole);
}
