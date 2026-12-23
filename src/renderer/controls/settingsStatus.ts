/** The red line at the bottom of the settings dialog: a choice was not saved or did not reach the display. */

import { t } from "../../shared/i18n/translate";
import { settingsStatus } from "../elements";

/**
 * Say what went wrong with the last change, or clear the line.
 * @param problem "saveFailed" or "sendFailed", null when the last change worked
 */
export function showSettingsProblem(problem: "saveFailed" | "sendFailed" | null): void {
  settingsStatus.textContent = problem === null ? "" : t(`settings.${problem}`);
}
