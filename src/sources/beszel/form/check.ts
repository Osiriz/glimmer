/** What the form of Beszel may save and when it is valid, and the texts for a server list that could not be read. */

import type { MessageKey } from "../../../shared/i18n/messages";
import type { AppSettings } from "../../../shared/settings";
import { checkLogin, formCheck, type FormCheck, pick, saveLogin } from "../../../sourcekit/form/check";
import { type BeszelListReason, normalizeBeszelUrl } from "../model";

/** What the user typed. */
export interface BeszelTyped {
  readonly url: string;
  readonly email: string;
  readonly password: string;
}

/**
 * Check the form. A server belongs to its hub, so another address forgets the one that was picked.
 * @param draft the settings of the controls
 * @param typed what the user typed
 * @param stored whether a login is stored
 * @returns what to save, or the text per wrong field
 */
export function checkBeszel(draft: AppSettings, typed: BeszelTyped, stored: boolean): FormCheck {
  const beszelUrl = typed.url.trim();
  const email = typed.email.trim();
  const origin = normalizeBeszelUrl(beszelUrl);
  const texts = { user: "beszel.emailInvalid", secret: "beszel.passwordInvalid" } as const;
  const login = checkLogin(email, typed.password, texts);
  const missing = !stored && email === "" && typed.password === "";
  return formCheck(
    {
      beszelUrl: origin === null ? "beszel.urlInvalid" : null,
      user: missing ? "beszel.loginMissing" : login.user,
      secret: login.secret,
    },
    {
      beszelUrl,
      ...pick(draft, [
        "beszelTheme",
        "beszelUseAppColors",
        "beszelHue",
        "beszelHue2",
        "beszelLayout",
        "beszelHistory",
      ]),
      beszelSystem: origin === normalizeBeszelUrl(draft.beszelUrl) ? draft.beszelSystem : "",
    },
    saveLogin("beszel:saveSecret", email, typed.password),
  );
}

/** The text of every reason the servers could not be read. */
const REASON_TEXTS: Readonly<Record<BeszelListReason, MessageKey>> = {
  "no-login": "beszel.loginFirst",
  "other-address": "error.otherAddress",
  rejected: "beszel.rejected",
  "login-disabled": "beszel.loginDisabled",
  "rate-limited": "beszel.rateLimited",
  certificate: "beszel.certificate",
  unreachable: "beszel.unreachable",
  error: "beszel.listError",
};

/**
 * The text for a server list that could not be read.
 * @param reason the reason the host gave
 * @returns the catalogue key
 */
export function beszelReasonText(reason: BeszelListReason): MessageKey {
  return REASON_TEXTS[reason];
}
