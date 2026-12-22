/**
 * Sets the language of the page before anything else runs: it is the first import of the renderer, so
 * every module that is loaded afterwards already finds the language, and the static texts of the page
 * are drawn before the first paint.
 */

import { appLanguage } from "./elements";
import { applyTranslations } from "./i18n";
import { parseLanguageState } from "../shared/i18n/languages";
import { setLanguage, t } from "../shared/i18n/translate";

/** What the main process said about the language; a damaged answer gives English. */
export const languageState = parseLanguageState(appLanguage.state);
/** The language of this run. */
export const activeLanguage = languageState.language;
setLanguage(activeLanguage);
document.documentElement.lang = activeLanguage;
document.title = t("app.title");
applyTranslations(document);
