/** "Report a problem" button: copies the problem report to the clipboard and tells the person that it worked. */

import { ConnectionFacts } from "../../shared/diagnostics/connectionFacts";
import { t } from "../../shared/i18n/translate";
import { ScreenModeSchema } from "../../shared/settings";
import { appInfo, logger, reportBtn, reportStatus, screenModeSelect } from "../elements";
import { ipcErrorMessage } from "../ipcErrors";
import { state } from "../state";

/** How long the note next to the button stays visible. */
export const REPORT_STATUS_MS = 4000;

let hideTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Show what happened next to the button for a few seconds. The `data-state` is `copied` or `failed`.
 * @param outcome whether the report is on the clipboard
 */
function showOutcome(outcome: "copied" | "failed"): void {
  clearTimeout(hideTimer);
  reportStatus.dataset["state"] = outcome;
  reportStatus.textContent = outcome === "copied" ? t("report.copied") : t("report.copyFailed");
  reportStatus.hidden = false;
  hideTimer = setTimeout(() => {
    reportStatus.hidden = true;
    reportStatus.textContent = "";
  }, REPORT_STATUS_MS);
}

/**
 * What the report says about the connection; only whether there is one is known here so far.
 * @returns the facts without a display
 */
function factsNow(): ReturnType<ConnectionFacts["snapshot"]> {
  const facts = new ConnectionFacts(Date.now).snapshot();
  return state.lcd === null ? facts : { ...facts, connection: { ...facts.connection, state: "connected" } };
}

/** Wire the button. */
export function wireReportButton(): void {
  reportBtn.addEventListener("click", async () => {
    if (!appInfo) return;
    const mode = ScreenModeSchema.safeParse(screenModeSelect.value);
    try {
      await appInfo.copyReport({ mode: mode.success ? mode.data : null, facts: factsNow() });
      showOutcome("copied");
    } catch (error) {
      logger.warn(`The problem report could not be copied: ${ipcErrorMessage(error)}`);
      showOutcome("failed");
    }
  });
}
