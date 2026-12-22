/** The entries of the language dropdown in the settings. */

import { LANGUAGE_NAMES, LANGUAGES } from "./languages";
import type { Language, LanguagePreference } from "./languages";
import { t } from "./translate";

/** One entry of the dropdown. */
export interface LanguageChoice {
  readonly value: LanguagePreference;
  readonly label: string;
}

/**
 * The entries: the language of the operating system first (with the language it stands for), then
 * every language under its own name.
 * @param systemLanguage the language "system" stands for on this PC
 * @returns the entries in dropdown order
 */
export function buildLanguageChoices(systemLanguage: Language): LanguageChoice[] {
  return [
    { value: "system", label: t("language.systemNamed", { language: LANGUAGE_NAMES[systemLanguage] }) },
    ...LANGUAGES.map((language): LanguageChoice => ({ value: language, label: LANGUAGE_NAMES[language] })),
  ];
}
