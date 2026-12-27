/** What the form of OpenRouter may send and when it is valid. */

import { OPENROUTER_KEY_PATTERN, parseBudget } from "../../../../src/sources/openrouter/model";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../../../src/sourcekit/form/check";

/** What the user typed. */
export interface OpenrouterTyped {
  readonly budget: string;
  readonly key: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether the server holds a key
 * @returns what to send, or the text per wrong field
 */
export function checkOpenrouter(typed: OpenrouterTyped, stored: boolean): FormCheck {
  const openrouterBudget = typed.budget.trim();
  return formCheck(
    {
      openrouterBudget: parseBudget(openrouterBudget).ok ? null : "openrouter.budgetInvalid",
      secret: checkSecret(typed.key, stored, {
        pattern: OPENROUTER_KEY_PATTERN,
        invalid: "openrouter.keyInvalid",
        missing: "openrouter.keyMissing",
      }),
    },
    { openrouterBudget },
    saveSecret("openrouter:saveSecret", typed.key),
  );
}
