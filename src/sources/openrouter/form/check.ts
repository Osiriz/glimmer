/** What the form of OpenRouter may save and when it is valid. */

import { OPENROUTER_KEY_PATTERN, parseBudget } from "../model";
import { checkSecret, formCheck, type FormCheck, saveSecret } from "../../../sourcekit/form/check";

/** What the user typed. */
export interface OpenrouterTyped {
  readonly budget: string;
  readonly key: string;
}

/**
 * Check the form.
 * @param typed what the user typed
 * @param stored whether a key is stored
 * @returns what to save, or the text per wrong field
 */
export function checkOpenrouter(typed: OpenrouterTyped, stored: boolean): FormCheck {
  // A pasted key often brings a space or a line end along.
  const key = typed.key.trim();
  const openrouterBudget = typed.budget.trim();
  return formCheck(
    {
      openrouterBudget: parseBudget(openrouterBudget).ok ? null : "openrouter.budgetInvalid",
      secret: checkSecret(key, stored, {
        pattern: OPENROUTER_KEY_PATTERN,
        invalid: "openrouter.keyInvalid",
        missing: "openrouter.keyMissing",
      }),
    },
    { openrouterBudget },
    saveSecret("openrouter:saveSecret", key),
  );
}
