/**
 * "Report a problem" button: copies the problem report to the clipboard and opens a popover that says so and offers to
 * create the issue. The main process builds the address of the issue form.
 */

import type { ReportContext } from "../../shared/diagnostics/report";
import { t } from "../../shared/i18n/translate";
import { ScreenModeSchema } from "../../shared/settings";
import { connectionFacts } from "../connectionFacts";
import { seenDevices } from "../displayPorts";
import {
  appInfo,
  logger,
  reportBtn,
  reportIssueBtn,
  reportPanel,
  reportPaste,
  reportStatus,
  screenModeSelect,
} from "../elements";
import { ipcErrorMessage } from "../ipcErrors";

/** What the last report was made of; the issue form is filled from the same. */
let lastContext: ReportContext | undefined;

/**
 * Show what happened in the popover at the button. The `data-state` is `copied` or `failed`.
 * @param outcome whether the report is on the clipboard
 */
function showOutcome(outcome: "copied" | "failed"): void {
  reportStatus.dataset["state"] = outcome;
  reportPaste.hidden = outcome !== "copied";
  reportPanel.showPopover();
  // Written once the popover shows, so that a screen reader announces it.
  reportStatus.textContent = outcome === "copied" ? t("report.copied") : t("report.copyFailed");
}

/** Note the devices that are there now; the report is made without them when they cannot be listed. */
async function lookAround(): Promise<void> {
  try {
    connectionFacts.seen(await seenDevices());
  } catch (error) {
    logger.debug(`The devices could not be listed for the problem report: ${error}`);
  }
}

/** Copy the report and show how it went. */
async function copy(): Promise<void> {
  if (!appInfo) return;
  const mode = ScreenModeSchema.safeParse(screenModeSelect.value);
  await lookAround();
  lastContext = { mode: mode.success ? mode.data : null, facts: connectionFacts.snapshot() };
  try {
    await appInfo.copyReport(lastContext);
    showOutcome("copied");
  } catch (error) {
    logger.warn(`The problem report could not be copied: ${ipcErrorMessage(error)}`);
    showOutcome("failed");
  }
}

/** Wire the button and the one in its popover. */
export function wireReportButton(): void {
  reportBtn.addEventListener("click", () => void copy());
  reportIssueBtn.addEventListener("click", () => {
    if (!appInfo || !lastContext) return;
    appInfo
      .openIssue(lastContext)
      .catch((error: unknown) => logger.warn(`Could not open the issue page: ${ipcErrorMessage(error)}`));
  });
}
