/** How a content source writes its texts: one file with all four languages (`texts.ts` in its folder). */

import type { Language } from "../shared/i18n/languages";

/** The texts of a source: every language has the same keys. */
export type SourceTexts<K extends string> = Readonly<Record<Language, Readonly<Record<K, string>>>>;

/**
 * Type the texts of a source: a key that one language lacks does not compile.
 * @param texts the texts per language
 * @returns the same texts
 */
export function defineTexts<K extends string>(texts: SourceTexts<K>): SourceTexts<K> {
  return texts;
}
