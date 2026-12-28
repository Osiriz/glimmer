/**
 * The catalogue: every text of the app per language. The texts of the app are in `locales/`, those of a content source
 * in its own folder (`src/sources/<name>/texts.ts`). English is the source of the keys; another
 * language may lack a text (a test demands completeness for the shipped ones), and the text of the
 * fallback language is shown then.
 */

import { calendarTexts } from "../../sources/calendar/texts";
import { clockTexts } from "../../sources/clock/texts";
import { discordTexts } from "../../sources/discord/texts";
import { lhmTexts } from "../../sources/lhm/texts";
import { mediaplayerTexts } from "../../sources/mediaplayer/texts";
import { openrouterTexts } from "../../sources/openrouter/texts";
import { adguardhomeTexts } from "../../sources/adguardhome/texts";
import { uptimekumaTexts } from "../../sources/uptimekuma/texts";
import { beszelTexts } from "../../sources/beszel/texts";
import { customapiTexts } from "../../sources/customapi/texts";
import { piholeTexts } from "../../sources/pihole/texts";
import { rssTexts } from "../../sources/rss/texts";
import { steamTexts } from "../../sources/steam/texts";
import { unraidTexts } from "../../sources/unraid/texts";
import { weatherTexts } from "../../sources/weather/texts";
import type { SourceTexts } from "../../sourcekit/texts";
import type { Language } from "./languages";
import { de } from "./locales/de";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { fr } from "./locales/fr";

/** The texts of the content sources: one entry per source. */
const SOURCE_TEXTS = [
  clockTexts,
  steamTexts,
  openrouterTexts,
  unraidTexts,
  weatherTexts,
  lhmTexts,
  rssTexts,
  calendarTexts,
  discordTexts,
  piholeTexts,
  adguardhomeTexts,
  uptimekumaTexts,
  beszelTexts,
  customapiTexts,
  mediaplayerTexts,
] as const;

type KeysOf<T> = T extends SourceTexts<infer K> ? K : never;

/** The key of a text. A key that does not exist is a compile error. */
export type MessageKey = keyof typeof en | KeysOf<(typeof SOURCE_TEXTS)[number]>;

/** The texts of one language. */
export type Messages = Readonly<Partial<Record<MessageKey, string>>>;

/**
 * The texts of a language: those of the app and of every source.
 * @param language the language
 * @param app the texts of the app
 * @returns the texts together
 */
function withSources(language: Language, app: Messages): Messages {
  return Object.assign({}, app, ...SOURCE_TEXTS.map((texts) => texts[language])) as Messages;
}

/** The texts of every language. */
export const MESSAGES: Readonly<Record<Language, Messages>> = {
  en: withSources("en", en),
  de: withSources("de", de),
  fr: withSources("fr", fr),
  es: withSources("es", es),
};

/**
 * Whether a text is a key of the catalogue (for keys that come from an HTML page).
 * @param key the text
 * @returns true when the catalogue has the key
 */
export function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(MESSAGES.en, key);
}
