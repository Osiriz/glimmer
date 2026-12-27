/** What the form of Pi-hole may send and when it is valid. */

import { normalizePiholeUrl, PIHOLE_PASSWORD_PATTERN } from "../model";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../../sourcekit/form/check";

/** What the user typed. */
export interface PiholeTyped {
  readonly url: string;
  readonly password: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether a password is stored
 * @returns what to save, or the text per wrong field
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
