/**
 * The languages of the app and the choice of the language: which ones exist, what the user may
 * pick ("system" or one of them) and how the language of the operating system is mapped to one of them.
 *
 * Adding a language: add its code to `LANGUAGES`, its name to `LANGUAGE_NAMES` and its locale tag to
 * `LOCALE_TAGS`, and a file in `locales/` (docs/i18n.md). English is the fallback of everything.
 */

import * as z from "zod";

/** The languages the app is translated into (the first one is the fallback). */
export const LANGUAGES = ["en", "de", "fr", "es"] as const;
export const LanguageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof LanguageSchema>;

/** The language used whenever nothing else fits, and for every text a language does not have yet. */
export const FALLBACK_LANGUAGE: Language = "en";

/** What the user picks in the settings: the language of the operating system, or one language. */
export const LanguagePreferenceSchema = z.enum(["system", ...LANGUAGES]);
export type LanguagePreference = z.infer<typeof LanguagePreferenceSchema>;

/** The default choice: follow the operating system. */
export const DEFAULT_LANGUAGE_PREFERENCE: LanguagePreference = "system";

/** The name of each language in that language itself (so a person finds theirs, whatever the app shows now). */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  en: "English",
  de: "Deutsch",
  fr: "Français",
  es: "Español",
};

/** The locale of each language, for numbers (`Intl`): the decimal separator, the grouping of thousands. */
export const LOCALE_TAGS: Readonly<Record<Language, string>> = {
  en: "en-US",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
};

/**
 * The language a language tag of the operating system stands for.
 * @param tag a tag such as "de", "de-DE", "de_AT" or "EN-us"
 * @returns the language, or null when the app has none for it
 */
export function matchLanguage(tag: string): Language | null {
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0];
  return LANGUAGES.find((language) => language === primary) ?? null;
}

/**
 * The language to show.
 * @param preference the user's choice
 * @param systemLanguages the preferred languages of the operating system, most preferred first
 * @returns the chosen language; for "system" the first preferred language the app has, else English
 */
export function resolveLanguage(
  preference: LanguagePreference,
  systemLanguages: readonly string[],
): Language {
  if (preference !== "system") return preference;
  for (const tag of systemLanguages) {
    const match = matchLanguage(tag);
    if (match !== null) return match;
  }
  return FALLBACK_LANGUAGE;
}

/**
 * What the main process tells a page about the language, once at its start.
 * The renderer validates it, so a damaged answer falls back to English.
 */
export const LanguageStateSchema = z.object({
  /** The saved choice. */
  preference: LanguagePreferenceSchema,
  /** The language of this run (the choice resolved). */
  language: LanguageSchema,
  /** The language "system" stands for on this PC (shown in the dropdown). */
  systemLanguage: LanguageSchema,
});
export type LanguageState = z.infer<typeof LanguageStateSchema>;

/** The state of a page that got no (valid) answer. */
export const DEFAULT_LANGUAGE_STATE: LanguageState = {
  preference: DEFAULT_LANGUAGE_PREFERENCE,
  language: FALLBACK_LANGUAGE,
  systemLanguage: FALLBACK_LANGUAGE,
};

/**
 * The state from an answer of the main process.
 * @param raw the unvalidated answer
 * @returns the state, or the English default when the answer is not valid
 */
export function parseLanguageState(raw: unknown): LanguageState {
  const parsed = LanguageStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_LANGUAGE_STATE;
}
