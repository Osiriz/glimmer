/** What the form of Steam may send and when it is valid. */

import { STEAM_ID_PATTERN, STEAM_KEY_PATTERN } from "../../../../src/sources/steam/model";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../../../src/sourcekit/form/check";

/** What the user typed. */
export interface SteamTyped {
  readonly id: string;
  readonly key: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether the server holds a key
 * @returns what to send, or the text per wrong field
 */
export function checkSteam(typed: SteamTyped, stored: boolean): FormCheck {
  const steamId = typed.id.trim();
  return formCheck(
    {
      steamId: STEAM_ID_PATTERN.test(steamId) ? null : "steam.idInvalid",
      secret: checkSecret(typed.key, stored, {
        pattern: STEAM_KEY_PATTERN,
        invalid: "steam.keyInvalid",
        missing: "steam.keyMissing",
      }),
    },
    { steamId },
    saveSecret("steam:saveSecret", typed.key),
  );
}
