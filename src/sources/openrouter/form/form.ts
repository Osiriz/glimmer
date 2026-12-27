/** The form of OpenRouter, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { OPENROUTER_BUDGET_INPUT_MAX_LENGTH } from "../model";
import type { OpenrouterSettings } from "../settings";
import { checkOpenrouter } from "./check";

/**
 * Build the form.
 * @param parts what it is built with
 * @param saved the saved settings
 * @returns the fields and their check
 */
export function openrouterForm(parts: FormParts, saved: OpenrouterSettings): SourceForm {
  const key = parts.secret("common.managementKey", {
    placeholder: "common.managementKey",
    removeLabel: "common.removeStoredKey",
    info: {
      label: "openrouter.keyInfoLabel",
      texts: ["openrouter.keyInfo1"],
      links: [{ url: "https://openrouter.ai/settings/management-keys", text: "openrouter.keyCreate" }],
    },
    thisPcInfo: "openrouter.keyInfo2",
  });
  const budget = parts.text("openrouterBudget", "openrouter.budgetLabel", {
    value: saved.openrouterBudget,
    maxLength: OPENROUTER_BUDGET_INPUT_MAX_LENGTH,
    placeholder: "25",
    inputMode: "decimal",
    info: { label: "openrouter.budgetInfoLabel", texts: ["openrouter.budgetInfo"] },
  });
  return {
    nodes: [key.root, budget.root],
    check: () => checkOpenrouter({ budget: budget.input.value, key: key.input.value }, parts.hasSecret),
  };
}
