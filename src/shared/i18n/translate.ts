/**
 * Looking up texts: `t("some.key", { name: "x" })` gives the text in the language set with
 * `setLanguage`. The language is one value per process (main process, renderer): it is set once at the
 * start and never changes while the process lives (a changed choice reloads the window).
 *
 * - `{name}` in a text is replaced by the parameter of that name
 * - a text that exists in no language is shown as its key, so a gap is visible and never empty
 * - plural: the texts `base.one` and `base.other` are chosen by `tn("base", count)`
 */

import { FALLBACK_LANGUAGE, LOCALE_TAGS } from "./languages";
import type { Language } from "./languages";
import { MESSAGES } from "./messages";
import type { MessageKey } from "./messages";

/** The values a text may contain. */
export type MessageParams = Readonly<Record<string, string | number>>;

/** The base of every pair of keys `base.one` / `base.other`. */
export type PluralBase = MessageKey extends infer Key
  ? Key extends `${infer Base}.one`
    ? Base
    : never
  : never;

let current: Language = FALLBACK_LANGUAGE;

/**
 * Set the language of this process.
 * @param language the language every later `t()` uses
 */
export function setLanguage(language: Language): void {
  current = language;
}

/**
 * The language of this process.
 * @returns the language set with `setLanguage` (English before that)
 */
export function getLanguage(): Language {
  return current;
}

/**
 * Fill the `{name}` places of a text.
 * @param template the text
 * @param params the values by name (a place without a value stays as it is)
 * @returns the text with the values
 */
export function formatMessage(template: string, params?: MessageParams): string {
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (place, name: string) => {
    const value = params[name];
    return value === undefined ? place : String(value);
  });
}

/**
 * A text in a given language: its own text, else the English one, else the key.
 * @param language the language
 * @param key the key of the text
 * @param params the values for the `{name}` places
 * @returns the text
 */
export function translateIn(language: Language, key: MessageKey, params?: MessageParams): string {
  const template = MESSAGES[language][key] ?? MESSAGES[FALLBACK_LANGUAGE][key] ?? key;
  return formatMessage(template, params);
}

/**
 * A text in the language of this process.
 * @param key the key of the text
 * @param params the values for the `{name}` places
 * @returns the text
 */
export function t(key: MessageKey, params?: MessageParams): string {
  return translateIn(current, key, params);
}

/**
 * Format a number the way the language writes it (decimal separator, grouping of thousands).
 * @param value the number
 * @param fractionDigits how many decimals to show (always exactly that many; 0 for none)
 * @returns for example "1,234.5" in English and "1.234,5" in German
 */
export function formatNumber(value: number, fractionDigits = 0): string {
  return new Intl.NumberFormat(LOCALE_TAGS[current], {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * A text with a count: the form that fits the count in the language of this process.
 * @param base the key without `.one` / `.other`
 * @param count the number the text is about
 * @param params more values; `{count}` is the count, formatted
 * @returns the text
 */
export function tn(base: PluralBase, count: number, params?: MessageParams): string {
  const form = new Intl.PluralRules(LOCALE_TAGS[current]).select(count);
  const preferred = `${base}.${form}` as MessageKey;
  const key = Object.hasOwn(MESSAGES[FALLBACK_LANGUAGE], preferred)
    ? preferred
    : (`${base}.other` as MessageKey);
  return t(key, { ...params, count: formatNumber(count) });
}
