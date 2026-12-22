/**
 * The language of the page. It is a choice of this browser (like the language of the Windows app is a choice of that
 * app): "system" follows the languages the browser prefers, or one of the four languages is picked in the settings.
 * The choice is kept in the browser's `localStorage`. The server has no say in it; the texts it puts into its own error
 * messages follow its own language (`LANG`, `server/src/config/env.ts`).
 */

import {
  DEFAULT_LANGUAGE_PREFERENCE,
  type Language,
  type LanguagePreference,
  LanguagePreferenceSchema,
  resolveLanguage,
} from "../../src/shared/i18n/languages";

/** The `localStorage` key of the choice. */
export const LANGUAGE_STORAGE_KEY = "glimmer.language";

/**
 * Read the saved choice.
 * @param stored what `localStorage` holds (null when nothing is saved)
 * @returns the choice; anything that is not one counts as "system"
 */
export function readLanguagePreference(stored: string | null): LanguagePreference {
  const parsed = LanguagePreferenceSchema.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_LANGUAGE_PREFERENCE;
}

/**
 * The language to show.
 * @param preference the choice
 * @param browserLanguages the languages the browser prefers, most preferred first (`navigator.languages`)
 * @returns the language of the page
 */
export function pageLanguage(preference: LanguagePreference, browserLanguages: readonly string[]): Language {
  return resolveLanguage(preference, browserLanguages);
}
