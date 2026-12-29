/**
 * "Report a problem" on the page: the report of the server goes to the clipboard, as in the Windows app, and a popover
 * offers to create the issue. Where a browser allows no copying, the report is saved as a text file instead.
 */

import { issueUrl, isIssueUrl } from "../../../src/shared/diagnostics/issueUrl";
import { t } from "../../../src/shared/i18n/translate";
import { copyText } from "../../../src/sourcekit/form/copyText";
import { saveTextFile } from "../../../src/sourcekit/form/saveFile";
import type { ProblemReport } from "../api";
import { handOverReport } from "../reportHandOver";
import { byId } from "./dom";

/** What the popover says happened. */
const OUTCOME_TEXTS = {
  copied: "report.copied",
  saved: "web.reportSaved",
  failed: "report.copyFailed",
} as const;

/**
 * Copy a text through a field of its own, which the old copy command needs.
 * @param text the text
 * @returns whether it worked
 */
async function copyOnPage(text: string): Promise<boolean> {
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.className = "sr-only";
  document.body.append(field);
  try {
    return await copyText(field);
  } finally {
    field.remove();
  }
}

/**
 * Wire the button.
 * @param read reads the report from the server; null when it could not be read
 */
export function mountReport(read: () => Promise<ProblemReport | null>): void {
  const button = byId("report-open");
  const panel = byId("report-panel");
  const status = byId("report-status");
  const paste = byId("report-paste");
  const attach = byId("report-attach");
  const link = byId("report-issue");

  const open = async (): Promise<void> => {
    const report = await read();
    const outcome =
      report === null
        ? "failed"
        : await handOverReport(report.text, {
            copy: copyOnPage,
            save: (text) => saveTextFile("glimmer-report.txt", text, "text/plain"),
          });
    const url = report?.issueUrl;
    link.setAttribute("href", isIssueUrl(url) ? url : issueUrl({ variant: "Docker" }));
    status.dataset["state"] = outcome === "failed" ? "failed" : "copied";
    paste.hidden = outcome !== "copied";
    attach.hidden = outcome !== "saved";
    // The copy field has taken the focus; the popover follows the button in the order of the page.
    button.focus();
    panel.showPopover();
    // Written once the popover shows, so that a screen reader announces it.
    status.textContent = t(OUTCOME_TEXTS[outcome]);
  };
  button.addEventListener("click", () => void open());
}
