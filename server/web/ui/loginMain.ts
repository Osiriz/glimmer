/**
 * The entry of the login window as a page of its own: the server answers with it instead of the configuration page as
 * long as nobody is logged in.
 */

import { setLanguage, t } from "../../../src/shared/i18n/translate";
import { createLoginApi } from "../login";
import { LANGUAGE_STORAGE_KEY, pageLanguage, readLanguagePreference } from "../pageLanguage";
import { byId } from "./dom";
import { mountLoginWindow } from "./loginWindow";

const preference = readLanguagePreference(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
const language = pageLanguage(preference, navigator.languages);
setLanguage(language);
document.documentElement.lang = language;
document.title = t("app.title");
mountLoginWindow(byId("login"), {
  api: createLoginApi((input, init) => fetch(input, init)),
  ended: false,
  // The same address is the configuration page now.
  onDone: () => window.location.reload(),
});
