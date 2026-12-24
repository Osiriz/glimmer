/**
 * The update check on the page (D84), as in the Windows app: a button in the top bar and one in the settings dialog
 * that appear with a newer version, and in the dialog the on/off box and "Check now". The server asks GitHub; the
 * buttons open the release page in this browser.
 */

import { releasePageUrl } from "../../../src/shared/app/update";
import type { UpdateCheckResult } from "../../../src/shared/app/update";
import { t } from "../../../src/shared/i18n/translate";
import type { PageState } from "../state";
import { byId } from "./dom";

/** What the update check needs from the page. */
export interface UpdateCheckViewOptions {
  /** Save the on/off choice on the server. */
  readonly setAutomatic: (automatic: boolean) => void;
  /** Let the server look for a newer version. */
  readonly check: () => Promise<UpdateCheckResult>;
  /** Read the state again. */
  readonly refresh: () => Promise<void>;
}

/** The update check of the page. */
export interface UpdateCheckView {
  /**
   * Show the saved choice and a newer version.
   * @param state the state of the page
   */
  readonly show: (state: PageState) => void;
}

/**
 * Wire the update check of the shell.
 * @param options the page's callbacks
 * @returns the view
 */
export function mountUpdateCheck(options: UpdateCheckViewOptions): UpdateCheckView {
  const automatic = byId<HTMLInputElement>("update-automatic");
  const checkNow = byId<HTMLButtonElement>("update-check");
  const status = byId("update-check-status");
  const openButtons = [byId("update-open"), byId("update-open-dialog")];
  let available: string | null = null;

  automatic.addEventListener("change", () => options.setAutomatic(automatic.checked));
  for (const button of openButtons) {
    button.addEventListener("click", () => {
      if (available !== null) window.open(releasePageUrl(available), "_blank", "noopener,noreferrer");
    });
  }
  checkNow.addEventListener("click", () => {
    void (async () => {
      checkNow.disabled = true;
      status.textContent = t("update.checking");
      const result = await options.check();
      await options.refresh();
      // A newer version is said by its button.
      status.textContent = result === "available" ? "" : t(`update.${result}`);
      checkNow.disabled = false;
    })();
  });

  return {
    show: ({ updates }) => {
      automatic.checked = updates.automatic;
      available = updates.available;
      for (const button of openButtons) {
        button.hidden = available === null;
        if (available !== null) button.textContent = t("update.available", { version: available });
      }
    },
  };
}
