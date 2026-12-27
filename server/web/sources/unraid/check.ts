/** What the form of Unraid may send and when it is valid. */

import { UNRAID_KEY_PATTERN } from "../../../../src/sources/unraid/model";
import { normalizeServerUrl } from "../../../../src/sourcekit/serverUrl";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../../../src/sourcekit/form/check";

/** What the user typed. */
export interface UnraidTyped {
  readonly url: string;
  readonly key: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether the server holds a key
 * @returns what to send, or the text per wrong field
 */
export function checkUnraid(typed: UnraidTyped, stored: boolean): FormCheck {
  const unraidUrl = typed.url.trim();
  return formCheck(
    {
      unraidUrl: normalizeServerUrl(unraidUrl) === null ? "unraid.urlInvalid" : null,
      secret: checkSecret(typed.key, stored, {
        pattern: UNRAID_KEY_PATTERN,
        invalid: "unraid.keyInvalid",
        missing: "unraid.keyMissing",
      }),
    },
    { unraidUrl },
    saveSecret("unraid:saveSecret", typed.key),
  );
}
