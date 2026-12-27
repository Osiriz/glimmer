/** What the form of Unraid may save and when it is valid. */

import { UNRAID_KEY_PATTERN } from "../model";
import { normalizeServerUrl } from "../../../sourcekit/serverUrl";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../../sourcekit/form/check";

/** What the user typed. */
export interface UnraidTyped {
  readonly url: string;
  readonly key: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether a key is stored
 * @returns what to save, or the text per wrong field
 */
export function checkUnraid(typed: UnraidTyped, stored: boolean): FormCheck {
  // A pasted key often brings a space or a line end along.
  const key = typed.key.trim();
  const unraidUrl = typed.url.trim();
  return formCheck(
    {
      unraidUrl: normalizeServerUrl(unraidUrl) === null ? "unraid.urlInvalid" : null,
      secret: checkSecret(key, stored, {
        pattern: UNRAID_KEY_PATTERN,
        invalid: "unraid.keyInvalid",
        missing: "unraid.keyMissing",
      }),
    },
    { unraidUrl },
    saveSecret("unraid:saveSecret", key),
  );
}
