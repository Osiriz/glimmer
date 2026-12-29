/** "Report a problem" button: copies the problem report to the clipboard and tells the person that it worked. */

import { t } from "../../shared/i18n/translate";
import { ScreenModeSchema } from "../../shared/settings";
import { connectionFacts } from "../connectionFacts";
import { seenDevices } from "../displayPorts";
import { appInfo, logger, reportBtn, reportStatus, screenModeSelect } from "../elements";
import { ipcErrorMessage } from "../ipcErrors";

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

/** Note the devices that are there now; the report is made without them when they cannot be listed. */
async function lookAround(): Promise<void> {
  try {
    connectionFacts.seen(await seenDevices());
  } catch (error) {
    logger.debug(`The devices could not be listed for the problem report: ${error}`);
  }
}

/** Wire the button. */
export function wireReportButton(): void {
  reportBtn.addEventListener("click", async () => {
    if (!appInfo) return;
    const mode = ScreenModeSchema.safeParse(screenModeSelect.value);
    try {
      await lookAround();
      await appInfo.copyReport({ mode: mode.success ? mode.data : null, facts: connectionFacts.snapshot() });
      showOutcome("copied");
    } catch (error) {
      logger.warn(`The problem report could not be copied: ${ipcErrorMessage(error)}`);
      showOutcome("failed");
    }
  });
}
