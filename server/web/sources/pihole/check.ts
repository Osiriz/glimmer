/** What the form of Pi-hole may send and when it is valid. */

import { normalizePiholeUrl, PIHOLE_PASSWORD_PATTERN } from "../../../../src/sources/pihole/model";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../formCheck";

/** What the user typed. */
export interface PiholeTyped {
  readonly url: string;
  readonly password: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether the server holds a password
 * @returns what to send, or the text per wrong field
 */
export function checkPihole(typed: PiholeTyped, stored: boolean): FormCheck {
  const piholeUrl = typed.url.trim();
  return formCheck(
    {
      piholeUrl: normalizePiholeUrl(piholeUrl) === null ? "pihole.urlInvalid" : null,
      secret: checkSecret(typed.password, stored, {
        pattern: PIHOLE_PASSWORD_PATTERN,
        invalid: "pihole.passwordInvalid",
        missing: "pihole.passwordMissing",
      }),
    },
    { piholeUrl },
    saveSecret("pihole:saveSecret", typed.password),
  );
}
