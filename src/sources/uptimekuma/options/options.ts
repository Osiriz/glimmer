/**
 * Uptime Kuma content mode (renderer side): the address of the status page, the colour controls, starting the template
 * view, and capturing its frames for the display.
 *
 * There is no secret. The address is a setting (localStorage) and is passed to the main process on every start, which
 * validates it again. The card itself is rendered by the template view in the main process; this module captures its
 * frames whenever the template reports that it painted a new card (no polling).
 */

import { t } from "../../../shared/i18n/translate";
import { wireCardColors } from "../../../sourcekit/options/cardColorsWiring";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";
import { parseStatusPageUrl } from "../model";
import { uptimekuma } from "./bridge";
import { uptimekumaForm, uptimekumaLoadBtn, uptimekumaStatus, uptimekumaUrlInput } from "./elements";
import { uptimekumaColors } from "./form";

/**
 * Validate the address input.
 * @returns the address as typed, or null when it is no address of a status page (with validity message set)
 */
export function parseUptimekumaUrl(): string | null {
  const url = uptimekumaUrlInput.value.trim();
  const usable = parseStatusPageUrl(url) !== null;
  uptimekumaUrlInput.setCustomValidity(usable ? "" : t("uptimekuma.urlInvalid"));
  return usable ? url : null;
}

/**
 * Open the template view and start polling the status page. The first card arrives later; its "painted" signal
 * triggers the capture.
 * @param url the validated address
 */
export async function loadUptimekuma(url: string): Promise<void> {
  await startTemplateCard({
    mode: "uptimekuma",
    label: "Uptime Kuma",
    bridge: uptimekuma,
    loadButton: uptimekumaLoadBtn,
    setStatus: (text) => {
      uptimekumaStatus.textContent = text;
    },
    start: () => {
      const { hue, hue2, theme } = uptimekumaColors.shown();
      return uptimekuma.start(url, hue, hue2, theme);
    },
  });
}

/** Start the card from the saved address, if it is usable (when the mode is selected and after the display connected). */
export async function autoLoadUptimekuma(): Promise<void> {
  const url = parseUptimekumaUrl();
  if (url !== null) await loadUptimekuma(url);
  else uptimekumaUrlInput.setCustomValidity("");
}

/**
 * Handle the form submit: start the card, or say what is wrong with the address.
 * @param event the submit event (prevented by default)
 */
async function submitUptimekumaForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const url = parseUptimekumaUrl();
  if (url === null) {
    uptimekumaUrlInput.reportValidity();
    uptimekumaUrlInput.focus();
    return;
  }
  await loadUptimekuma(url);
}

/** Wire the form, the colour controls and the "card painted" signal of the template view. */
export function wireUptimekumaControls(): void {
  uptimekumaForm.addEventListener("submit", (event) => void submitUptimekumaForm(event));
  uptimekumaUrlInput.addEventListener("input", () => uptimekumaUrlInput.setCustomValidity(""));
  wireCardColors(uptimekumaColors, uptimekuma);
  wireCardSignals("uptimekuma", uptimekuma);
}
