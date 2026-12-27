/**
 * "Report a problem" on the page: the report of the server goes to the clipboard, as in the Windows app. Browsers allow
 * that only on a safe origin (https or localhost); on a plain http address the report is saved as a text file instead.
 */

import { t } from "../../../src/shared/i18n/translate";
import { el } from "../../../src/sourcekit/form/dom";
import { byId } from "./dom";

/** How long the note next to the button stays visible. */
const REPORT_STATUS_MS = 4000;

/**
 * Save a text as a file of the browser's downloads.
 * @param text the content
 */
function saveAsFile(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  el("a", { attrs: { href: url, download: "glimmer-report.txt" } }).click();
  // The download has to start before its address ends.
  setTimeout(() => URL.revokeObjectURL(url), REPORT_STATUS_MS);
}

/**
 * Wire the button.
 * @param read reads the report from the server; null when it could not be read
 */
export function mountReport(read: () => Promise<string | null>): void {
  const status = byId("report-status");
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Make the report.
   * @returns the note that says what happened, and whether it failed
   */
  const report = async (): Promise<{ readonly text: string; readonly failed: boolean }> => {
    const text = await read();
    if (text === null) return { text: t("report.copyFailed"), failed: true };
    try {
      // Without a safe origin there is no clipboard at all, which the types do not say: that ends in the file as well.
      await navigator.clipboard.writeText(text);
      return { text: t("report.copied"), failed: false };
    } catch {
      saveAsFile(text);
      return { text: t("web.reportSaved"), failed: false };
    }
  };

  byId("report-open").addEventListener("click", () => {
    void report().then(({ text, failed }) => {
      clearTimeout(hideTimer);
      status.dataset["state"] = failed ? "failed" : "copied";
      status.textContent = text;
      status.hidden = false;
      hideTimer = setTimeout(() => {
        status.hidden = true;
        status.textContent = "";
      }, REPORT_STATUS_MS);
    });
  });
}
