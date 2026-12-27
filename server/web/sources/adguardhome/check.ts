/** What the form of AdGuard Home may send and when it is valid. */

import { normalizeAdguardhomeUrl } from "../../../../src/sources/adguardhome/model";
import { checkLogin, formCheck, type FormCheck, saveLogin } from "../../../../src/sourcekit/form/check";

/** What the user typed. */
export interface AdguardhomeTyped {
  readonly url: string;
  readonly user: string;
  readonly password: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @returns what to send, or the text per wrong field
 */
export function checkAdguardhome(typed: AdguardhomeTyped): FormCheck {
  const adguardhomeUrl = typed.url.trim();
  const user = typed.user.trim();
  return formCheck(
    {
      adguardhomeUrl: normalizeAdguardhomeUrl(adguardhomeUrl) === null ? "adguardhome.urlInvalid" : null,
      ...checkLogin(user, typed.password, {
        user: "adguardhome.userInvalid",
        secret: "adguardhome.passwordInvalid",
      }),
    },
    { adguardhomeUrl },
    saveLogin("adguardhome:saveSecret", user, typed.password),
  );
}
