/**
 * The language dropdown of the settings dialog. A changed choice is saved by the main process, which
 * reloads the window; nothing else is redrawn here.
 */

import { appLanguage, languageSelect, logger } from "../elements";
import { ipcErrorMessage } from "../ipcErrors";
import { languageState } from "../language";
import { LanguagePreferenceSchema } from "../../shared/i18n/languages";
import { buildLanguageChoices } from "../../shared/i18n/languageChoices";
import { showSettingsProblem } from "./settingsStatus";

/** Fill the dropdown, select the saved choice and wire it. */
export function wireLanguageSelect(): void {
  const { preference, systemLanguage } = languageState;
  languageSelect.replaceChildren(
    ...buildLanguageChoices(systemLanguage).map((choice) => new Option(choice.label, choice.value)),
  );
  languageSelect.value = preference;
  languageSelect.addEventListener("change", () => {
    const choice = LanguagePreferenceSchema.safeParse(languageSelect.value);
    if (!choice.success) return;
    appLanguage.set(choice.data).catch((error: unknown) => {
      logger.error(`The language could not be saved: ${ipcErrorMessage(error)}`);
      languageSelect.value = preference;
      showSettingsProblem("saveFailed");
    });
  });
}
