/**
 * The "Save memory (software rendering)" box of the settings dialog. Chromium fixes the choice at
 * start, so the box saves it for the next start and, while it differs from what this run uses,
 * offers the restart that applies it.
 */

import {
  appInfo,
  logger,
  softwareRenderingCheckbox,
  softwareRenderingRestartBtn,
  softwareRenderingRestartRow,
} from "../elements";
import { ipcErrorMessage } from "../ipcErrors";
import { RenderingStatusSchema, restartNeeded } from "../../shared/app/rendering";
import { showSettingsProblem } from "./settingsStatus";

/** Show the saved choice in the box and the restart button when the running choice differs. */
async function showStatus(): Promise<void> {
  try {
    const status = RenderingStatusSchema.safeParse(await appInfo.getRendering());
    if (!status.success) {
      logger.warn("The rendering choice could not be read.");
      return;
    }
    softwareRenderingCheckbox.checked = status.data.saved;
    softwareRenderingRestartRow.hidden = !restartNeeded(status.data);
  } catch (error) {
    logger.warn(`The rendering choice could not be read: ${ipcErrorMessage(error)}`);
  }
}

/** Load the saved choice and wire the box and the restart button. */
export function wireRenderingMode(): void {
  void showStatus();

  softwareRenderingCheckbox.addEventListener("change", () => {
    void (async () => {
      try {
        await appInfo.setSoftwareRendering(softwareRenderingCheckbox.checked);
        showSettingsProblem(null);
      } catch (error) {
        logger.error(`The rendering choice could not be saved: ${ipcErrorMessage(error)}`);
        showSettingsProblem("saveFailed");
      }
      // Whatever happened, the box shows what is really saved.
      await showStatus();
    })();
  });

  softwareRenderingRestartBtn.addEventListener("click", () => {
    appInfo.restart().catch((error: unknown) => logger.error(`Restart failed: ${ipcErrorMessage(error)}`));
  });
}
