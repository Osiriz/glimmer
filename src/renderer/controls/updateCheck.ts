/**
 * The update check in the window (D84): a button in the top bar and one in the settings dialog that appear with
 * a newer version, and in the dialog the on/off box and "Check now". The main process asks GitHub and opens the release page.
 */

import { t } from "../../shared/i18n/translate";
import { UpdateCheckResultSchema, UpdateStatusSchema } from "../../shared/app/update";
import type { UpdateCheckResult } from "../../shared/app/update";
import {
  logger,
  updateCheckbox,
  updateCheckBtn,
  updateCheckStatus,
  updateOpenBtn,
  updateOpenDialogBtn,
  updates,
} from "../elements";
import { ipcErrorMessage } from "../ipcErrors";
import { showSettingsProblem } from "./settingsStatus";

/** Show the saved choice in the box and the buttons of a newer version. */
async function showStatus(): Promise<void> {
  try {
    const { automatic, available } = UpdateStatusSchema.parse(await updates.status());
    updateCheckbox.checked = automatic;
    for (const button of [updateOpenBtn, updateOpenDialogBtn]) {
      button.hidden = available === null;
      if (available !== null) button.textContent = t("update.available", { version: available });
    }
  } catch (error) {
    logger.warn(`The state of the update check could not be read: ${ipcErrorMessage(error)}`);
  }
}

/**
 * Check now.
 * @returns how it ended
 */
async function checkNow(): Promise<UpdateCheckResult> {
  try {
    return UpdateCheckResultSchema.parse(await updates.check());
  } catch (error) {
    logger.warn(`The update check failed: ${ipcErrorMessage(error)}`);
    return "failed";
  }
}

/** Show what is known and wire the box and the buttons. */
export function wireUpdateCheck(): void {
  void showStatus();
  updates.onAvailable(() => void showStatus());

  for (const button of [updateOpenBtn, updateOpenDialogBtn]) {
    button.addEventListener("click", () => {
      updates
        .openRelease()
        .catch((error: unknown) =>
          logger.error(`The release page could not be opened: ${ipcErrorMessage(error)}`),
        );
    });
  }

  updateCheckbox.addEventListener("change", () => {
    void (async () => {
      try {
        await updates.setAutomatic(updateCheckbox.checked);
        showSettingsProblem(null);
      } catch (error) {
        logger.error(`The choice of the update check could not be saved: ${ipcErrorMessage(error)}`);
        showSettingsProblem("saveFailed");
      }
      // Whatever happened, the box shows what is really saved.
      await showStatus();
    })();
  });

  updateCheckBtn.addEventListener("click", () => {
    void (async () => {
      updateCheckBtn.disabled = true;
      updateCheckStatus.textContent = t("update.checking");
      const result = await checkNow();
      await showStatus();
      // A newer version is said by its button.
      updateCheckStatus.textContent = result === "available" ? "" : t(`update.${result}`);
      updateCheckBtn.disabled = false;
    })();
  });
}
