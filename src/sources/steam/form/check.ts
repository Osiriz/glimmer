/** What the form of Steam may save and when it is valid. */

import { STEAM_ID_PATTERN, STEAM_KEY_PATTERN } from "../model";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../../sourcekit/form/check";

/** What the user typed. */
export interface SteamTyped {
  readonly id: string;
  readonly key: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether a key is stored
 * @returns what to save, or the text per wrong field
 */
export function checkSteam(typed: SteamTyped, stored: boolean): FormCheck {
  // A pasted key often brings a space or a line end along.
  const key = typed.key.trim();
  const steamId = typed.id.trim();
  return formCheck(
    {
      steamId: STEAM_ID_PATTERN.test(steamId) ? null : "steam.idInvalid",
      secret: checkSecret(key, stored, {
        pattern: STEAM_KEY_PATTERN,
        invalid: "steam.keyInvalid",
        missing: "steam.keyMissing",
      }),
    },
    { steamId },
    saveSecret("steam:saveSecret", key),
  );
}
