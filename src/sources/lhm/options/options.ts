/**
 * LibreHardwareMonitor content mode (renderer side): the host/port/login form,
 * the colour slider and theme, starting and stopping the template view, and
 * capturing its frames for the display.
 *
 * The optional login is only ever sent to the main process (encrypted storage) —
 * it is never kept in the renderer, localStorage or the logs. Host, port and
 * colours are settings (localStorage) and are passed to the main process on every
 * start, which validates them again. The card itself is rendered by the template
 * view in the main process; this module captures its frames whenever the
 * template reports that it painted a new card (no polling).
 *
 * The card starts even when LibreHardwareMonitor is not running yet: the main
 * process then shows a waiting card and keeps trying.
 */

import { wireLhmCards } from "./cards";
import { t } from "../../../shared/i18n/translate";
import { onAppStyleChange, readAppStyle } from "../../../renderer/appThemeForm";
import { logger } from "../../../renderer/elements";
import { lhm } from "./bridge";
import {
  lhmAppColorsCheckbox,
  lhmClearLoginBtn,
  lhmForm,
  lhmHistoryCheckbox,
  lhmHostInput,
  lhmHue2Range,
  lhmHueRange,
  lhmLoadBtn,
  lhmPasswordInput,
  lhmPortInput,
  lhmStatus,
  lhmThemeSelect,
  lhmUserInput,
} from "./elements";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import {
  lhmOrigin,
  readLhmFollowsApp,
  readLhmPort,
  readLhmStyle,
  syncLhmColors,
  updateLhmLoginHint,
  updateLhmSwatch,
} from "./form";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { LhmPasswordSchema, LhmStatusSchema, LhmUserSchema } from "../model";
import type { LhmStatus } from "../model";
import { lhmState } from "./state";

/** Host and port of a usable endpoint. */
export interface LhmEndpoint {
  readonly host: string;
  readonly port: number;
}

/**
 * Show a line below the form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  lhmStatus.textContent = text;
}

/**
 * Query the login store and reflect it in the form (placeholders, "remove" button).
 * @returns the status, or null when it could not be read
 */
export async function refreshLhmStatus(): Promise<LhmStatus | null> {
  try {
    const status = LhmStatusSchema.parse(await lhm.status());
    lhmUserInput.placeholder = status.hasKey ? t("common.stored") : t("lhm.userPlaceholder");
    lhmPasswordInput.placeholder = status.hasKey ? t("common.stored") : t("common.password");
    lhmClearLoginBtn.hidden = !status.hasKey;
    return status;
  } catch (error) {
    logger.warn(`LibreHardwareMonitor status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Validate the host and port inputs.
 * @returns the endpoint, or null when unusable (with validity messages set)
 */
export function parseLhmEndpoint(): LhmEndpoint | null {
  lhmHostInput.setCustomValidity("");
  lhmPortInput.setCustomValidity("");
  if (lhmOrigin() !== null) return { host: lhmHostInput.value.trim(), port: readLhmPort() };
  const portText = lhmPortInput.value.trim();
  if (portText === "" || readLhmPort() !== Number(portText)) {
    lhmPortInput.setCustomValidity(t("lhm.portInvalid"));
  } else {
    lhmHostInput.setCustomValidity(t("lhm.hostInvalid"));
  }
  return null;
}

/**
 * Open the template view and start polling the server. The first card arrives
 * later; its "painted" signal triggers the capture.
 * @param endpoint the validated host and port
 */
export async function loadLhm(endpoint: LhmEndpoint): Promise<void> {
  await startTemplateCard({
    mode: "lhm",
    label: "LibreHardwareMonitor",
    bridge: lhm,
    loadButton: lhmLoadBtn,
    setStatus,
    start: () => {
      const style = readLhmStyle();
      return lhm.start(
        endpoint.host,
        endpoint.port,
        style.hue,
        style.hue2,
        style.theme,
        lhmState.layout,
        lhmState.history,
      );
    },
    onStarted: () => {
      // From now on the source is offered in the tray menu and the switcher and starts by itself.
      lhmState.configured = true;
    },
  });
}

/**
 * Start the card from the saved settings once it was loaded before
 * (used when the mode is selected and after the display connected).
 */
export async function autoLoadLhm(): Promise<void> {
  await refreshLhmStatus();
  if (!lhmState.configured) return;
  const endpoint = parseLhmEndpoint();
  if (endpoint) await loadLhm(endpoint);
  else {
    lhmHostInput.setCustomValidity("");
    lhmPortInput.setCustomValidity("");
  }
}

/**
 * Store a newly entered login.
 * @returns false when the input is invalid or saving failed (the reason is shown)
 */
async function saveEnteredLogin(): Promise<boolean> {
  const user = lhmUserInput.value.trim();
  const password = lhmPasswordInput.value;
  lhmUserInput.setCustomValidity("");
  lhmPasswordInput.setCustomValidity("");
  if (user === "" && password === "") return true;
  if (!LhmUserSchema.safeParse(user).success) {
    lhmUserInput.setCustomValidity(t("lhm.userInvalid"));
    lhmUserInput.reportValidity();
    lhmUserInput.focus();
    return false;
  }
  if (!LhmPasswordSchema.safeParse(password).success) {
    lhmPasswordInput.setCustomValidity(t("lhm.passwordMissing"));
    lhmPasswordInput.reportValidity();
    lhmPasswordInput.focus();
    return false;
  }
  try {
    await lhm.saveSecret(user, password);
  } catch (error) {
    setStatus(ipcErrorMessage(error));
    return false;
  }
  lhmUserInput.value = "";
  lhmPasswordInput.value = "";
  return true;
}

/**
 * Handle the form submit: store a newly entered login, then start the card.
 * @param event the submit event (prevented by default)
 */
async function submitLhmForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const endpoint = parseLhmEndpoint();
  if (!endpoint) {
    lhmHostInput.reportValidity();
    lhmPortInput.reportValidity();
    return;
  }
  if (!(await saveEnteredLogin())) return;
  await refreshLhmStatus();
  await loadLhm(endpoint);
}

/** Delete the stored login; a running card is restarted without it. */
async function removeLogin(): Promise<void> {
  try {
    await lhm.clearSecret();
    setStatus(t("common.loginDeleted"));
  } catch (error) {
    setStatus(ipcErrorMessage(error));
  }
  await refreshLhmStatus();
  // A card that stopped at a rejected login runs again.
  const endpoint = state.screenMode === "lhm" && state.websiteLoaded ? parseLhmEndpoint() : null;
  if (endpoint) await loadLhm(endpoint);
}

/** Send the picked colours to the card (no new request). */
function sendStyle(): void {
  const style = readLhmStyle();
  lhm.setStyle(style.hue, style.hue2, style.theme);
}

/** Send the picked colours to the card (no new request) and save them. */
function applyStyle(): void {
  sendStyle();
  saveSettings();
}

/** Wire the form, the colour controls and the "card painted" signal of the template view. */
export function wireLhmControls(): void {
  wireLhmCards();
  lhmForm.addEventListener("submit", (event) => void submitLhmForm(event));
  lhmHostInput.addEventListener("input", () => {
    lhmHostInput.setCustomValidity("");
    updateLhmLoginHint();
  });
  lhmPortInput.addEventListener("input", () => lhmPortInput.setCustomValidity(""));
  lhmUserInput.addEventListener("input", () => lhmUserInput.setCustomValidity(""));
  lhmPasswordInput.addEventListener("input", () => lhmPasswordInput.setCustomValidity(""));
  lhmClearLoginBtn.addEventListener("click", () => void removeLogin());
  // Dragging only previews the colour; the card is recoloured on release (every repaint
  // of the whole screen costs about two seconds on the serial link).
  lhmHueRange.addEventListener("input", updateLhmSwatch);
  lhmHueRange.addEventListener("change", applyStyle);
  lhmHue2Range.addEventListener("input", updateLhmSwatch);
  lhmHue2Range.addEventListener("change", applyStyle);
  lhmThemeSelect.addEventListener("change", () => {
    updateLhmSwatch();
    applyStyle();
  });
  // The box shows the colours of the app (locked) or brings the picked ones back; the card follows.
  lhmAppColorsCheckbox.addEventListener("change", () => {
    syncLhmColors(readAppStyle());
    applyStyle();
  });
  // The switch turns the history graphs on or off at once (no new request); off also drops the recorded points.
  lhmHistoryCheckbox.addEventListener("change", () => {
    lhmState.history = lhmHistoryCheckbox.checked;
    lhm.setHistory(lhmState.history);
    saveSettings();
  });
  // The colours of the app changed (a slider, Windows, the default colours): follow them while the box is ticked.
  // A step of the colour cycle only recolours the card, nothing is saved at its pace (D73).
  onAppStyleChange((appStyle, cycleStep) => {
    if (!readLhmFollowsApp()) return;
    syncLhmColors(appStyle);
    if (cycleStep) sendStyle();
    else applyStyle();
  });
  wireCardSignals("lhm", lhm);
}
